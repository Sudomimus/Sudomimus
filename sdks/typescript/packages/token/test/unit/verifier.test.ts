/**
 * @author WMXPY
 * @package Token
 * @namespace Test_Unit
 * @description Verifier.test
 */

import { ApplicationToken } from "../../src/token";
import { TokenVerifier } from "../../src/verifier";
import {
    generateRsaKeyPair,
    mintAccessToken,
    mintRefreshToken,
    staticResolver,
} from "../helpers/jwt";

describe("TokenVerifier", () => {

    it("verifies a valid access token", async () => {

        const { privateKey, publicKey } = generateRsaKeyPair();
        const jwt: string = mintAccessToken(privateKey);
        const verifier = new TokenVerifier({ resolver: staticResolver(publicKey) });

        const result = await verifier.verifyAccessToken(jwt);
        expect(result.body.sub).toBe("subject-1");
        expect(result.header.typ).toBe("vnd.sudomimus.application-access+jwt");
    });

    it("verifies a valid refresh token", async () => {

        const { privateKey, publicKey } = generateRsaKeyPair();
        const jwt: string = mintRefreshToken(privateKey);
        const verifier = new TokenVerifier({ resolver: staticResolver(publicKey) });

        const result = await verifier.verifyRefreshToken(jwt);
        expect(result.body.rotationVersion).toBe(1);
        expect(result.header.typ).toBe("vnd.sudomimus.application-refresh+jwt");
    });

    it("passes the audience and kid to the resolver", async () => {

        const { privateKey, publicKey } = generateRsaKeyPair();
        const jwt: string = mintAccessToken(privateKey, { audience: "other-anchor" });
        const resolver = jest.fn(async () => publicKey);
        const verifier = new TokenVerifier({ resolver });

        await verifier.verifyAccessToken(jwt);
        expect(resolver).toHaveBeenCalledWith("other-anchor", "key-1");
    });

    it("throws INVALID_JWT on unparseable input", async () => {

        const verifier = new TokenVerifier({ resolver: staticResolver("unused") });

        await expect(verifier.verifyAccessToken("garbage")).rejects.toMatchObject({
            name: "TokenError",
            code: "INVALID_JWT",
        });
    });

    it("throws WRONG_TOKEN_TYPE when an access token is verified as a refresh token", async () => {

        const { privateKey } = generateRsaKeyPair();
        const accessJwt: string = mintAccessToken(privateKey);
        const verifier = new TokenVerifier({ resolver: staticResolver("unused") });

        await expect(verifier.verifyRefreshToken(accessJwt)).rejects.toMatchObject({
            name: "TokenError",
            code: "WRONG_TOKEN_TYPE",
        });
    });

    it("throws MISSING_AUDIENCE when aud is absent", async () => {

        const { privateKey } = generateRsaKeyPair();
        const jwt: string = mintAccessToken(privateKey, { audience: "" });
        const verifier = new TokenVerifier({ resolver: staticResolver("unused") });

        await expect(verifier.verifyAccessToken(jwt)).rejects.toMatchObject({
            name: "TokenError",
            code: "MISSING_AUDIENCE",
        });
    });

    it("throws EXPIRED when expiration is in the past", async () => {

        const { privateKey } = generateRsaKeyPair();
        const jwt: string = mintAccessToken(privateKey, {
            expirationAt: new Date(Date.now() - 60_000),
        });
        const verifier = new TokenVerifier({ resolver: staticResolver("unused") });

        await expect(verifier.verifyAccessToken(jwt)).rejects.toMatchObject({
            name: "TokenError",
            code: "EXPIRED",
        });
    });

    it("throws MISSING_KEY_ID when kid is absent", async () => {

        const { privateKey } = generateRsaKeyPair();
        const jwt = mintAccessToken(privateKey, { keyId: "" });
        const verifier = new TokenVerifier({ resolver: staticResolver("unused") });

        await expect(verifier.verifyAccessToken(jwt)).rejects.toMatchObject({
            name: "TokenError",
            code: "MISSING_KEY_ID",
        });
    });

    it("throws INVALID_SIGNATURE when the resolver returns the wrong key", async () => {

        const minted = generateRsaKeyPair();
        const other = generateRsaKeyPair();
        const jwt: string = mintAccessToken(minted.privateKey);
        const verifier = new TokenVerifier({ resolver: staticResolver(other.publicKey) });

        await expect(verifier.verifyAccessToken(jwt)).rejects.toMatchObject({
            name: "TokenError",
            code: "INVALID_SIGNATURE",
        });
    });

    it("requires a PEM key compatible with the protected algorithm", async () => {

        const { privateKey, publicKey } = generateRsaKeyPair();
        const mismatched = mintAccessToken(privateKey, { algorithm: "ML-DSA-44" });
        const verifier = new TokenVerifier({ resolver: staticResolver(publicKey) });
        await expect(verifier.verifyAccessToken(mismatched)).rejects.toMatchObject({ code: "INVALID_SIGNATURE" });
    });

    it("binds direct PEM verification to the kid and algorithm in the signed bytes", () => {

        const { privateKey, publicKey } = generateRsaKeyPair();
        const access = ApplicationToken.parse(mintAccessToken(privateKey))!;
        expect(access.verifySignature(publicKey)).toBe(true);
        access.header.kid = "other-key";
        expect(access.verifySignature(publicKey)).toBe(false);

        const mismatched = ApplicationToken.parse(mintAccessToken(privateKey, { algorithm: "ML-DSA-44" }))!;
        mismatched.header.alg = "RS256";
        expect(mismatched.verifySignature(publicKey)).toBe(false);
    });
});
