/**
 * @author WMXPY
 * @package Session
 * @namespace Test_Unit
 * @description Client.test
 */

import { JWTToken } from "@sudoo/jwt";
import {
    CLIENT_JWT_AUDIENCE,
    CLIENT_JWT_AUTH_SCHEME,
    PRODUCTION_BASE_URL,
    SessionApiError,
    SessionClient,
    SessionConfigError,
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

describe("SessionClient", () => {

    it("uses and normalizes the production base URL by default", () => {

        expect(new SessionClient().baseUrl).toBe(PRODUCTION_BASE_URL);
        expect(new SessionClient({ baseUrl: "https://session.example.com/" }).baseUrl)
            .toBe("https://session.example.com");
    });

    it("GETs /health", async () => {

        const expected: HealthResponse = { status: "ok", service: "session", version: "1" };
        const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
        const client = new SessionClient({
            baseUrl: "https://session.example.com",
            fetch: fetchMock as unknown as typeof globalThis.fetch,
        });

        await expect(client.health()).resolves.toEqual(expected);
        expect(fetchMock.mock.calls[0][0]).toBe("https://session.example.com/health");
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
            fetch: fetchMock as unknown as typeof globalThis.fetch,
        });

        await expect(client.refresh({ refreshToken: "r1" })).resolves.toEqual(expected);
        expect(fetchMock.mock.calls[0][0]).toBe("https://session.example.com/refresh");
        expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toEqual({ refreshToken: "r1" });
    });

    it("POSTs /introspect without client auth", async () => {

        const expected: IntrospectResponse = {
            status: "active",
            recommendedRecheckSeconds: 30,
        };
        const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
        const client = new SessionClient({
            baseUrl: "https://session.example.com",
            fetch: fetchMock as unknown as typeof globalThis.fetch,
        });

        await expect(client.introspect({ accessToken: "a1" })).resolves.toEqual(expected);
        expect(fetchMock.mock.calls[0][0]).toBe("https://session.example.com/introspect");
        expect((fetchMock.mock.calls[0][1].headers as Record<string, string>)["Authorization"])
            .toBeUndefined();
    });

    it("GETs /userinfo with the access token as a Bearer credential", async () => {

        const expected: UserInfoResponse = { sub: "subject-1", email: "ada@example.com" };
        const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
        const client = new SessionClient({
            baseUrl: "https://session.example.com",
            fetch: fetchMock as unknown as typeof globalThis.fetch,
        });

        await expect(client.userinfo("a1")).resolves.toEqual(expected);
        expect(fetchMock.mock.calls[0][0]).toBe("https://session.example.com/userinfo");
        expect((fetchMock.mock.calls[0][1].headers as Record<string, string>)["Authorization"])
            .toBe("Bearer a1");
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

        await expect(client.claimState("a1")).resolves.toEqual(expected);
        expect(fetchMock.mock.calls[0][0]).toBe("https://session.example.com/claim-state");
    });

    it.each([true, false])("POSTs /logout and preserves revoked=%s on HTTP 200", async (revoked) => {

        const expected: LogoutResponse = { revoked };
        const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
        const client = new SessionClient({
            baseUrl: "https://session.example.com",
            fetch: fetchMock as unknown as typeof globalThis.fetch,
        });

        await expect(client.logout({ refreshToken: "r1" })).resolves.toEqual(expected);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe("https://session.example.com/logout");
        expect(init.method).toBe("POST");
        expect(JSON.parse(init.body as string)).toEqual({ refreshToken: "r1" });
    });

    it("requires clientAuth for /revoke-all", async () => {

        const client = new SessionClient({
            baseUrl: "https://session.example.com",
            fetch: makeFetch([]) as unknown as typeof globalThis.fetch,
        });

        await expect(client.revokeAll({ subject: "subject-1" }))
            .rejects.toBeInstanceOf(SessionConfigError);
    });

    it("POSTs /revoke-all with a session-audience client-auth JWT", async () => {

        const { privateKey, publicKey } = generateRsaKeyPair();
        const expected: RevokeAllResponse = { revoked: true };
        const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
        const client = new SessionClient({
            baseUrl: "https://session.example.com",
            fetch: fetchMock as unknown as typeof globalThis.fetch,
            clientAuth: {
                applicationAnchor: APPLICATION_ANCHOR,
                privateKeyPem: privateKey,
            },
        });

        await expect(client.revokeAll({ subject: "subject-1" })).resolves.toEqual(expected);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe("https://session.example.com/revoke-all");
        const headers = init.headers as Record<string, string>;
        const jwt = headers["Authorization"].slice(CLIENT_JWT_AUTH_SCHEME.length + 1);
        const parsed = JWTToken.fromTokenOrNull<Record<string, unknown>, {
            iss: string;
            aud: string;
        }>(jwt);
        expect(headers["Authorization"]).toMatch(new RegExp(`^${CLIENT_JWT_AUTH_SCHEME} `));
        expect(parsed).not.toBeNull();
        expect(parsed!.body.iss).toBe(APPLICATION_ANCHOR);
        expect(parsed!.body.aud).toBe(CLIENT_JWT_AUDIENCE);
        expect(parsed!.verifySignature(publicKey)).toBe(true);
    });

    it.each(["", "not JSON", "null", '"expired"', "[]"])("preserves a 401 without an error object (%s)", async (rawBody) => {

        const client = new SessionClient({
            fetch: makeFetch([{ ok: false, status: 401, rawBody }]) as unknown as typeof globalThis.fetch,
        });

        await expect(client.refresh({ refreshToken: "bad" })).rejects.toMatchObject({
            name: "SessionApiError",
            status: 401,
            reason: undefined,
            body: undefined,
        });
    });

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
        const fetchMock = makeFetch([{
            ok: true,
            status: 200,
            body: buildJwksResponse(publicKey),
            headers: { "Cache-Control": "public, max-age=300" },
        }]);
        const client = new SessionClient({
            baseUrl: "https://session.example.com",
            fetch: fetchMock as unknown as typeof globalThis.fetch,
        });

        await expect(client.verifyAccessToken(mintAccessToken(privateKey)))
            .resolves.toMatchObject({ body: { sub: "subject-1" } });
        await expect(client.verifyAccessToken(mintAccessToken(privateKey)))
            .resolves.toMatchObject({ body: { sub: "subject-1" } });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock.mock.calls[0][0]).toBe(
            "https://session.example.com/applications/anchor-1/jwks.json",
        );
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

        await expect(client.verifyAccessToken(mintAccessToken(privateKey)))
            .resolves.toMatchObject({ body: { sub: "subject-1" } });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
});
