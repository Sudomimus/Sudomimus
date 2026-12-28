/**
 * @author WMXPY
 * @package Session
 * @namespace Root
 * @description Client
 */

import { signSessionClientJwt } from "./client-auth.js";
import {
    TokenError,
    TokenVerifier,
    applicationJwkToPem,
    indexApplicationJwks,
    type AccessToken,
    type ApplicationSigningJwk,
    type RefreshToken,
    type WorkloadAccessToken,
} from "@sudomimus/token";
import {
    CLIENT_JWT_AUTH_SCHEME,
    DEFAULT_JWKS_CACHE_SECONDS,
    PRODUCTION_BASE_URL,
} from "./constants.js";
import type {
    ApplicationJwksOptions,
    ApplicationJwksResponse,
    ClaimRequirementStateView,
    ClaimStateResponse,
    ClaimsStateView,
    HealthResponse,
    IntrospectRequest,
    IntrospectResponse,
    LogoutRequest,
    LogoutResponse,
    RefreshRequest,
    RefreshResponse,
    RevokeAllRequest,
    RevokeAllResponse,
    SessionClientAuthConfig,
    SessionClientOptions,
    SessionApiErrorBody,
    UserInfoResponse,
} from "./declare.js";
import { SessionApiError, SessionConfigError, SessionRefreshResponseError } from "./error.js";

const claimKeys: readonly (keyof ClaimsStateView)[] = ["email", "firstName", "lastName", "avatar", "avatarAnimation"];
const requirements = new Set<ClaimRequirementStateView["requirement"]>([
    "SYNTHETIC_ONLY", "OFF", "OPTIONAL", "REQUIRED", "SYNTHETIC_FALLBACK",
]);
const states = new Set<ClaimRequirementStateView["state"]>(["UNKNOWN", "GRANTED", "DENIED"]);

function hasCompleteClaims(claims: ClaimsStateView): boolean {

    return claimKeys.every((key) => {
        const claim = claims?.[key];
        return requirements.has(claim?.requirement) && states.has(claim?.state);
    });
}

interface CachedJwks {
    readonly expiresAt: number;
    readonly value: ApplicationJwksResponse;
    readonly keysById: ReadonlyMap<string, ApplicationSigningJwk>;
}

export class SessionClient {

    private readonly _baseUrl: string;
    private readonly _fetch: typeof globalThis.fetch;
    private readonly _clientAuth: SessionClientAuthConfig | undefined;
    private readonly _jwksCache: Map<string, CachedJwks>;
    private readonly _tokenVerifier: TokenVerifier;

    public constructor(options: SessionClientOptions = {}) {

        this._baseUrl = (options.baseUrl ?? PRODUCTION_BASE_URL).replace(/\/+$/, "");
        this._fetch = (options.fetch ?? globalThis.fetch).bind(globalThis);
        this._clientAuth = options.clientAuth;
        this._jwksCache = new Map();
        this._tokenVerifier = new TokenVerifier({
            resolver: (anchor, keyId) => this.resolveApplicationSigningJwk(anchor, keyId),
        });
    }

    public get baseUrl(): string {

        return this._baseUrl;
    }

    public get fetch(): typeof globalThis.fetch {

        return this._fetch;
    }

    public async health(): Promise<HealthResponse> {

        return this._get<HealthResponse>("/health");
    }

    public async applicationJwks(
        applicationAnchor: string,
        options: ApplicationJwksOptions = {},
    ): Promise<ApplicationJwksResponse> {

        const jwks = await this._loadJwks(applicationAnchor, options);
        return structuredClone(jwks.value);
    }

    private async _loadJwks(
        applicationAnchor: string,
        options: ApplicationJwksOptions = {},
    ): Promise<CachedJwks> {

        const cached = this._jwksCache.get(applicationAnchor);

        if (!options.force && cached !== undefined && cached.expiresAt > Date.now()) {

            return cached;
        }

        const encodedAnchor = encodeURIComponent(applicationAnchor);
        const response = await this._fetch(
            `${this._baseUrl}/applications/${encodedAnchor}/jwks.json`,
            { method: "GET", headers: { "Accept": "application/json" } },
        );
        const value = await this._handle<ApplicationJwksResponse>(response);
        const maxAge = this._cacheMaxAgeSeconds(response.headers?.get("Cache-Control"));
        const jwks = {
            expiresAt: Date.now() + maxAge * 1000,
            value,
            keysById: indexApplicationJwks(value),
        };
        this._jwksCache.set(applicationAnchor, jwks);
        return jwks;
    }

    public clearJwksCache(applicationAnchor?: string): void {

        if (applicationAnchor === undefined) {

            this._jwksCache.clear();
            return;
        }
        this._jwksCache.delete(applicationAnchor);
    }

    public async resolveApplicationPublicKey(
        applicationAnchor: string,
        keyId: string,
    ): Promise<string> {

        return applicationJwkToPem(await this.resolveApplicationSigningJwk(applicationAnchor, keyId));
    }

