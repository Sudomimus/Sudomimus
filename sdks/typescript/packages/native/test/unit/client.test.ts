/**
 * @author WMXPY
 * @package Native
 * @namespace Test_Unit
 * @description Client.test
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NativeApiError, NativeClient, PRODUCTION_BASE_URL } from "../../src";
import type { DirectIssueAccessKeyResponse, DirectIssueSteamTicketResponse, NativeErrorBody } from "../../src";

const terms = JSON.parse(readFileSync(join(__dirname, "../../../../../fixtures/native-terms.json"), "utf8")) as Record<
    string,
    NativeErrorBody
>;

const VALID_ACCESS_KEY_IDENTIFIER = "acs_k_01890c5e-1234-4abc-9def-0123456789ab";
const VALID_ACCESS_KEY_SECRET = `acs_t_${"a".repeat(64)}`;

type FakeResponseSpec = { ok: boolean; status: number; body?: unknown; rawBody?: string };

const makeFetch = (specs: FakeResponseSpec[]): jest.Mock => {
    const queue: FakeResponseSpec[] = [...specs];

    return jest.fn(async (): Promise<Response> => {
        const next: FakeResponseSpec | undefined = queue.shift();

        if (typeof next === "undefined") {
            throw new Error("makeFetch: no more responses queued");
        }

        const text: string =
            typeof next.rawBody === "string"
                ? next.rawBody
                : typeof next.body === "undefined"
                  ? ""
                  : JSON.stringify(next.body);

        return {
            ok: next.ok,
            status: next.status,
            json: async () => JSON.parse(text),
            text: async () => text,
        } as unknown as Response;
    });
};

describe("NativeClient", () => {
    it("defaults to the production base URL", () => {
        expect(new NativeClient().baseUrl).toBe(PRODUCTION_BASE_URL);
    });

    it("normalizes the base URL", () => {
        const client = new NativeClient({ baseUrl: "https://native.example.com/" });

        expect(client.baseUrl).toBe("https://native.example.com");
    });

    describe("directIssueSteamTicket", () => {
        it("rejects incomplete success responses separately from API denials", async () => {
            const claim = { requirement: "OPTIONAL", state: "DENIED" };
            const issued = {
                applicationAnchor: "anchor-1",
                accessToken: "a-jwt",
                refreshToken: "r-jwt",
                claims: { email: claim, firstName: claim, lastName: claim, avatar: claim, avatarAnimation: claim },
            };
            const request = { applicationAnchor: "anchor-1", steamTicketHex: "deadbeef", steamAppId: 480 };
            for (const body of [
                {},
                { ...issued, refreshToken: " " },
                { ...issued, claims: { ...issued.claims, avatarAnimation: undefined } },
                { ...issued, claims: { ...issued.claims, avatar: { ...claim, requirement: "INVALID" } } },
            ]) {
                const client = new NativeClient({ fetch: async () => Response.json(body) });
                await expect(client.directIssueSteamTicket(request)).rejects.toThrow(TypeError);
            }
        });

        it("POSTs /direct-issue/steam-ticket with the JSON body and returns the response", async () => {
            const expected: DirectIssueSteamTicketResponse = {
                applicationAnchor: "anchor-1",
                accessToken: "a-jwt",
                refreshToken: "r-jwt",
                claims: {
                    email: { requirement: "OFF", state: "UNKNOWN" },
                    firstName: { requirement: "OFF", state: "UNKNOWN" },
                    lastName: { requirement: "OFF", state: "UNKNOWN" },
                    avatar: { requirement: "OFF", state: "UNKNOWN" },
                    avatarAnimation: { requirement: "OFF", state: "UNKNOWN" },
                },
            };
            const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
            const client = new NativeClient({
                baseUrl: "https://native.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
            });

            const result = await client.directIssueSteamTicket({
                applicationAnchor: "anchor-1",
                steamTicketHex: "deadbeef",
                steamAppId: 480,
            });

            expect(result).toEqual(expected);
            const [url, init] = fetchMock.mock.calls[0];
            expect(url).toBe("https://native.example.com/direct-issue/steam-ticket");
            expect(init.method).toBe("POST");
            expect(init.headers).toEqual({ "Content-Type": "application/json", Accept: "application/json" });
            expect(JSON.parse(init.body as string)).toEqual({
                applicationAnchor: "anchor-1",
                steamTicketHex: "deadbeef",
                steamAppId: 480,
            });
        });
    });

    it("submits Steam terms acceptance and retains the required revision on conflict", async () => {
        const fetchMock = makeFetch([
            { ok: false, status: 403, body: terms.steamChallenge },
            { ok: false, status: 409, body: terms.steamConflict },
        ]);
        const client = new NativeClient({ fetch: fetchMock as unknown as typeof globalThis.fetch });
        const request = { applicationAnchor: "anchor-1", steamTicketHex: "abcd", steamAppId: 480 };

        const failure: unknown = await client.directIssueSteamTicket(request).catch((error: unknown) => error);
        expect(failure).toMatchObject({ status: 403, reason: "LegalAgreementRequired", body: terms.steamChallenge });
        if (
            !(failure instanceof NativeApiError) ||
            !failure.body ||
            !("agreement" in failure.body) ||
            !failure.body.agreement
        ) {
            throw new Error("Expected a Steam agreement challenge");
        }
        const challenge = failure.body.agreement;
        const agreementAcceptance = {
            revision: challenge.requiredRevision,
            locale: "en-US",
            contentSha256: challenge.locales["en-US"].contentSha256,
            confirmed: true,
        } as const;

        await expect(
            client.directIssueSteamTicket({ ...request, steamTicketHex: "ef01", agreementAcceptance }),
        ).rejects.toMatchObject({ status: 409, reason: "LegalAgreementRevisionMismatch", body: terms.steamConflict });
        expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([
            request,
            { ...request, steamTicketHex: "ef01", agreementAcceptance },
        ]);
    });

    describe("directIssueAccessKey", () => {
        it("POSTs /direct-issue/access-key with the JSON body and returns the response", async () => {
            const expected: DirectIssueAccessKeyResponse = {
                applicationAnchor: "anchor-1",
                accessToken: "a-jwt",
                refreshToken: "r-jwt",
                claims: {
                    email: { requirement: "OFF", state: "UNKNOWN" },
                    firstName: { requirement: "OFF", state: "UNKNOWN" },
                    lastName: { requirement: "OFF", state: "UNKNOWN" },
                    avatar: { requirement: "OFF", state: "UNKNOWN" },
                    avatarAnimation: { requirement: "OFF", state: "UNKNOWN" },
                },
            };
            const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
            const client = new NativeClient({
                baseUrl: "https://native.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
            });

            const result = await client.directIssueAccessKey({
                applicationAnchor: "anchor-1",
                accessKeyIdentifier: VALID_ACCESS_KEY_IDENTIFIER,
                accessKeySecret: VALID_ACCESS_KEY_SECRET,
            });

            expect(result).toEqual(expected);
            const [url, init] = fetchMock.mock.calls[0];
            expect(url).toBe("https://native.example.com/direct-issue/access-key");
            expect(init.method).toBe("POST");
            expect(init.headers).toEqual({ "Content-Type": "application/json", Accept: "application/json" });
            expect(JSON.parse(init.body as string)).toEqual({
                applicationAnchor: "anchor-1",
                accessKeyIdentifier: VALID_ACCESS_KEY_IDENTIFIER,
                accessKeySecret: VALID_ACCESS_KEY_SECRET,
            });
        });

        it("surfaces opaque 401 AccessKeyDirectDenied on any credential failure", async () => {
            const fetchMock = makeFetch([{ ok: false, status: 401, body: { reason: "AccessKeyDirectDenied" } }]);
            const client = new NativeClient({
                baseUrl: "https://native.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
            });

            await expect(
                client.directIssueAccessKey({
                    applicationAnchor: "anchor-1",
                    accessKeyIdentifier: VALID_ACCESS_KEY_IDENTIFIER,
                    accessKeySecret: VALID_ACCESS_KEY_SECRET,
                }),
            ).rejects.toMatchObject({ name: "NativeApiError", status: 401, reason: "AccessKeyDirectDenied" });
        });

        it("surfaces 403 layer rejections", async () => {
            const fetchMock = makeFetch([{ ok: false, status: 403, body: { reason: "Layer1Denied" } }]);
            const client = new NativeClient({
                baseUrl: "https://native.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
            });

            await expect(
                client.directIssueAccessKey({
                    applicationAnchor: "anchor-1",
                    accessKeyIdentifier: VALID_ACCESS_KEY_IDENTIFIER,
                    accessKeySecret: VALID_ACCESS_KEY_SECRET,
                }),
            ).rejects.toMatchObject({ name: "NativeApiError", status: 403, reason: "Layer1Denied" });
        });
    });

    describe("createErrand", () => {
        it("POSTs /errand with the JSON body and returns the response", async () => {
            const expected = {
                errand: {
                    errandKey: "ernd_courier-route-abcdef012345-seal",
                    url: "https://via.sudomimus.com/errand?key=ernd_courier-route-abcdef012345-seal",
                    expiresAt: "2026-06-10T12:30:00.000Z",
                },
                claims: {
                    email: { requirement: "REQUIRED", state: "UNKNOWN" },
                    firstName: { requirement: "OFF", state: "UNKNOWN" },
                    lastName: { requirement: "OFF", state: "UNKNOWN" },
                    avatar: { requirement: "OFF", state: "UNKNOWN" },
                    avatarAnimation: { requirement: "OFF", state: "UNKNOWN" },
                },
            };
            const fetchMock = makeFetch([{ ok: true, status: 200, body: expected }]);
            const client = new NativeClient({
                baseUrl: "https://native.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
            });

            const result = await client.createErrand({ accessToken: "a-jwt" });

            expect(result).toEqual(expected);
            const [url, init] = fetchMock.mock.calls[0];
            expect(url).toBe("https://native.example.com/errand");
            expect(init.method).toBe("POST");
            expect(init.headers).toEqual({ "Content-Type": "application/json", Accept: "application/json" });
            expect(JSON.parse(init.body as string)).toEqual({ accessToken: "a-jwt" });
        });
    });

    describe("errandStatus", () => {
        it("GETs /errand/{errandKey}/status and returns the status", async () => {
            const fetchMock = makeFetch([{ ok: true, status: 200, body: { status: "COMPLETED" } }]);
            const client = new NativeClient({
                baseUrl: "https://native.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
            });

            const result = await client.errandStatus("ernd_courier-route-abcdef012345-seal");

            expect(result.status).toBe("COMPLETED");
            const [url, init] = fetchMock.mock.calls[0];
            expect(url).toBe("https://native.example.com/errand/ernd_courier-route-abcdef012345-seal/status");
            expect(init.method).toBe("GET");
            expect(new Headers(init.headers).has("Authorization")).toBe(false);
            expect(init.body).toBeUndefined();
        });

        it("exposes the claims view and errand handoff on a claim-gate 403", async () => {
            const fetchMock = makeFetch([
                {
                    ok: false,
                    status: 403,
                    body: {
                        reason: "ClaimConsentRequired",
                        claims: {
                            email: { requirement: "REQUIRED", state: "UNKNOWN" },
                            firstName: { requirement: "OFF", state: "UNKNOWN" },
                            lastName: { requirement: "OFF", state: "UNKNOWN" },
                            avatar: { requirement: "OFF", state: "UNKNOWN" },
                            avatarAnimation: { requirement: "OFF", state: "UNKNOWN" },
                        },
                        errand: {
                            errandKey: "ernd_courier-route-abcdef012345-seal",
                            url: "https://via.sudomimus.com/errand?key=ernd_courier-route-abcdef012345-seal",
                            expiresAt: new Date(Date.now() + 60_000).toISOString(),
                        },
                    },
                },
            ]);
            const client = new NativeClient({
                baseUrl: "https://native.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
            });

            await expect(
                client.directIssueAccessKey({
                    applicationAnchor: "anchor-1",
                    accessKeyIdentifier: VALID_ACCESS_KEY_IDENTIFIER,
                    accessKeySecret: VALID_ACCESS_KEY_SECRET,
                }),
            ).rejects.toMatchObject({
                name: "NativeApiError",
                status: 403,
                reason: "ClaimConsentRequired",
                body: {
                    errand: { errandKey: "ernd_courier-route-abcdef012345-seal" },
                    claims: { email: { state: "UNKNOWN" } },
                },
            });
        });
    });

    describe("error handling", () => {
        it("preserves a generic response without a denial reason", async () => {
            const body: NativeErrorBody = {};
            const fetch = makeFetch([{ ok: false, status: 400, body }]);
            const client = new NativeClient({ fetch });
            await expect(client.errandStatus("unknown")).rejects.toMatchObject({
                status: 400,
                reason: undefined,
                body,
            });
        });

        it("throws NativeApiError with parsed reason on a JSON error body", async () => {
            const fetchMock = makeFetch([{ ok: false, status: 403, body: { reason: "Layer1Denied" } }]);
            const client = new NativeClient({
                baseUrl: "https://native.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
            });

            await expect(
                client.directIssueSteamTicket({
                    applicationAnchor: "anchor-1",
                    steamTicketHex: "deadbeef",
                    steamAppId: 480,
                }),
            ).rejects.toMatchObject({ name: "NativeApiError", status: 403, reason: "Layer1Denied" });
        });

        it("surfaces 409 replay-protection conflicts", async () => {
            const fetchMock = makeFetch([{ ok: false, status: 409, body: { reason: "ReplayProtectionAlreadySeen" } }]);
            const client = new NativeClient({
                baseUrl: "https://native.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
            });

            await expect(
                client.directIssueSteamTicket({
                    applicationAnchor: "anchor-1",
                    steamTicketHex: "deadbeef",
                    steamAppId: 480,
                }),
            ).rejects.toMatchObject({ name: "NativeApiError", status: 409, reason: "ReplayProtectionAlreadySeen" });
        });

        it("surfaces a bodyless 429 rate-limit response", async () => {
            const fetchMock = makeFetch([{ ok: false, status: 429, rawBody: "" }]);
            const client = new NativeClient({
                baseUrl: "https://native.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
            });

            let caught: unknown;

            try {
                await client.directIssueSteamTicket({
                    applicationAnchor: "anchor-1",
                    steamTicketHex: "deadbeef",
                    steamAppId: 480,
                });
            } catch (err) {
                caught = err;
            }

            expect(caught).toBeInstanceOf(NativeApiError);
            const apiError = caught as NativeApiError;
            expect(apiError.status).toBe(429);
            expect(apiError.reason).toBeUndefined();
            expect(apiError.body).toBeUndefined();
        });

        it("surfaces a bodyless 503 admission-counter failure", async () => {
            const fetchMock = makeFetch([{ ok: false, status: 503, rawBody: "" }]);
            const client = new NativeClient({
                baseUrl: "https://native.example.com",
                fetch: fetchMock as unknown as typeof globalThis.fetch,
            });

            await expect(
                client.directIssueAccessKey({
                    applicationAnchor: "anchor-1",
                    accessKeyIdentifier: "acs_k_01890c5e-1234-4abc-9def-0123456789ab",
                    accessKeySecret: `acs_t_${"a".repeat(64)}`,
                }),
            ).rejects.toMatchObject({ name: "NativeApiError", status: 503, reason: undefined, body: undefined });
        });
    });
});

it("rejects swapped access key fields before dispatch without echoing either value", async () => {
    const fetch = makeFetch([]);
    const client = new NativeClient({ fetch });
    await expect(
        client.directIssueAccessKey({
            applicationAnchor: "demo",
            accessKeyIdentifier: VALID_ACCESS_KEY_SECRET,
            accessKeySecret: VALID_ACCESS_KEY_IDENTIFIER,
        }),
    ).rejects.toThrow(/^Invalid accessKeyIdentifier\.$/u);
    expect(fetch).not.toHaveBeenCalled();
});

it("preserves the denial without offering incomplete Steam terms", async () => {
    const body = structuredClone(terms.steamChallenge);
    if (!body || !("agreement" in body) || !body.agreement) {
        throw new Error("Invalid fixture");
    }
    Reflect.deleteProperty(body.agreement.locales, "zh-CN");
    const client = new NativeClient({ fetch: makeFetch([{ ok: false, status: 403, body }]) });
    const failure = await client
        .directIssueSteamTicket({ applicationAnchor: "demo", steamTicketHex: "abcd", steamAppId: 480 })
        .catch((error: unknown) => error);
    expect(failure).toMatchObject({ status: 403, body: { reason: "LegalAgreementRequired" } });
    expect(failure).not.toHaveProperty("body.agreement");
});
