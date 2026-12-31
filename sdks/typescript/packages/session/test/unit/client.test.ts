/**
 * @author WMXPY
 * @package Session
 * @namespace Test_Unit
 * @description Client.test
 */

import { createHash } from "node:crypto";
import { JWTToken } from "@sudoo/jwt";
import {
    CLIENT_JWT_AUTH_SCHEME,
    PRODUCTION_BASE_URL,
    SessionClient,
    SessionConfigError,
    SessionApiError,
    SessionRefreshResponseError,
} from "../../src";
import type {
    HealthResponse,
    ClaimStateResponse,
    IntrospectResponse,
    LogoutResponse,
    RefreshResponse,
    RevokeAllResponse,
    UserInfoResponse,
} from "../../src";
import { buildJwksResponse, makeFetch } from "../helpers/fetch";
import { APPLICATION_ANCHOR, generateRsaKeyPair, mintAccessToken } from "../helpers/jwt";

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
    expect(url).toBe(`https://session.example.com/${path}`);
    expect(init.method).toBe("POST");
    const headers = new Headers(init.headers);
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(headers.has("Authorization")).toBe(false);
    expect(JSON.parse(init.body)).toEqual(body);
};

const expectGet = (fetchMock: jest.Mock, path: string, authorization: string | null): void => {
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`https://session.example.com/${path}`);
    expect(init.method).toBe("GET");
    expect(new Headers(init.headers).get("Authorization")).toBe(authorization);
    expect(init.body).toBeUndefined();
};

