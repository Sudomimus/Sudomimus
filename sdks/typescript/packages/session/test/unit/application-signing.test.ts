/**
 * @author WMXPY
 * @package Session
 * @namespace Test_Unit
 * @description Application Signing.test
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
    indexApplicationJwks,
    parseAccessToken,
    type ApplicationSigningAlgorithm,
    type ApplicationSigningJwk,
} from "@sudomimus/token";
import { SessionClient } from "../../src";
import { makeFetch } from "../helpers/fetch";

const fixture: {
    verificationTime: string;
    audience: string;
    jwks: { keys: ApplicationSigningJwk[] };
    cases: {
        algorithm: ApplicationSigningAlgorithm;
        kid: string;
        accessToken: string;
        refreshToken: string;
        workloadAccessToken: string;
    }[];
} = JSON.parse(readFileSync(resolve(__dirname, "../../../../../fixtures/application-token-signatures.json"), "utf8"));

describe("Core application signing vectors", () => {
    beforeAll(() => {
        jest.useFakeTimers({ now: new Date(fixture.verificationTime) });
    });
    afterAll(() => {
        jest.useRealTimers();
    });

    it.each(fixture.cases)(
        "verifies $algorithm access, refresh and workload tokens with mixed JWKS",
        async (vector) => {
            const fetch = makeFetch([{ ok: true, status: 200, body: fixture.jwks }]);
            const client = new SessionClient({ fetch });
            for (const token of [
                await client.verifyAccessToken(vector.accessToken),
                await client.verifyRefreshToken(vector.refreshToken),
                await client.verifyWorkloadAccessToken(vector.workloadAccessToken),
            ]) {
                expect(token.header).toMatchObject({ alg: vector.algorithm, kid: vector.kid });
                expect(token.body.aud).toBe(fixture.audience);
            }
            const publicKey = await client.resolveApplicationPublicKey(fixture.audience, vector.kid);
            const access = parseAccessToken(vector.accessToken)!;
            expect(access.verifySignature(publicKey)).toBe(true);
            const jwk = await client.resolveApplicationSigningJwk(fixture.audience, vector.kid);
            expect(access.verifySignature(jwk)).toBe(true);
            expect(access.verifySignature({ ...jwk, kid: "another-key" })).toBe(false);
            for (const other of fixture.jwks.keys.filter((key) => key.kid !== vector.kid)) {
                expect(
                    access.verifySignature(await client.resolveApplicationPublicKey(fixture.audience, other.kid)),
                ).toBe(false);
            }
            const [header, body, signature] = vector.accessToken.split(".");
            const bytes = Buffer.from(signature, "base64url");
            bytes[0] ^= 1;
            await expect(
                client.verifyAccessToken(`${header}.${body}.${bytes.toString("base64url")}`),
            ).rejects.toMatchObject({ code: "INVALID_SIGNATURE" });
            expect(fetch).toHaveBeenCalledTimes(1);
        },
    );

    it("refreshes once when a rotating key first appears", async () => {
        const next = fixture.cases.find((entry) => entry.algorithm === "ML-DSA-44")!;
        const previous = { keys: fixture.jwks.keys.filter((key) => key.kid !== next.kid) };
        const fetch = makeFetch([
            { ok: true, status: 200, body: previous },
            { ok: true, status: 200, body: fixture.jwks },
        ]);
        const client = new SessionClient({ fetch });
        await expect(client.verifyAccessToken(next.accessToken)).resolves.toMatchObject({ header: { kid: next.kid } });
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("validates the whole JWKS before caching it", async () => {
        const [first, second] = fixture.jwks.keys;
        const fetch = makeFetch([
            { ok: true, status: 200, body: { keys: [first, { ...second, kid: first.kid }] } },
            { ok: true, status: 200, body: fixture.jwks },
        ]);
        const client = new SessionClient({ fetch });
        await expect(client.applicationJwks(fixture.audience)).rejects.toMatchObject({ code: "INVALID_JWKS" });
        await expect(client.applicationJwks(fixture.audience)).resolves.toEqual(fixture.jwks);
    });

    it("enforces public key shape, encoding and the rotation limit", () => {
        const rsa = fixture.jwks.keys.find((key) => key.kty === "RSA")!;
        const ml = fixture.jwks.keys.find((key) => key.kty === "AKP")!;
        const keys = Array.from({ length: 32 }, (_, i) => ({ ...rsa, kid: String(i) }));
        expect(indexApplicationJwks({ keys }).size).toBe(32);
        const invalidSets = [
            { keys: [...keys, ml] },
            { keys: [{ ...ml, alg: "RS256" }] },
            { keys: [{ ...ml, pub: ml.pub + "=" }] },
            { keys: [{ ...ml, priv: ml.pub }] },
            { keys: [{ ...rsa, e: "Ag" }] },
            { keys: [{ ...rsa, n: "AQ" }] },
        ];
        for (const jwks of invalidSets) {
            expect(() => indexApplicationJwks(jwks)).toThrow(expect.objectContaining({ code: "INVALID_JWKS" }));
        }
    });
});
