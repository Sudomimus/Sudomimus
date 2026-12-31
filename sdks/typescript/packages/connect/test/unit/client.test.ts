/**
 * @author WMXPY
 * @package Connect
 * @namespace Test_Unit
 * @description Client.test
 */

import { JWTToken } from "@sudoo/jwt";
import { createHash } from "node:crypto";
import {
    CLIENT_JWT_AUTH_SCHEME,
    AUTHENTICATION_METHOD,
    REALIZE_CONSTRAINT_TYPE,
    ConnectApiError,
    ConnectClient,
    ConnectConfigError,
    RETURN_METHOD,
} from "../../src";
import type {
    EstablishRequest,
    EstablishResponse,
    HealthResponse,
    InfoResponse,
    RedeemResponse,
    StatusPollResponse,
} from "../../src";
import { buildJwksResponse, makeFetch } from "../helpers/fetch";
import { APPLICATION_ANCHOR, generateRsaKeyPair, mintAccessToken, mintRefreshToken } from "../helpers/jwt";

const sha256Base64 = (input: string): string => createHash("sha256").update(input, "utf8").digest("base64");

const claims = {
    email: { requirement: "OFF", state: "UNKNOWN" },
    firstName: { requirement: "OPTIONAL", state: "GRANTED" },
    lastName: { requirement: "OFF", state: "UNKNOWN" },
    avatar: { requirement: "OFF", state: "UNKNOWN" },
    avatarAnimation: { requirement: "OFF", state: "UNKNOWN" },
} as const;

const expectUnsignedPost = (fetchMock: jest.Mock, path: string, body: unknown): void => {
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`https://connect.example.com/${path}`);
    expect(init.method).toBe("POST");
    const headers = new Headers(init.headers);
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(headers.has("Authorization")).toBe(false);
    expect(JSON.parse(init.body)).toEqual(body);
};

