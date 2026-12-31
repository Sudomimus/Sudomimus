/**
 * @author WMXPY
 * @package Native
 * @namespace Root
 * @description Client
 */

import { checkRecovery } from "./recovery.js";
import type {
    DirectIssueDeniedError,
    ClaimRequirementStateView,
    ClaimsStateView,
    CreateErrandRequest,
    CreateErrandResponse,
    DirectIssueAccessKeyRequest,
    DirectIssueAccessKeyResponse,
    DirectIssuePublicKeyRequest,
    DirectIssuePublicKeyResponse,
    DirectIssueSteamTicketRequest,
    DirectIssueSteamTicketResponse,
    ErrandStatusResponse,
    NativeClientOptions,
    NativeErrorBody,
    PublicKeyCredential,
} from "./declare.js";
import { PRODUCTION_BASE_URL } from "./constants.js";
import { NativeApiError } from "./error.js";
import { signPublicKeyRequest } from "./public-key-assertion.js";

const claimKeys: readonly (keyof ClaimsStateView)[] = ["email", "firstName", "lastName", "avatar", "avatarAnimation"];
const requirements = new Set<ClaimRequirementStateView["requirement"]>([
    "SYNTHETIC_ONLY",
    "OFF",
    "OPTIONAL",
    "REQUIRED",
    "SYNTHETIC_FALLBACK",
]);
const states = new Set<ClaimRequirementStateView["state"]>(["UNKNOWN", "GRANTED", "DENIED"]);

function hasCompleteClaims(claims: Partial<ClaimsStateView> | null | undefined): boolean {
    return claimKeys.every((key) => {
        const claim = claims?.[key];
        return Boolean(claim && requirements.has(claim.requirement) && states.has(claim.state));
    });
}

function validateIssuance<T extends DirectIssueAccessKeyResponse | DirectIssueSteamTicketResponse>(
    issued: T | null,
): T {
    if (
        typeof issued?.applicationAnchor !== "string" ||
        !issued.applicationAnchor.trim() ||
        typeof issued.accessToken !== "string" ||
        !issued.accessToken.trim() ||
        typeof issued.refreshToken !== "string" ||
        !issued.refreshToken.trim() ||
        !hasCompleteClaims(issued.claims)
    ) {
        throw new TypeError("Invalid native direct-issue response.");
    }
    return issued;
}

export class NativeClient {
    private readonly _baseUrl: string;
    private readonly _fetch: typeof globalThis.fetch;

    public constructor(options: NativeClientOptions = {}) {
        this._baseUrl = (options.baseUrl ?? PRODUCTION_BASE_URL).replace(/\/+$/, "");
        this._fetch = (options.fetch ?? globalThis.fetch).bind(globalThis);
    }

    public get baseUrl(): string {
        return this._baseUrl;
    }

    public get fetch(): typeof globalThis.fetch {
        return this._fetch;
    }

    /**
     * Exchange a Steam Web API auth ticket for application access + refresh
     * tokens in a single round trip. The caller is responsible for
     * acquiring the ticket via Steamworks' `GetAuthTicketForWebApi`,
     * waiting for the `GetTicketForWebApiResponse_t` callback, and
     * hex-encoding the ticket bytes.
     */
    public async directIssueSteamTicket(
        request: DirectIssueSteamTicketRequest,
    ): Promise<DirectIssueSteamTicketResponse> {
        return validateIssuance(
            await this._post<DirectIssueSteamTicketRequest, DirectIssueSteamTicketResponse>(
                "/direct-issue/steam-ticket",
                request,
            ),
        );
    }

    /**
     * Exchange a long-lived access key for an access and refresh token pair.
     * The credential determines whether the access token represents an Account
     * or a Workload (Agent or Automation).
     */
    public async directIssueAccessKey(request: DirectIssueAccessKeyRequest): Promise<DirectIssueAccessKeyResponse> {
        if (
            typeof request.accessKeyIdentifier !== "string" ||
            !/^acs_k_[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/u.test(
                request.accessKeyIdentifier,
            )
        ) {
            throw new TypeError("Invalid accessKeyIdentifier.");
        }
        if (typeof request.accessKeySecret !== "string" || !/^acs_t_[0-9a-f]{64}$/u.test(request.accessKeySecret)) {
            throw new TypeError("Invalid accessKeySecret.");
        }
        return validateIssuance(
            await this._post<DirectIssueAccessKeyRequest, DirectIssueAccessKeyResponse>(
                "/direct-issue/access-key",
                request,
            ),
        );
    }

    /**
     * Exchange a signed registered Ed25519 public-key assertion for Account
     * or Workload application tokens. A fresh assertion is created for every
     * call, so retries automatically receive a new `jti`.
     */
    public async directIssuePublicKey(
        request: DirectIssuePublicKeyRequest,
        credential: PublicKeyCredential,
    ): Promise<DirectIssuePublicKeyResponse> {
        const signed = await signPublicKeyRequest(request, credential);
        const response: Response = await this._fetch(`${this._baseUrl}/direct-issue/public-key`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Accept: "application/json",
                Authorization: signed.authorization,
            },
            body: signed.body,
        });
        return validateIssuance(await this._handle<DirectIssuePublicKeyResponse>(response));
    }

    /**
     * Proactively mint an errand for a user you already authenticated.
     */
    public async createErrand(request: CreateErrandRequest): Promise<CreateErrandResponse> {
        return this._post<CreateErrandRequest, CreateErrandResponse>("/errand", request);
    }

    /**
     * Poll the status of an errand handed back on a claim-gate 403 (the
     * `errand` field of the error body). A pure, side-effect-free read — safe
     * to call every couple of seconds while the user completes the browser
     * side-trip. Unknown, malformed, and expired keys all report `EXPIRED`
     * (the endpoint is not a key-validity oracle). On `COMPLETED`, retry the
     * original direct-issue request once.
     */
    public async errandStatus(errandKey: string): Promise<ErrandStatusResponse> {
        const path: string = `/errand/${encodeURIComponent(errandKey)}/status`;
        const response: Response = await this._fetch(`${this._baseUrl}${path}`, {
            method: "GET",
            headers: { Accept: "application/json" },
        });
        return this._handle<ErrandStatusResponse>(response);
    }

    private async _post<TReq, TRes>(path: string, body: TReq): Promise<TRes> {
        const response: Response = await this._fetch(`${this._baseUrl}${path}`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify(body),
        });
        return this._handle<TRes>(response, path === "/direct-issue/steam-ticket");
    }

    private async _handle<TRes>(response: Response, steam = false): Promise<TRes> {
        if (response.ok) {
            return (await response.json()) as TRes;
        }

        const errorBody: NativeErrorBody | undefined = await this._tryReadErrorBody(response, steam);
        throw new NativeApiError(response.status, errorBody?.reason, errorBody);
    }

    private async _tryReadErrorBody(response: Response, steam: boolean): Promise<NativeErrorBody | undefined> {
        try {
            const body: unknown = await response.json();
            if (body === null || typeof body !== "object" || Array.isArray(body)) {
                return undefined;
            }
            if ("reason" in body && typeof body.reason !== "string") {
                return undefined;
            }
            const denial = body as DirectIssueDeniedError;
            if (denial.claims !== undefined && !hasCompleteClaims(denial.claims)) {
                delete denial.claims;
            }
            if (response.status === 403 && typeof denial.reason === "string") {
                checkRecovery(denial, steam);
            } else {
                delete denial.agreement;
                delete denial.termsUrl;
                delete denial.errand;
            }
            return body;
        } catch {
            return undefined;
        }
    }
}
