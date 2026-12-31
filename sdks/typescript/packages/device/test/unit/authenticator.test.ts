/**
 * @author WMXPY
 * @package Device
 * @namespace Test_Unit
 * @description Authenticator.test
 */

import { InMemoryTokenStore } from "@sudomimus/session/public-client";
import { DeviceAuthenticator, DeviceClient, DevicePollTimeoutError, DeviceTokenApiError } from "../../src";
import type { DeviceAuthorizeResponse, DeviceTokenResponse } from "../../src";
import { makeFetch } from "../helpers/fetch";

const authorizationResponse = (overrides: Partial<DeviceAuthorizeResponse> = {}): DeviceAuthorizeResponse => ({
    applicationAnchor: "my-app",
    deviceCode: "dvc_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    userCode: "ABCD-1234",
    verificationUri: "https://sudomimus.com/device",
    verificationUriComplete: "https://sudomimus.com/device?user_code=ABCD-1234",
    expiresIn: 600,
    interval: 5,
    ...overrides,
});

const tokenResponse = (): DeviceTokenResponse => ({
    applicationAnchor: "my-app",
    accessToken: "access.jwt",
    refreshToken: "refresh.jwt",
    claims: {
        email: { requirement: "OFF", state: "UNKNOWN" },
        firstName: { requirement: "OPTIONAL", state: "GRANTED" },
        lastName: { requirement: "OPTIONAL", state: "DENIED" },
        avatar: { requirement: "OFF", state: "UNKNOWN" },
        avatarAnimation: { requirement: "OFF", state: "UNKNOWN" },
    },
});

const newClient = (fetch: jest.Mock): DeviceClient =>
    new DeviceClient({ baseUrl: "https://device.example.com", fetch: fetch as unknown as typeof globalThis.fetch });