describe("ConnectClient", () => {
    it("normalizes the base URL", () => {
        const client = new ConnectClient({ baseUrl: "https://connect.example.com/" });

        expect(client.baseUrl).toBe("https://connect.example.com");
    });

    describe("health", () => {
        it("GETs /health and returns the parsed body", async () => {
            const expected: HealthResponse = { status: "ok", service: "connect", version: "1.2.3" };
            const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
            const client = new ConnectClient({
                baseUrl: "https://connect.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
            });

            const result = await client.health();

            expect(result).toEqual(expected);
            expect(fetchMock).toHaveBeenCalledTimes(1);
            const [url, init] = fetchMock.mock.calls[0];
            expect(url).toBe("https://connect.example.com/health");
            expect(init.method).toBe("GET");
            expect(init.headers).toEqual({ Accept: "application/json" });
            expect(init.body).toBeUndefined();
        });
    });

    describe("establish", () => {
        it("throws ConnectConfigError when clientAuth is not configured", async () => {
            const client = new ConnectClient({
                baseUrl: "https://connect.example.com",
                fetch: makeFetch([]) as unknown as typeof globalThis.fetch,
            });

            await expect(client.establish({ applicationAnchor: APPLICATION_ANCHOR })).rejects.toBeInstanceOf(
                ConnectConfigError,
            );
        });

        it("POSTs /establish with a signed client-auth JWT and the JSON body", async () => {
            const { privateKey, publicKey } = generateRsaKeyPair();
            const expected: EstablishResponse = {
                applicationAnchor: APPLICATION_ANCHOR,
                exposureKey: "exp",
                hiddenKey: "hid",
            };
            const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
            const client = new ConnectClient({
                baseUrl: "https://connect.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
                clientAuth: { applicationAnchor: APPLICATION_ANCHOR, privateKeyPem: privateKey },
            });

            const request: EstablishRequest = {
                applicationAnchor: APPLICATION_ANCHOR,
                authenticationConstraints: [
                    { method: AUTHENTICATION_METHOD.PASSKEY_USERNAMELESS, payload: {} },
                    { method: AUTHENTICATION_METHOD.GOOGLE_OAUTH, payload: { allowedHostedDomains: ["example.com"] } },
                    { method: AUTHENTICATION_METHOD.DISCORD_OAUTH, payload: { allowedDiscordGuilds: ["123456789"] } },
                ],
                realizeConstraints: [
                    { constraintType: REALIZE_CONSTRAINT_TYPE.EMAIL, payload: { allowedEmails: ["*@example.com"] } },
                ],
                returnMethods: [
                    { type: RETURN_METHOD.CALLBACK, payload: { callbackUrl: "https://example.com/cb" } },
                    { type: RETURN_METHOD.STATUS_POLL, payload: {} },
                    { type: RETURN_METHOD.REVEAL, payload: {} },
                ],
            };
            const result = await client.establish(structuredClone(request));

            expect(result).toEqual(expected);
            const [url, init] = fetchMock.mock.calls[0];
            expect(url).toBe("https://connect.example.com/establish");
            expect(init.method).toBe("POST");

            const headers = init.headers as Record<string, string>;
            expect(headers["Content-Type"]).toBe("application/json");
            expect(headers["Accept"]).toBe("application/json");
            expect(headers["Authorization"]).toMatch(/^SudomimusClientJWT \S+$/);

            const sentBody = init.body as string;
            expect(JSON.parse(sentBody)).toEqual(request);

            const jwt = headers["Authorization"].slice(CLIENT_JWT_AUTH_SCHEME.length + 1);
            const parsed = JWTToken.fromTokenOrNull<
                Record<string, unknown>,
                { iss: string; aud: string; iat: number; exp: number; jti: string; body_sha256: string }
            >(jwt);
            expect(parsed).not.toBeNull();
            expect(parsed!.body.iss).toBe(APPLICATION_ANCHOR);
            expect(parsed!.body.aud).toBe("sudomimus-connect");
            expect(parsed!.body.exp - parsed!.body.iat).toBeLessThanOrEqual(60);
            expect(parsed!.body.body_sha256).toBe(sha256Base64(sentBody));
            expect(parsed!.verifySignature(publicKey)).toBe(true);
        });

        it("rejects a mismatched anchor before either signing path or dispatch", async () => {
            const fetch = makeFetch([]);
            const signer = jest.fn(async () => "unused");
            const jtiGenerator = jest.fn(() => "unused");
            for (const provider of [{ signer }, { privateKeyPem: "unused", jtiGenerator }]) {
                const client = new ConnectClient({
                    fetch,
                    clientAuth: { applicationAnchor: APPLICATION_ANCHOR, ...provider },
                });
                await expect(client.establish({ applicationAnchor: "other" })).rejects.toThrow(ConnectConfigError);
            }
            expect(signer).not.toHaveBeenCalled();
            expect(jtiGenerator).not.toHaveBeenCalled();
            expect(fetch).not.toHaveBeenCalled();
        });

        it("signs and sends only request fields even when passed a previous response", async () => {
            const expected: EstablishResponse = {
                applicationAnchor: APPLICATION_ANCHOR,
                exposureKey: "exp",
                hiddenKey: "hid",
            };
            const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
            const signer = jest.fn(async (_rawBody: string) => "byo.jwt.token");
            const client = new ConnectClient({
                baseUrl: "https://connect.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
                clientAuth: { applicationAnchor: APPLICATION_ANCHOR, signer },
            });

            await client.establish(expected);

            expect(signer).toHaveBeenCalledTimes(1);
            const [rawBody] = signer.mock.calls[0];
            expect(JSON.parse(rawBody)).toEqual({ applicationAnchor: APPLICATION_ANCHOR });

            const [, init] = fetchMock.mock.calls[0];
            expect((init.headers as Record<string, string>)["Authorization"]).toBe(
                `${CLIENT_JWT_AUTH_SCHEME} byo.jwt.token`,
            );
            expect(init.body).toBe(rawBody);
        });
    });

    describe("statusPoll", () => {
        it.each([undefined, "", "   "])(
            "rejects a realized response with no usable confirmation %#",
            async (confirmationKey) => {
                const fetch = makeFetch([{ ok: true, status: 200, body: { status: "REALIZED", confirmationKey } }]);
                const client = new ConnectClient({ fetch });
                await expect(client.statusPoll({ exposureKey: "exp", hiddenKey: "hid" })).rejects.toThrow(TypeError);
            },
        );

        it("returns a PENDING response", async () => {
            const expected: StatusPollResponse = { status: "PENDING" };
            const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
            const client = new ConnectClient({
                baseUrl: "https://connect.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
            });

            const result = await client.statusPoll({ exposureKey: "exp", hiddenKey: "hid" });

            expect(result.status).toBe("PENDING");
            expectUnsignedPost(fetchMock, "status-poll", { exposureKey: "exp", hiddenKey: "hid" });
        });

        it("returns a REALIZED response with a confirmationKey", async () => {
            const expected: StatusPollResponse = { status: "REALIZED", confirmationKey: "conf-1" };
            const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
            const client = new ConnectClient({
                baseUrl: "https://connect.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
            });

            const result = await client.statusPoll({ exposureKey: "exp", hiddenKey: "hid" });

            expect(result).toEqual(expected);
            expectUnsignedPost(fetchMock, "status-poll", { exposureKey: "exp", hiddenKey: "hid" });
        });
    });

    describe("redeem", () => {
        it("returns the application token pair", async () => {
            const expected: RedeemResponse = {
                applicationAnchor: "anchor-1",
                refreshToken: "r-jwt",
                accessToken: "a-jwt",
                claims,
            };
            const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
            const client = new ConnectClient({
                baseUrl: "https://connect.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
            });

            const result = await client.redeem({ exposureKey: "exp", hiddenKey: "hid", confirmationKey: "conf" });

            expect(result).toEqual(expected);
            expectUnsignedPost(fetchMock, "redeem", { exposureKey: "exp", hiddenKey: "hid", confirmationKey: "conf" });
        });
    });

    describe("info", () => {
        it("returns localized application metadata", async () => {
            const expected: InfoResponse = { applicationAnchor: "anchor-1", applicationName: "Demo App" };
            const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
            const client = new ConnectClient({
                baseUrl: "https://connect.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
            });

            const result = await client.info({ applicationAnchor: "anchor-1", locale: "en-US" });

            expect(result).toEqual(expected);
            expectUnsignedPost(fetchMock, "info", { applicationAnchor: "anchor-1", locale: "en-US" });
        });
    });

    describe("error handling", () => {
        it("throws ConnectApiError with the parsed reason on a JSON error body", async () => {
            const { privateKey } = generateRsaKeyPair();
            const fetchMock = makeFetch([{ ok: false, status: 400, body: { reason: "ApplicationNotFound" } }]);
            const client = new ConnectClient({
                baseUrl: "https://connect.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
                clientAuth: { applicationAnchor: "missing", privateKeyPem: privateKey },
            });

            await expect(client.establish({ applicationAnchor: "missing" })).rejects.toMatchObject({
                name: "ConnectApiError",
                status: 400,
                reason: "ApplicationNotFound",
            });
        });

        it("throws ConnectApiError with undefined reason on an empty error body", async () => {
            const fetchMock = makeFetch([{ ok: false, status: 401, rawBody: "" }]);
            const client = new ConnectClient({
                baseUrl: "https://connect.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
            });

            let caught: unknown;

            try {
                await client.health();
            } catch (err) {
                caught = err;
            }

            expect(caught).toBeInstanceOf(ConnectApiError);
            const apiError = caught as ConnectApiError;
            expect(apiError.status).toBe(401);
            expect(apiError.reason).toBeUndefined();
            expect(apiError.body).toBeUndefined();
        });

        it("throws ConnectApiError with undefined reason on a non-JSON error body", async () => {
            const fetchMock = makeFetch([{ ok: false, status: 500, rawBody: "<html>upstream error</html>" }]);
            const client = new ConnectClient({
                baseUrl: "https://connect.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
            });

            await expect(client.health()).rejects.toMatchObject({
                name: "ConnectApiError",
                status: 500,
                reason: undefined,
            });
        });
    });

    describe("verifyAccessToken / verifyRefreshToken", () => {
        it("verifies a valid access token and caches the public key", async () => {
            const { privateKey, publicKey } = generateRsaKeyPair();
            const jwt: string = mintAccessToken(privateKey);
            const fetchMock = makeFetch([
                {
                    ok: true,
                    status: 200,
                    body: buildJwksResponse(publicKey),
                    headers: { "Cache-Control": "public, max-age=300" },
                },
            ]);
            const client = new ConnectClient({
                baseUrl: "https://connect.example.com",
                sessionBaseUrl: "https://session.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
            });

            const first = await client.verifyAccessToken(jwt);
            expect(first.body.sub).toBe("subject-1");

            const second = await client.verifyAccessToken(mintAccessToken(privateKey));
            expect(second.body.sub).toBe("subject-1");

            expect(fetchMock).toHaveBeenCalledTimes(1);
            expect(fetchMock.mock.calls[0][0]).toBe("https://session.example.com/applications/anchor-1/jwks.json");
        });

        it("verifies a valid refresh token", async () => {
            const { privateKey, publicKey } = generateRsaKeyPair();
            const jwt: string = mintRefreshToken(privateKey);
            const fetchMock = makeFetch([{ ok: true, status: 200, body: buildJwksResponse(publicKey) }]);
            const client = new ConnectClient({
                baseUrl: "https://connect.example.com",
                sessionBaseUrl: "https://session.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
            });

            const result = await client.verifyRefreshToken(jwt);
            expect(result.body.sid).toBe("session-1");
            expect(result.header.typ).toBe("vnd.sudomimus.application-refresh+jwt");
        });

        it("surfaces TokenError from the underlying verifier", async () => {
            const client = new ConnectClient({
                baseUrl: "https://connect.example.com",
                fetch: makeFetch([]) as unknown as typeof globalThis.fetch,
            });

            await expect(client.verifyAccessToken("garbage")).rejects.toMatchObject({
                name: "TokenError",
                code: "INVALID_JWT",
            });
        });
    });
});

