/**
 * @author WMXPY
 * @package Token
 * @namespace Root
 * @description Declare
 */

import type { ApplicationSigningAlgorithm, ApplicationSigningJwk } from "./signing.js";
import type { ApplicationToken } from "./token.js";

export type AccessTokenHeader = {
    readonly alg: ApplicationSigningAlgorithm;
    readonly kid: string;
    readonly typ: "vnd.sudomimus.application-access+jwt";
};

export type AccessTokenBody = {
    readonly iss: string;
    readonly aud: string;
    /** Pairwise, application-visible user key. */
    readonly sub: string;
    /** Stable identifier of the logical application session. */
    readonly sid: string;
    /** Unique identifier of this access-token instance. */
    readonly jti: string;
    readonly iat: number;
    readonly exp: number;
};

export type WorkloadAccessTokenHeader = {
    readonly alg: ApplicationSigningAlgorithm;
    readonly kid: string;
    readonly typ: "vnd.sudomimus.workload-access+jwt";
};

export type WorkloadAccessTokenBody = AccessTokenBody & {
    /** Pairwise, application-visible Agent/Automation subject. */
    readonly act: { readonly sub: string };
};

export type RefreshTokenHeader = {
    readonly alg: ApplicationSigningAlgorithm;
    readonly kid: string;
    readonly typ: "vnd.sudomimus.application-refresh+jwt";
};

export type RefreshTokenBody = {
    readonly iss: string;
    readonly aud: string;
    readonly sid: string;
    readonly jti: string;
    readonly iat: number;
    readonly exp: number;
    readonly rotationVersion: number;
};

export type AccessToken = ApplicationToken<AccessTokenHeader, AccessTokenBody>;
export type WorkloadAccessToken = ApplicationToken<WorkloadAccessTokenHeader, WorkloadAccessTokenBody>;
export type RefreshToken = ApplicationToken<RefreshTokenHeader, RefreshTokenBody>;

export type PublicKeyResolver<Key extends string | ApplicationSigningJwk = string> = (
    applicationAnchor: string,
    keyId: string,
) => Promise<Key>;

export interface TokenVerifierOptions {
    resolver: PublicKeyResolver<string | ApplicationSigningJwk>;
}