describe("SessionClient", () => {
    it("uses and normalizes the production base URL by default", () => {
        expect(new SessionClient().baseUrl).toBe(PRODUCTION_BASE_URL);
        expect(new SessionClient({ baseUrl: "https://session.example.com/" }).baseUrl).toBe(
            "https://session.example.com",
        );
    });

    it("GETs /health", async () => {
        const expected: HealthResponse = { status: "ok", service: "session", version: "1" };
        const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
        const client = new SessionClient({
            baseUrl: "https://session.example.com",
            fetch: fetchMock as unknown as typeof globalThis.fetch,
        });

        await expect(client.health()).resolves.toEqual(expected);
        expectGet(fetchMock, "health", null);
    });

    it.each([
        { ...claims, avatarAnimation: undefined },
        { ...claims, email: { requirement: "OFF", state: "INVALID" } },
        { ...claims, lastName: { requirement: "INVALID", state: "UNKNOWN" } },
    ])("rejects incomplete or invalid claim states on refresh %#", async (invalid) => {
        const fetch = async () => Response.json({ accessToken: "a2", refreshToken: "r2", claims: invalid });
        const client = new SessionClient({ fetch });
        await expect(client.refresh({ refreshToken: "r1" })).rejects.toBeInstanceOf(SessionRefreshResponseError);
    });

    it("POSTs /refresh", async () => {
        const expected: RefreshResponse = { accessToken: "a2", refreshToken: "r2", claims };
        const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
        const client = new SessionClient({
            baseUrl: "https://session.example.com",
            clientAuth: { applicationAnchor: APPLICATION_ANCHOR, signer: async () => "unused.jwt" },
            fetch: fetchMock as unknown as typeof globalThis.fetch,
        });

        await expect(client.refresh({ refreshToken: "r1" })).resolves.toEqual(expected);
        expectUnsignedPost(fetchMock, "refresh", { refreshToken: "r1" });
    });

    it("POSTs only the access token to /introspect without client auth", async () => {
        const expected: IntrospectResponse = { status: "active", recommendedRecheckSeconds: 30 };
        const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
        const client = new SessionClient({
            baseUrl: "https://session.example.com",
            clientAuth: { applicationAnchor: APPLICATION_ANCHOR, signer: async () => "unused.jwt" },
            fetch: fetchMock as unknown as typeof globalThis.fetch,
        });

        const pair = { accessToken: "a1", refreshToken: "r1" };
        await expect(client.introspect(pair)).resolves.toEqual(expected);
        expectUnsignedPost(fetchMock, "introspect", { accessToken: "a1" });
    });

    it.each([
        { status: 401, error: "invalid_token" },
        { status: 503, error: "temporarily_unavailable" },
    ])("distinguishes UserInfo $error without a cast", async ({ status, error }) => {
        const client = new SessionClient({ fetch: makeFetch([{ ok: false, status, body: { error } }]) });
        try {
            await client.userinfo("a1");
            throw new Error("Expected UserInfo to fail");
        } catch (failure) {
            if (!(failure instanceof SessionApiError) || !failure.body || !("error" in failure.body)) {
                throw failure;
            }
            expect(failure.status).toBe(status);
            expect(failure.body.error === "temporarily_unavailable").toBe(status === 503);
            expect(failure.body.error).toBe(error);
        }
    });

    it("GETs /userinfo with the access token as a Bearer credential", async () => {
        const expected: UserInfoResponse = { sub: "subject-1", email: "ada@example.com" };
        const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
        const client = new SessionClient({
            baseUrl: "https://session.example.com",
            fetch: fetchMock as unknown as typeof globalThis.fetch,
        });

        await expect(client.userinfo("a1")).resolves.toEqual(expected);
        expectGet(fetchMock, "userinfo", "Bearer a1");
    });

    it("GETs /claim-state with the access token as a Bearer credential", async () => {
        const expected: ClaimStateResponse = {
            sub: "subject-1",
            claims: {
                email: { requirement: "OFF", state: "UNKNOWN" },
                given_name: { requirement: "OFF", state: "UNKNOWN" },
                family_name: { requirement: "OFF", state: "UNKNOWN" },
                picture: { requirement: "OFF", state: "UNKNOWN" },
                picture_animated: { requirement: "OFF", state: "UNKNOWN" },
            },
        };
        const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
        const client = new SessionClient({
            baseUrl: "https://session.example.com",
            fetch: fetchMock as unknown as typeof globalThis.fetch,
        });

        await expect(client.claimState("a3")).resolves.toEqual(expected);
        expectGet(fetchMock, "claim-state", "Bearer a3");
    });

    it.each([true, false])("POSTs /logout and preserves revoked=%s on HTTP 200", async (revoked) => {
        const expected: LogoutResponse = { revoked };
        const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
        const client = new SessionClient({
            baseUrl: "https://session.example.com",
            clientAuth: { applicationAnchor: APPLICATION_ANCHOR, signer: async () => "unused.jwt" },
            fetch: fetchMock as unknown as typeof globalThis.fetch,
        });

        await expect(client.logout({ refreshToken: "r1" })).resolves.toEqual(expected);
        expectUnsignedPost(fetchMock, "logout", { refreshToken: "r1" });
    });

    it("requires clientAuth for /revoke-all", async () => {
        const client = new SessionClient({
            baseUrl: "https://session.example.com",
            fetch: makeFetch([]) as unknown as typeof globalThis.fetch,
        });

        await expect(client.revokeAll({ subject: "subject-1" })).rejects.toBeInstanceOf(SessionConfigError);
    });

    it("POSTs /revoke-all with a session-audience client-auth JWT", async () => {
        const { privateKey, publicKey } = generateRsaKeyPair();
        const expected: RevokeAllResponse = { revoked: true };
        const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
        const client = new SessionClient({
            baseUrl: "https://session.example.com",
            fetch: fetchMock as unknown as typeof globalThis.fetch,
            clientAuth: { applicationAnchor: APPLICATION_ANCHOR, privateKeyPem: privateKey },
        });

        await expect(client.revokeAll({ subject: "subject-1" })).resolves.toEqual(expected);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe("https://session.example.com/revoke-all");
        expect(init.method).toBe("POST");
        expect(JSON.parse(init.body)).toEqual({ subject: "subject-1" });
        const headers = init.headers as Record<string, string>;
        expect(headers["Content-Type"]).toBe("application/json");
        const jwt = headers["Authorization"].slice(CLIENT_JWT_AUTH_SCHEME.length + 1);
        const parsed = JWTToken.fromTokenOrNull<
            Record<string, unknown>,
            { iss: string; aud: string; body_sha256: string }
        >(jwt);
        expect(headers["Authorization"]).toMatch(/^SudomimusClientJWT \S+$/);
        expect(parsed).not.toBeNull();
        expect(parsed!.body.iss).toBe(APPLICATION_ANCHOR);
        expect(parsed!.body.aud).toBe("sudomimus-session");
        expect(parsed!.body.body_sha256).toBe(createHash("sha256").update(init.body).digest("base64"));
        expect(parsed!.verifySignature(publicKey)).toBe(true);
    });

    it.each(["", "not JSON", "null", '"expired"', "[]"])(
        "preserves a 401 without an error object (%s)",
        async (rawBody) => {
            const client = new SessionClient({
                fetch: makeFetch([{ ok: false, status: 401, rawBody }]) as unknown as typeof globalThis.fetch,
            });

            await expect(client.refresh({ refreshToken: "bad" })).rejects.toMatchObject({
                name: "SessionApiError",
                status: 401,
                reason: undefined,
                body: undefined,
            });
        },
    );

    it("throws SessionApiError with parsed reasons", async () => {
        const fetchMock = makeFetch([{ ok: false, status: 401, body: { reason: "RefreshTokenExpired" } }]);
        const client = new SessionClient({
            baseUrl: "https://session.example.com",
            fetch: fetchMock as unknown as typeof globalThis.fetch,
        });

        await expect(client.refresh({ refreshToken: "bad" })).rejects.toMatchObject({
            name: "SessionApiError",
            status: 401,
            reason: "RefreshTokenExpired",
        } satisfies Partial<SessionApiError>);
    });

    it("fetches JWKS, caches it, and verifies tokens by kid", async () => {
        const { privateKey, publicKey } = generateRsaKeyPair();
        const fetchMock = makeFetch([
            {
                ok: true,
                status: 200,
                body: buildJwksResponse(publicKey),
                headers: { "Cache-Control": "public, max-age=300" },
            },
        ]);
        const client = new SessionClient({
            baseUrl: "https://session.example.com",
            fetch: fetchMock as unknown as typeof globalThis.fetch,
        });

        await expect(client.verifyAccessToken(mintAccessToken(privateKey))).resolves.toMatchObject({
            body: { sub: "subject-1" },
        });
        await expect(client.verifyAccessToken(mintAccessToken(privateKey))).resolves.toMatchObject({
            body: { sub: "subject-1" },
        });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock.mock.calls[0][0]).toBe("https://session.example.com/applications/anchor-1/jwks.json");
    });

    it("refreshes JWKS once when kid is unknown", async () => {
        const { privateKey, publicKey } = generateRsaKeyPair();
        const fetchMock = makeFetch([
            { ok: true, status: 200, body: { keys: [] } },
            { ok: true, status: 200, body: buildJwksResponse(publicKey) },
        ]);
        const client = new SessionClient({
            baseUrl: "https://session.example.com",
            fetch: fetchMock as unknown as typeof globalThis.fetch,
        });

        await expect(client.verifyAccessToken(mintAccessToken(privateKey))).resolves.toMatchObject({
            body: { sub: "subject-1" },
        });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
});

it("rejects mixed signing providers before either runs", () => {
    const clientAuth = { applicationAnchor: "example", signer: async () => "signature", privateKeyPem: "key" };
    // @ts-expect-error the two client authentication providers are mutually exclusive
    expect(() => new SessionClient({ clientAuth })).toThrow(/exactly one/);
});

it("distinguishes negative logout from failed revocation and rejects unknown status", async () => {
    const fetch = makeFetch([
        { ok: true, status: 200, body: { revoked: false } },
        { ok: true, status: 200, body: { revoked: false } },
        { ok: true, status: 200, body: { status: "other", recommendedRecheckSeconds: 1 } },
    ]);
    const client = new SessionClient({
        fetch,
        clientAuth: { applicationAnchor: "demo", signer: async () => "signed" },
    });
    await expect(client.logout({ refreshToken: "token" })).resolves.toEqual({ revoked: false });
    await expect(client.revokeAll({ subject: "one" })).rejects.toThrow(/acknowledgement/);
    await expect(client.introspect({ accessToken: "token" })).rejects.toThrow(/introspection/);
});