describe("DeviceAuthenticator", () => {
    it.each([NaN, Infinity, -Infinity])(
        "rejects nonfinite timeouts before authorization or polling %#",
        async (pollTimeoutSeconds) => {
            const fetch = makeFetch([]);
            const sleep = jest.fn();
            const authenticator = new DeviceAuthenticator(newClient(fetch), { sleep });
            await expect(
                authenticator.authorizeAndPoll({ applicationAnchor: "my-app" }, { pollTimeoutSeconds }),
            ).rejects.toThrow(RangeError);
            await expect(authenticator.pollForToken(authorizationResponse(), { pollTimeoutSeconds })).rejects.toThrow(
                RangeError,
            );
            expect(fetch).not.toHaveBeenCalled();
            expect(sleep).not.toHaveBeenCalled();
        },
    );

    it.each([undefined, "   "])("requires a device code before hooks or polling %#", async (deviceCode) => {
        const authorization = { ...authorizationResponse(), deviceCode };
        const fetch = makeFetch([{ ok: true, status: 200, body: authorization }]);
        const onAuthorize = jest.fn();
        const sleep = jest.fn();
        const openUrl = jest.fn();
        const authenticator = new DeviceAuthenticator(newClient(fetch), { sleep, openUrl });
        await expect(authenticator.authorizeAndPoll({ applicationAnchor: "my-app" }, { onAuthorize })).rejects.toThrow(
            TypeError,
        );
        await expect(authenticator.pollForToken(authorization as DeviceAuthorizeResponse)).rejects.toThrow(TypeError);
        expect(onAuthorize).not.toHaveBeenCalled();
        expect(openUrl).not.toHaveBeenCalled();
        expect(sleep).not.toHaveBeenCalled();
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it.each([
        {},
        { ...tokenResponse(), accessToken: 42 },
        { ...tokenResponse(), refreshToken: "  " },
        { ...tokenResponse(), claims: undefined },
        { ...tokenResponse(), claims: { ...tokenResponse().claims, avatarAnimation: undefined } },
        { ...tokenResponse(), claims: { ...tokenResponse().claims, email: { requirement: "OFF", state: "INVALID" } } },
    ])("rejects incomplete issuance before writing to the store %#", async (body) => {
        const original = { accessToken: "a1", refreshToken: "r1" };
        const store = new InMemoryTokenStore(original);
        const save = jest.spyOn(store, "save");
        const client = newClient(makeFetch([{ ok: true, status: 200, body }]));
        const authenticator = new DeviceAuthenticator(client, { store, sleep: async () => {} });

        await expect(authenticator.pollForToken(authorizationResponse())).rejects.toThrow(TypeError);
        expect(save).not.toHaveBeenCalled();
        expect(await store.load()).toEqual(original);
    });

    it("authorizes, opens the verification URL, polls, and persists tokens", async () => {
        const authorization = authorizationResponse();
        const tokens = tokenResponse();
        const fetchMock = makeFetch([
            { ok: true, status: 200, body: authorization },
            { ok: false, status: 400, body: { error: "authorization_pending" } },
            { ok: true, status: 200, body: tokens },
        ]);
        const store = new InMemoryTokenStore();
        const openUrl = jest.fn();
        let now = 0;
        const sleep = jest.fn(async (ms: number) => {
            now += ms;
        });
        const progress = jest.fn();
        const authenticator = new DeviceAuthenticator(newClient(fetchMock), { store, openUrl, sleep, now: () => now });

        const result = await authenticator.authorizeAndPoll({ applicationAnchor: "my-app" }, { onPoll: progress });

        expect(result).toEqual({ authorization, tokens });
        expect(openUrl).toHaveBeenCalledWith(authorization.verificationUriComplete, authorization);
        expect(progress).toHaveBeenCalledWith({
            authorization,
            attempt: 1,
            error: "authorization_pending",
            nextIntervalSeconds: 5,
        });
        expect(sleep.mock.calls).toEqual([
            [5000, undefined],
            [5000, undefined],
        ]);
        expect(sleep.mock.invocationCallOrder[0]).toBeLessThan(fetchMock.mock.invocationCallOrder[1]);
        expect(await store.load()).toEqual({ accessToken: "access.jwt", refreshToken: "refresh.jwt" });
    });

    it.each([
        { seconds: 599, offset: 0 },
        { seconds: 601, offset: 0 },
        { seconds: 599, offset: 1000000 },
        { seconds: 601, offset: 1000000 },
    ])("uses the original receipt after $seconds seconds with clock offset $offset", async ({ seconds, offset }) => {
        const fetchMock = makeFetch([
            { ok: true, status: 200, body: authorizationResponse() },
            { ok: true, status: 200, body: tokenResponse() },
        ]);
        const client = newClient(fetchMock);
        const clock = jest.spyOn(Date, "now").mockReturnValue(1000);
        try {
            const authorization = await client.deviceAuthorize({ applicationAnchor: "my-app" });
            clock.mockReturnValue(1000 + seconds * 1000);
            const sleep = jest.fn(async () => undefined);
            const now = offset ? () => Date.now() - offset : undefined;
            const pending = new DeviceAuthenticator(client, { sleep, now }).pollForToken(authorization);
            if (seconds < authorization.expiresIn) {
                await expect(pending).resolves.toEqual(tokenResponse());
                expect(fetchMock).toHaveBeenCalledTimes(2);
            } else {
                await expect(pending).rejects.toBeInstanceOf(DevicePollTimeoutError);
                expect(fetchMock).toHaveBeenCalledTimes(1);
            }
            expect(sleep).not.toHaveBeenCalled();
        } finally {
            clock.mockRestore();
        }
    });

    it.each([NaN, Infinity, -Infinity])("rejects a non-finite receipt %s before polling", async (receivedAt) => {
        const fetchMock = makeFetch([]);
        const sleep = jest.fn();
        const authenticator = new DeviceAuthenticator(newClient(fetchMock), { sleep });
        await expect(authenticator.pollForToken(authorizationResponse(), { receivedAt })).rejects.toThrow(RangeError);
        expect(sleep).not.toHaveBeenCalled();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("supports automatic polling without a store", async () => {
        const authorization = authorizationResponse();
        const tokens = tokenResponse();
        const fetchMock = makeFetch([
            { ok: false, status: 400, body: { error: "authorization_pending" } },
            { ok: true, status: 200, body: tokens },
        ]);
        const authenticator = new DeviceAuthenticator(newClient(fetchMock), { sleep: async () => undefined });

        const result = await authenticator.pollForToken(authorization);

        expect(result).toEqual(tokens);
    });

    it("honors slow_down interval updates", async () => {
        const authorization = authorizationResponse({ interval: 2 });
        const tokens = tokenResponse();
        const fetchMock = makeFetch([
            { ok: false, status: 400, body: { error: "slow_down", interval: 9 } },
            { ok: true, status: 200, body: tokens },
        ]);
        let now = 0;
        const sleep = jest.fn(async (ms: number) => {
            now += ms;
        });
        const authenticator = new DeviceAuthenticator(newClient(fetchMock), { sleep, now: () => now });

        await authenticator.pollForToken(authorization);

        expect(sleep.mock.calls).toEqual([
            [2000, undefined],
            [9000, undefined],
        ]);
    });

    it("surfaces terminal token errors", async () => {
        const authorization = authorizationResponse();
        const fetchMock = makeFetch([{ ok: false, status: 400, body: { error: "access_denied" } }]);
        const authenticator = new DeviceAuthenticator(newClient(fetchMock), { sleep: async () => undefined });

        await expect(authenticator.pollForToken(authorization)).rejects.toBeInstanceOf(DeviceTokenApiError);
    });

    it("times out before polling beyond the deadline", async () => {
        let now = 1000;
        const authorization = authorizationResponse({ expiresIn: 1 });
        const fetchMock = makeFetch([{ ok: false, status: 400, body: { error: "authorization_pending" } }]);
        const authenticator = new DeviceAuthenticator(newClient(fetchMock), {
            now: () => now,
            sleep: async () => {
                now = 3000;
            },
        });

        await expect(authenticator.pollForToken(authorization)).rejects.toBeInstanceOf(DevicePollTimeoutError);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("counts time spent displaying the user code against authorization expiry", async () => {
        let now = 0;
        const fetchMock = makeFetch([{ ok: true, status: 200, body: authorizationResponse({ expiresIn: 2 }) }]);
        const authenticator = new DeviceAuthenticator(newClient(fetchMock), { now: () => now });

        await expect(
            authenticator.authorizeAndPoll(
                { applicationAnchor: "my-app" },
                {
                    onAuthorize: () => {
                        now = 2000;
                    },
                },
            ),
        ).rejects.toBeInstanceOf(DevicePollTimeoutError);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("passes cancellation to fetch and discards an exchange that finishes after cancellation", async () => {
        const controller = new AbortController();
        const store = new InMemoryTokenStore();
        const fetchMock = jest.fn(async (_url: string, options: RequestInit) => {
            expect(options.signal).toBe(controller.signal);
            controller.abort();
            return Response.json(tokenResponse());
        });
        const authenticator = new DeviceAuthenticator(newClient(fetchMock), { store, sleep: async () => undefined });

        await expect(
            authenticator.pollForToken(authorizationResponse(), { signal: controller.signal }),
        ).rejects.toThrow("was aborted");
        expect(await store.load()).toBeNull();
    });

    it("reads tokens from its configured store", async () => {
        const store = new InMemoryTokenStore();
        const authenticator = new DeviceAuthenticator(newClient(makeFetch([])), { store });

        expect(await authenticator.getTokens()).toBeNull();

        await authenticator.seed({ accessToken: "a1", refreshToken: "r1" });
        await expect(authenticator.seed({ accessToken: "a2", refreshToken: " " })).rejects.toThrow(TypeError);

        expect(await authenticator.getAccessToken()).toBe("a1");
        expect(await authenticator.getTokens()).toEqual({ accessToken: "a1", refreshToken: "r1" });
    });
});
