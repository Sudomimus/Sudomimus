/**
 * @author WMXPY
 * @package Token
 * @namespace Root
 * @description Verifier
 */

import { ACCESS_TOKEN_TYPE, REFRESH_TOKEN_TYPE, WORKLOAD_ACCESS_TOKEN_TYPE } from "./constants.js";
import type {
    AccessToken,
    RefreshToken,
    TokenVerifierOptions,
    WorkloadAccessToken,
} from "./declare.js";
import { TokenError } from "./error.js";
import {
    parseAccessToken,
    parseRefreshToken,
    parseWorkloadAccessToken,
} from "./parse.js";
import { ApplicationToken } from "./token.js";

export class TokenVerifier {

    private readonly _resolver: TokenVerifierOptions["resolver"];

    public constructor(options: TokenVerifierOptions) {

        this._resolver = options.resolver;
    }

    public async verifyAccessToken(jwt: string): Promise<AccessToken> {

        return this._verify(jwt, ACCESS_TOKEN_TYPE, parseAccessToken) as Promise<AccessToken>;
    }

    public async verifyRefreshToken(jwt: string): Promise<RefreshToken> {

        return this._verify(jwt, REFRESH_TOKEN_TYPE, parseRefreshToken) as Promise<RefreshToken>;
    }

    public async verifyWorkloadAccessToken(jwt: string): Promise<WorkloadAccessToken> {

        return this._verify(
            jwt,
            WORKLOAD_ACCESS_TOKEN_TYPE,
            parseWorkloadAccessToken,
        ) as Promise<WorkloadAccessToken>;
    }

    private async _verify(
        jwt: string,
        expectedTokenType: string,
        parser: (jwt: string) => AccessToken | RefreshToken | WorkloadAccessToken | null,
    ): Promise<AccessToken | RefreshToken | WorkloadAccessToken> {

        const parsed = parser(jwt);
        const token = parsed ?? ApplicationToken.parse(jwt);

        if (token === null) {

            throw new TokenError("INVALID_JWT", "Token is not a parseable JWT.");
        }

        const { header, body } = token;
        if (header.typ !== expectedTokenType) {

            throw new TokenError(
                "WRONG_TOKEN_TYPE",
                `Expected token type "${expectedTokenType}", got "${String(header.typ ?? "")}".`,
            );
        }

        const audience = body.aud;

        if (typeof audience !== "string" || audience.length === 0) {

            throw new TokenError(
                "MISSING_AUDIENCE",
                "Token is missing the `aud` (applicationAnchor) payload claim.",
            );
        }

        const keyId = header.kid;

        if (typeof keyId !== "string" || keyId.length === 0) {

            throw new TokenError(
                "MISSING_KEY_ID",
                "Token is missing the `kid` signing-key identifier.",
            );
        }

        if (parsed === null) {

            throw new TokenError("INVALID_JWT", "Token header or claims do not match the application token contract.");
        }

        if (!parsed.verifyExpiration(new Date())) {

            throw new TokenError("EXPIRED", "Token has expired.");
        }

        const publicKey = await this._resolver(audience, keyId);

        if (!parsed.verifySignature(publicKey)) {

            throw new TokenError(
                "INVALID_SIGNATURE",
                "Token signature does not match the application public key.",
            );
        }

        return parsed;
    }
}
