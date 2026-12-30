/**
 * @author WMXPY
 * @package Token
 * @namespace Root
 * @description Jwks
 */

import { createPublicKey } from "node:crypto";
import { TokenError } from "./error.js";
import { isApplicationSigningJwk, type ApplicationSigningJwk, type RsaJsonWebKey } from "./signing.js";

export type {
    ApplicationSigningAlgorithm,
    ApplicationSigningJwk,
    MlDsa44JsonWebKey,
    RsaJsonWebKey,
} from "./signing.js";

/** Validate a Session JWKS and index its public keys by their unique identifiers. */
export const indexApplicationJwks = (value: unknown): ReadonlyMap<string, ApplicationSigningJwk> => {
    if (
        typeof value !== "object" ||
        value === null ||
        Object.keys(value).length !== 1 ||
        !("keys" in value) ||
        !Array.isArray(value.keys) ||
        value.keys.length > 32
    ) {
        throw new TokenError("INVALID_JWKS", "Expected an application JWKS with at most 32 keys.");
    }
    const byId = new Map<string, ApplicationSigningJwk>();
    for (const key of value.keys) {
        if (!isApplicationSigningJwk(key) || byId.has(key.kid)) {
            throw new TokenError("INVALID_JWKS", "Invalid application signing key or duplicate kid.");
        }
        byId.set(key.kid, { ...key });
    }
    return byId;
};

/** Convert a registered application signing JWK to a public SPKI PEM. */
export const applicationJwkToPem = (jwk: ApplicationSigningJwk): string => {
    if (!isApplicationSigningJwk(jwk)) {
        throw new TokenError("INVALID_JWKS", "Invalid application signing JWK.");
    }
    return createPublicKey({ key: { ...jwk }, format: "jwk" }).export({ type: "spki", format: "pem" });
};

/** Convert a public RSA JWK into an SPKI PEM accepted by the token verifier. */
export const rsaJwkToPem = (jwk: RsaJsonWebKey): string => {
    // JavaScript callers can pass keys outside the declared RSA type.
    const keyType: unknown = jwk.kty;
    if (keyType !== "RSA") {
        throw new TokenError("INVALID_JWKS", "Expected an RSA application signing JWK.");
    }
    return applicationJwkToPem(jwk);
};
