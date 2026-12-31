/**
 * @author WMXPY
 * @package Session
 * @namespace Test_Unit
 * @description Rotating Client.test
 */

import {
    InMemoryTokenStore,
    RotatingSessionClient,
    SessionApiError,
    SessionClient,
    SessionConfigError,
} from "../../src";
import { makeFetch } from "../helpers/fetch";

const claims = {
    email: { requirement: "OFF", state: "UNKNOWN" },
    firstName: { requirement: "OPTIONAL", state: "GRANTED" },
    lastName: { requirement: "OFF", state: "UNKNOWN" },
    avatar: { requirement: "OFF", state: "UNKNOWN" },
    avatarAnimation: { requirement: "OFF", state: "UNKNOWN" },
} as const;

const newClient = (fetch: jest.Mock): SessionClient =>
    new SessionClient({ baseUrl: "https://session.example.com", fetch: fetch as unknown as typeof globalThis.fetch });

describe("RotatingSessionClient", () => {
    it("starts empty and seed persists the initial pair", async () => {
        const wrapper = new RotatingSessionClient(newClient(makeFetch([])), new InMemoryTokenStore());

        expect(await wrapper.getAccessToken()).toBeNull();
        await wrapper.seed({ accessToken: "a1", refreshToken: "r1" });
        await expect(wrapper.seed({ accessToken: "  ", refreshToken: "r2" })).rejects.toThrow(TypeError);
        expect(await wrapper.getAccessToken()).toBe("a1");
        expect(await wrapper.getTokens()).toEqual({ accessToken: "a1", refreshToken: "r1" });
    });

    it("refresh rotates the pair and persists it", async () => {
        const fetchMock = makeFetch([
            { ok: true, status: 200, body: { accessToken: "a2", refreshToken: "r2", claims } },
        ]);
        const store = new InMemoryTokenStore({ accessToken: "a1", refreshToken: "r1" });
        const wrapper = new RotatingSessionClient(newClient(fetchMock), store);

        await expect(wrapper.refresh()).resolves.toBe("a2");
        expect(await store.load()).toEqual({ accessToken: "a2", refreshToken: "r2" });
        expect(fetchMock.mock.calls[0][0]).toBe("https://session.example.com/refresh");
    });

    it.each([
        { accessToken: "a2" },
        { accessToken: "a2", refreshToken: null },
        { accessToken: "a2", refreshToken: "" },
        { accessToken: "   ", refreshToken: "r2" },
        { accessToken: 123, refreshToken: "r2" },
    ])("keeps the previous pair for logout after an invalid 200 response %#", async (pair) => {
        const fetchMock = makeFetch([
            { ok: true, status: 200, body: { ...pair, claims } },
            { ok: true, status: 200, body: { revoked: true } },
        ]);
        const store = new InMemoryTokenStore({ accessToken: "a1", refreshToken: "r1" });
        const wrapper = new RotatingSessionClient(newClient(fetchMock), store);

        await expect(wrapper.refresh()).rejects.toThrow(TypeError);
        expect(await store.load()).toEqual({ accessToken: "a1", refreshToken: "r1" });
        await wrapper.logout();
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ refreshToken: "r1" });
    });

    it("throws SessionConfigError when the store is empty", async () => {
        const fetchMock = makeFetch([]);
        const wrapper = new RotatingSessionClient(newClient(fetchMock), new InMemoryTokenStore());

        await expect(wrapper.refresh()).rejects.toBeInstanceOf(SessionConfigError);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("coalesces concurrent refresh calls", async () => {
        const fetchMock = makeFetch([
            { ok: true, status: 200, body: { accessToken: "a2", refreshToken: "r2", claims } },
        ]);
        const wrapper = new RotatingSessionClient(
            newClient(fetchMock),
            new InMemoryTokenStore({ accessToken: "a1", refreshToken: "r1" }),
        );

        const [first, second, third] = await Promise.all([wrapper.refresh(), wrapper.refresh(), wrapper.refresh()]);

        expect([first, second, third]).toEqual(["a2", "a2", "a2"]);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it.each([
        { status: 401, reason: "RefreshTokenExpired" },
        { status: 503, reason: "InternalServerError" },
    ])("does not persist when refresh fails with $status", async ({ status, reason }) => {
        const fetchMock = makeFetch([{ ok: false, status, body: { reason } }]);
        const store = new InMemoryTokenStore({ accessToken: "a1", refreshToken: "r1" });
        const wrapper = new RotatingSessionClient(newClient(fetchMock), store);

        await expect(wrapper.refresh()).rejects.toBeInstanceOf(SessionApiError);
        expect(await store.load()).toEqual({ accessToken: "a1", refreshToken: "r1" });
    });

    it.each([true, false])("serializes logout with a pending rotation (success=%s)", async (success) => {
        const client = newClient(makeFetch([{ ok: true, status: 200, body: { revoked: true } }]));
        const store = new InMemoryTokenStore({ accessToken: "a1", refreshToken: "r1" });
        const wrapper = new RotatingSessionClient(client, store);
        let start!: () => void;
        let release!: () => void;
        const started = new Promise<void>((resolve) => {
            start = resolve;
        });
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        jest.spyOn(client, "refresh").mockImplementation(async () => {
            start();
            await gate;
            if (!success) {
                throw new Error("rotation failed");
            }
            return { accessToken: "a2", refreshToken: "r2", claims };
        });
        const logout = jest.spyOn(client, "logout");
        const rotation = wrapper.refresh();
        await started;
        const signingOut = wrapper.logout();
        const later = wrapper.refresh();
        release();
        if (success) {
            await expect(rotation).resolves.toBe("a2");
        } else {
            await expect(rotation).rejects.toThrow("rotation failed");
        }
        await signingOut;
        await expect(later).rejects.toBeInstanceOf(SessionConfigError);
        expect(logout).toHaveBeenCalledWith({ refreshToken: success ? "r2" : "r1" });
        expect(await store.load()).toBeNull();
    });

    it("logout calls /logout and clears the store", async () => {
        const fetchMock = makeFetch([{ ok: true, status: 200, body: { revoked: true } }]);
        const store = new InMemoryTokenStore({ accessToken: "a1", refreshToken: "r1" });
        const wrapper = new RotatingSessionClient(newClient(fetchMock), store);

        await wrapper.logout();

        expect(fetchMock.mock.calls[0][0]).toBe("https://session.example.com/logout");
        expect(await store.load()).toBeNull();
    });
});