it("rejects mixed signing providers before either runs", () => {
    const clientAuth = { applicationAnchor: "example", signer: async () => "signature", privateKeyPem: "key" };
    // @ts-expect-error the two client authentication providers are mutually exclusive
    expect(() => new ConnectClient({ clientAuth })).toThrow(/exactly one/);
});

it("stops invalid narrowing before signing or dispatch", async () => {
    const signer = jest.fn(async () => "signed");
    const fetch = makeFetch([]);
    const client = new ConnectClient({ fetch, clientAuth: { applicationAnchor: "demo", signer } });
    const cases: Partial<EstablishRequest>[] = [
        { authenticationConstraints: [] },
        { realizeConstraints: [] },
        { returnMethods: [] },
        { authenticationConstraints: [{ method: "STEAM_TICKET", payload: { allowedSteamAppIds: [] } }] },
        {
            authenticationConstraints: [
                { method: "ENTERPRISE_FEDERATION_APPLICATION_MANAGED", payload: { connectorAnchor: " " } },
            ],
        },
        { authenticationConstraints: [{ method: "GOOGLE_OAUTH_BYOA", payload: { connectorAnchor: "" } }] },
        { realizeConstraints: [{ constraintType: "EMAIL", payload: { allowedEmails: [] } }] },
        { realizeConstraints: [{ constraintType: "STEAM_ID", payload: { allowedSteamIds: ["not-decimal"] } }] },
    ];
    for (const options of cases) {
        await expect(client.establish({ applicationAnchor: "demo", ...options })).rejects.toThrow(ConnectConfigError);
    }
    expect(signer).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
});
