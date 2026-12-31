/**
 * @author WMXPY
 * @package Connect
 * @namespace Root
 * @description Client
 */

import { validateEstablish } from "./constraints.js";
import { hasCompleteClaims, hasTokenPair, SessionClient, validateHealth } from "@sudomimus/session";
import type { AccessToken, RefreshToken, WorkloadAccessToken } from "@sudomimus/token";
import { signEstablishClientJwt } from "./client-auth.js";
import { CLIENT_JWT_AUTH_SCHEME, PRODUCTION_BASE_URL } from "./constants.js";
import type {
    ConnectClientAuthConfig,
    ConnectClientOptions,
    ConnectErrorBody,
    EstablishRequest,
    EstablishResponse,
    HealthResponse,
    InfoRequest,
    InfoResponse,
    RedeemRequest,
    RedeemResponse,
    StatusPollRequest,
    StatusPollResponse,
} from "./declare.js";
import { ConnectApiError, ConnectConfigError } from "./error.js";

export class ConnectClient {
    private readonly _baseUrl: string;
    private readonly _fetch: typeof globalThis.fetch;
    private readonly _sessionClient: SessionClient;
    private readonly _clientAuth: ConnectClientAuthConfig | undefined;

    public constructor(options: ConnectClientOptions = {}) {
        this._baseUrl = (options.baseUrl ?? PRODUCTION_BASE_URL).replace(/\/+$/, "");
        // Bind to `globalThis` on store. Some runtimes (e.g. Cloudflare
        // Workers) throw "Illegal invocation" when `fetch` is called with a
        // `this` other than `globalThis`, and we invoke it as `this._fetch(...)`
        // below — which would otherwise drop the binding. Binding here keeps
        // callers from having to pass a pre-bound `fetch`.
        this._fetch = (options.fetch ?? globalThis.fetch).bind(globalThis);
        this._sessionClient = new SessionClient({ baseUrl: options.sessionBaseUrl, fetch: options.fetch });
        const auth = options.clientAuth;
        if (auth && "privateKeyPem" in auth === (auth.signer !== undefined)) {
            throw new ConnectConfigError("Supply exactly one client authentication provider.");
        }
        this._clientAuth = auth && { ...auth };
    }

    public get baseUrl(): string {
        return this._baseUrl;
    }

    public get fetch(): typeof globalThis.fetch {
        return this._fetch;
    }

    public async health(): Promise<HealthResponse> {
        return validateHealth(await this._get<HealthResponse>("/health"));
    }

    public async establish(request: EstablishRequest): Promise<EstablishResponse> {
        const auth = this._clientAuth;
        if (!auth) {
            throw new ConnectConfigError("ConnectClient.establish() requires a clientAuth config.");
        }

        const { applicationAnchor, authenticationConstraints, realizeConstraints, returnMethods } = request;
        if (applicationAnchor !== auth.applicationAnchor) {
            throw new ConnectConfigError("Establish applicationAnchor must match clientAuth.applicationAnchor.");
        }
        validateEstablish(request);
        const rawBody = JSON.stringify({
            applicationAnchor,
            authenticationConstraints,
            realizeConstraints,
            returnMethods,
        } satisfies EstablishRequest);
        const jwt = auth.signer !== undefined ? await auth.signer(rawBody) : signEstablishClientJwt(auth, rawBody);
        const response = await this._fetch(`${this._baseUrl}/establish`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Accept: "application/json",
                Authorization: `${CLIENT_JWT_AUTH_SCHEME} ${jwt}`,
            },
            body: rawBody,
        });
        return this._handle<EstablishResponse>(response);
    }

    public async statusPoll(request: StatusPollRequest): Promise<StatusPollResponse> {
        const result = await this._post<StatusPollRequest, StatusPollResponse | null>("/status-poll", request);
        if (
            result?.status === "PENDING" ||
            (result?.status === "REALIZED" &&
                typeof result.confirmationKey === "string" &&
                result.confirmationKey.trim())
        ) {
            return result;
        }
        throw new TypeError("Invalid Connect status poll response.");
    }

    public async redeem(request: RedeemRequest): Promise<RedeemResponse> {
        const issued = await this._post<RedeemRequest, RedeemResponse | null>("/redeem", request);
        if (!hasTokenPair(issued) || !hasCompleteClaims(issued.claims)) {
            throw new TypeError("Invalid Connect redemption response.");
        }
        return issued;
    }

    public async info(request: InfoRequest): Promise<InfoResponse> {
        return this._post<InfoRequest, InfoResponse>("/info", request);
    }

    public async verifyAccessToken(jwt: string): Promise<AccessToken> {
        return this._sessionClient.verifyAccessToken(jwt);
    }

    public async verifyRefreshToken(jwt: string): Promise<RefreshToken> {
        return this._sessionClient.verifyRefreshToken(jwt);
    }

    public async verifyWorkloadAccessToken(jwt: string): Promise<WorkloadAccessToken> {
        return this._sessionClient.verifyWorkloadAccessToken(jwt);
    }

    private async _get<TRes>(path: string): Promise<TRes> {
        const response: Response = await this._fetch(`${this._baseUrl}${path}`, {
            method: "GET",
            headers: { Accept: "application/json" },
        });
        return this._handle<TRes>(response);
    }

    private async _post<TReq, TRes>(path: string, body: TReq): Promise<TRes> {
        const response: Response = await this._fetch(`${this._baseUrl}${path}`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify(body),
        });
        return this._handle<TRes>(response);
    }

    private async _handle<TRes>(response: Response): Promise<TRes> {
        if (response.ok) {
            return (await response.json()) as TRes;
        }

        const errorBody: ConnectErrorBody | undefined = await this._tryReadErrorBody(response);
        throw new ConnectApiError(response.status, errorBody?.reason, errorBody);
    }

    private async _tryReadErrorBody(response: Response): Promise<ConnectErrorBody | undefined> {
        const text: string = await response.text();

        if (text.length === 0) {
            return undefined;
        }

        try {
            const body: unknown = JSON.parse(text);
            if (!body || typeof body !== "object" || Array.isArray(body)) {
                return undefined;
            }
            if ("reason" in body && typeof body.reason !== "string") {
                return undefined;
            }
            return body;
        } catch {
            return undefined;
        }
    }
}
