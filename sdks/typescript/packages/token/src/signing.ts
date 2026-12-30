/**
 * @author WMXPY
 * @package Token
 * @namespace Root
 * @description Signing
 */

import { constants, createPublicKey, verify, type KeyObject } from "node:crypto";

export interface RsaJsonWebKey {
    readonly kty: "RSA";
    readonly n: string;
    readonly e: string;
    readonly kid: string;
    readonly use: "sig";
    readonly alg: "RS256";
}

export interface MlDsa44JsonWebKey {
    readonly kty: "AKP";
    readonly pub: string;
    readonly kid: string;
    readonly use: "sig";
    readonly alg: "ML-DSA-44";
}

export type ApplicationSigningJwk = RsaJsonWebKey | MlDsa44JsonWebKey;
export type ApplicationSigningAlgorithm = ApplicationSigningJwk["alg"];

export const decodeBase64Url = (value: unknown): Buffer | null => {
    if (typeof value !== "string" || value.length === 0) {
        return null;
    }
    const bytes = Buffer.from(value, "base64url");
    return bytes.toString("base64url") === value ? bytes : null;
};

const validRsaParameters = (value: Record<string, unknown>): boolean => {
    const n = decodeBase64Url(value.n);
    const e = decodeBase64Url(value.e);
    return (
        n !== null &&
        n[0] !== 0 &&
        (n.length > 256 || (n.length === 256 && n[0] >= 128)) &&
        (n[n.length - 1] & 1) === 1 &&
        e !== null &&
        e[0] !== 0 &&
        (e.length > 1 || e[0] >= 3) &&
        (e[e.length - 1] & 1) === 1 &&
        (e.length < n.length || (e.length === n.length && e.compare(n) < 0))
    );
};

interface SigningProfile {
    readonly fields: readonly string[];
    readonly keyType: string;
    readonly validateJwk: (value: Record<string, unknown>) => boolean;
    readonly verify: (key: KeyObject, input: Buffer, signature: Buffer) => boolean;
}

const profiles: Readonly<Record<ApplicationSigningAlgorithm, SigningProfile>> = {
    RS256: {
        fields: ["alg", "kid", "kty", "use", "n", "e"],
        keyType: "rsa",
        validateJwk: (value) => value.kty === "RSA" && validRsaParameters(value),
        verify: (key, input, signature) =>
            (key.asymmetricKeyDetails?.modulusLength ?? 0) >= 2048 &&
            verify("sha256", input, { key, padding: constants.RSA_PKCS1_PADDING }, signature),
    },
    "ML-DSA-44": {
        fields: ["alg", "kid", "kty", "use", "pub"],
        keyType: "ml-dsa-44",
        validateJwk: (value) => value.kty === "AKP" && decodeBase64Url(value.pub)?.length === 1312,
        verify: (key, input, signature) => verify(null, input, key, signature),
    },
};

export const isApplicationSigningAlgorithm = (value: unknown): value is ApplicationSigningAlgorithm =>
    typeof value === "string" && Object.hasOwn(profiles, value);

export const isApplicationSigningJwk = (value: unknown): value is ApplicationSigningJwk => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const key = value as Record<string, unknown>;
    if (
        key.use !== "sig" ||
        typeof key.kid !== "string" ||
        key.kid.length === 0 ||
        !isApplicationSigningAlgorithm(key.alg)
    ) {
        return false;
    }
    const profile = profiles[key.alg];
    return (
        Object.keys(key).length === profile.fields.length &&
        profile.fields.every((field) => Object.hasOwn(key, field)) &&
        profile.validateJwk(key)
    );
};

export const verifyApplicationSignature = (
    header: Record<string, unknown>,
    publicKey: string | ApplicationSigningJwk,
    input: Buffer,
    signature: Buffer,
): boolean => {
    if (!isApplicationSigningAlgorithm(header.alg)) {
        return false;
    }
    try {
        let key: KeyObject;
        if (typeof publicKey === "string") {
            const publicPem =
                /^\s*-----BEGIN (PUBLIC KEY|RSA PUBLIC KEY|CERTIFICATE)-----[A-Za-z0-9+/=\s]+-----END \1-----\s*$/;
            if (!publicPem.test(publicKey)) {
                return false;
            }
            key = createPublicKey(publicKey);
        } else {
            if (!isApplicationSigningJwk(publicKey) || publicKey.alg !== header.alg || publicKey.kid !== header.kid) {
                return false;
            }
            key = createPublicKey({ key: { ...publicKey }, format: "jwk" });
        }
        const profile = profiles[header.alg];
        return key.asymmetricKeyType === profile.keyType && profile.verify(key, input, signature);
    } catch {
        return false;
    }
};