    public async resolveApplicationSigningJwk(
        applicationAnchor: string,
        keyId: string,
    ): Promise<ApplicationSigningJwk> {

        let jwks = await this._loadJwks(applicationAnchor);
        let key = jwks.keysById.get(keyId);

        if (key === undefined) {

            jwks = await this._loadJwks(applicationAnchor, { force: true });
            key = jwks.keysById.get(keyId);
        }

        if (key === undefined) {

            throw new TokenError("UNKNOWN_KEY_ID", `No application signing key matches kid "${keyId}".`);
        }
        return { ...key };
    }

    public verifyAccessToken(jwt: string): Promise<AccessToken> {

        return this._tokenVerifier.verifyAccessToken(jwt);
    }

    public verifyRefreshToken(jwt: string): Promise<RefreshToken> {

        return this._tokenVerifier.verifyRefreshToken(jwt);
    }

    public verifyWorkloadAccessToken(jwt: string): Promise<WorkloadAccessToken> {

        return this._tokenVerifier.verifyWorkloadAccessToken(jwt);
    }

    public async refresh(request: RefreshRequest): Promise<RefreshResponse> {

        const pair = await this._post<RefreshRequest, RefreshResponse>("/refresh", request);
        if (typeof pair?.accessToken !== "string" || !pair.accessToken.trim()
            || typeof pair.refreshToken !== "string" || !pair.refreshToken.trim()
            || !hasCompleteClaims(pair.claims)) {

            throw new SessionRefreshResponseError();
        }
        return pair;
    }

    public async introspect(request: IntrospectRequest): Promise<IntrospectResponse> {

        return this._post<IntrospectRequest, IntrospectResponse>("/introspect", request);
    }

    public async userinfo(accessToken: string): Promise<UserInfoResponse> {

        return this._getWithBearer<UserInfoResponse>("/userinfo", accessToken);
    }

    public async claimState(accessToken: string): Promise<ClaimStateResponse> {

        return this._getWithBearer<ClaimStateResponse>("/claim-state", accessToken);
    }

    public async logout(request: LogoutRequest): Promise<LogoutResponse> {

        return this._post<LogoutRequest, LogoutResponse>("/logout", request);
    }

    public async revokeAll(request: RevokeAllRequest): Promise<RevokeAllResponse> {

        return this._postWithClientAuth<RevokeAllResponse>("revokeAll", "/revoke-all", request);
    }

    private async _get<TRes>(path: string): Promise<TRes> {

        const response: Response = await this._fetch(`${this._baseUrl}${path}`, {
            method: "GET",
            headers: {
                "Accept": "application/json",
            },
        });
        return this._handle<TRes>(response);
    }

    private async _post<TReq, TRes>(
        path: string,
        body: TReq,
    ): Promise<TRes> {

        const response: Response = await this._fetch(`${this._baseUrl}${path}`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
            body: JSON.stringify(body),
        });
        try {
            return await this._handle<TRes>(response);
        } catch (error) {
            if (response.ok && path === "/refresh") {
                throw new SessionRefreshResponseError();
            }
            throw error;
        }
    }

    private async _getWithBearer<TRes>(
        path: string,
        accessToken: string,
    ): Promise<TRes> {

        const response: Response = await this._fetch(`${this._baseUrl}${path}`, {
            method: "GET",
            headers: {
                "Accept": "application/json",
                "Authorization": `Bearer ${accessToken}`,
            },
        });
        return this._handle<TRes>(response);
    }

    private async _postWithClientAuth<TRes>(
        methodName: string,
        path: string,
        request: unknown,
    ): Promise<TRes> {

        if (this._clientAuth === undefined) {

            throw new SessionConfigError(
                `SessionClient.${methodName}() requires a clientAuth config. Pass clientAuth in the SessionClientOptions.`,
            );
        }

        const rawBody: string = JSON.stringify(request);

        const jwt: string = "signer" in this._clientAuth
            ? await this._clientAuth.signer(rawBody)
            : signSessionClientJwt(this._clientAuth, rawBody);

        const response: Response = await this._fetch(`${this._baseUrl}${path}`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Accept": "application/json",
                "Authorization": `${CLIENT_JWT_AUTH_SCHEME} ${jwt}`,
            },
            body: rawBody,
        });
        return this._handle<TRes>(response);
    }

    private async _handle<TRes>(response: Response): Promise<TRes> {

        if (response.ok) {

            return await response.json() as TRes;
        }

        const errorBody: SessionApiErrorBody | undefined = await this._tryReadErrorBody(response);
        throw new SessionApiError(
            response.status,
            errorBody !== undefined && "reason" in errorBody ? errorBody.reason : undefined,
            errorBody,
        );
    }

    private async _tryReadErrorBody(response: Response): Promise<SessionApiErrorBody | undefined> {

        try {

            const body: unknown = await response.json();
            if (body === null || typeof body !== "object" || Array.isArray(body)) {

                return undefined;
            }
            return body as SessionApiErrorBody;
        } catch {

            return undefined;
        }
    }

    private _cacheMaxAgeSeconds(cacheControl: string | null | undefined): number {

        const match = cacheControl?.match(/(?:^|,)\s*max-age=(\d+)\s*(?:,|$)/i);
        return match?.[1] === undefined
            ? DEFAULT_JWKS_CACHE_SECONDS
            : Number.parseInt(match[1], 10);
    }
}
