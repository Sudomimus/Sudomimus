/**
 * @author WMXPY
 * @package Native
 * @namespace Test_Unit
 * @description Public Key Assertion.test
 */

import { createHash } from "node:crypto";
import { NativeClient, signPublicKeyRequest } from "../../src";

const decodeJson = (segment: string): Record<string, unknown> =>
    JSON.parse(Buffer.from(segment, "base64url").toString("utf8")) as Record<string, unknown>;

describe("signPublicKeyRequest", () => {
    it("binds the supplied nonce and exact body bytes into the assertion", async () => {
        let captured: Uint8Array = new Uint8Array();
        const signed = await signPublicKeyRequest(
            { applicationAnchor: "anchor-1" },
            {
                keyId: "pky_test",
                sign: (input) => {
                    captured = input;
                    return new Uint8Array(64).fill(7);
                },
            },
            new Date("2026-08-29T12:00:00Z"),
            new Uint8Array(16).fill(3),
        );

        expect(signed.body).toBe('{"applicationAnchor":"anchor-1"}');
        const [scheme, assertion] = signed.authorization.split(" ");
        expect(scheme).toBe("SudomimusPublicKeyJWT");
        const [headerSegment, claimsSegment, signatureSegment] = assertion.split(".");
        expect(decodeJson(headerSegment)).toEqual({
            alg: "EdDSA",
            typ: "vnd.sudomimus.public-key-assertion+jwt",
            kid: "pky_test",
        });
        expect(decodeJson(claimsSegment)).toMatchObject({
            iss: "pky_test",
            aud: "sudomimus-native-public-key",
            jti: Buffer.alloc(16, 3).toString("base64url"),
            iat: 1788004800,
            exp: 1788004860,
            requestHash: createHash("sha256").update(signed.body).digest("base64url"),
        });
        expect(new TextDecoder().decode(captured)).toBe(`${headerSegment}.${claimsSegment}`);
        expect(Buffer.from(signatureSegment, "base64url")).toEqual(Buffer.alloc(64, 7));
    });

    it("POSTs a new public-key assertion bound to the delivered request on each attempt", async () => {
        const requests: Request[] = [];
        const client = new NativeClient({
            baseUrl: "https://native.example.com",
            fetch: async (input, init) => {
                requests.push(new Request(input, init));
                const claim = { requirement: "OFF", state: "UNKNOWN" };
                return Response.json({
                    applicationAnchor: "anchor-1",
                    accessToken: "access",
                    refreshToken: "refresh",
                    claims: { email: claim, firstName: claim, lastName: claim, avatar: claim, avatarAnimation: claim },
                });
            },
        });
        const credential = { keyId: "pky_test", sign: () => new Uint8Array(64).fill(7) };
        await client.directIssuePublicKey({ applicationAnchor: "anchor-1" }, credential);
        await client.directIssuePublicKey({ applicationAnchor: "anchor-1" }, credential);

        expect(requests).toHaveLength(2);
        const ids = new Set<unknown>();
        for (const request of requests) {
            expect(request.url).toBe("https://native.example.com/direct-issue/public-key");
            expect(request.method).toBe("POST");
            expect(request.headers.get("Content-Type")).toBe("application/json");
            const body = await request.text();
            expect(JSON.parse(body)).toEqual({ applicationAnchor: "anchor-1" });
            const authorization = request.headers.get("Authorization")!;
            expect(authorization).toMatch(/^SudomimusPublicKeyJWT [\w-]+\.[\w-]+\.[\w-]+$/);
            const claims = decodeJson(authorization.split(".")[1]);
            expect(claims.requestHash).toBe(createHash("sha256").update(body).digest("base64url"));
            expect(claims.jti).toMatch(/^[\w-]{22}$/);
            ids.add(claims.jti);
        }
        expect(ids.size).toBe(2);
    });
});
