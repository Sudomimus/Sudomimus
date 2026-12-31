/**
 * @author WMXPY
 * @package Web
 * @namespace Root
 * @description Index
 */

import { randomUUID } from "node:crypto";
import type { ConnectClient } from "@sudomimus/connect";
import { ConnectApiError, RETURN_METHOD, type RedeemResponse } from "@sudomimus/connect";
import type { SessionClient } from "@sudomimus/session";
import { hasTokenPair, SessionApiError, SessionRefreshResponseError } from "@sudomimus/session";
import { TokenError, type AccessToken } from "@sudomimus/token";
export { MemoryWebAuthStore } from "./memory-store.js";

export interface PendingLogin {
    exposureKey: string;
    hiddenKey: string;
}

export interface WebSession {
    state: "authenticated";
    subject: string;
    accessToken: string;
    refreshToken: string;
    accessExpiresAt: number;
}

interface PendingVerification {
    state: "pending-verification";
    subject: string;
    pendingAccessToken: string;
    refreshToken: string;
}

export type StoredWebSession =
    | WebSession
    | PendingVerification
    | { state: "reauthentication-required"; refreshToken: string };

/** Implement with a shared, durable store in multi-instance deployments. */
export interface WebAuthStore {
    putPending(key: string, value: PendingLogin, ttlSeconds: number): Promise<void>;
    takePending(key: string, exposureKey: string): Promise<PendingLogin | undefined>;
    putSession(key: string, value: StoredWebSession, ttlSeconds: number): Promise<void>;
    /** Execute and persist the callback atomically per session key. */
    withSession<T>(
        key: string,
        update: (session: StoredWebSession | undefined) => Promise<{ value: StoredWebSession | undefined; result: T }>,
    ): Promise<T>;
}

export interface WebAuthOptions {
    applicationAnchor: string;
    callbackUrl: string;
    afterLoginUrl: string;
    afterLogoutUrl: string;
    connect: ConnectClient;
    session: SessionClient;
    store: WebAuthStore;
    viaUrl?: string;
    reauthenticationUrl?: string;
    pendingTtlSeconds?: number;
    sessionTtlSeconds?: number;
}

const PENDING_COOKIE = "sudomimus_pending";
const SESSION_COOKIE = "sudomimus_session";

function readCookie(request: Request, name: string): string | undefined {
    const entry = request.headers
        .get("cookie")
        ?.split(";")
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${name}=`));
    if (!entry) {
        return undefined;
    }
    try {
        return decodeURIComponent(entry.slice(name.length + 1));
    } catch {
        return undefined;
    }
}

function cookie(name: string, value: string, secure: boolean, maxAge: number): string {
    return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

function redirect(url: string, setCookie?: string): Response {
    const headers = new Headers({ Location: url, "Cache-Control": "no-store" });
    if (setCookie) {
        headers.append("Set-Cookie", setCookie);
    }
    return new Response(null, { status: 303, headers });
}

function requiresBasicTerms(error: ConnectApiError | SessionApiError): boolean {
    return error.status === 403 && error.reason === "LegalAgreementRequired";
}

function requiresNewInquiry(error: ConnectApiError): boolean {
    return (
        requiresBasicTerms(error) ||
        (error.status === 403 && error.reason === "ClaimConsentRequired") ||
        (error.status === 409 && error.reason === "AuthorizationArtifactStale")
    );
}

export class ConnectWeb {
    private readonly options: WebAuthOptions;
    private readonly origin: string;
    private readonly secure: boolean;
    private readonly pendingTtlSeconds: number;
    private readonly sessionTtlSeconds: number;

    public constructor(options: WebAuthOptions) {
        this.options = { ...options };
        const callback = new URL(this.options.callbackUrl);
        this.origin = callback.origin;
        this.secure = callback.protocol === "https:";
        const local = callback.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(callback.hostname);
        if (!this.secure && !local) {
            throw new TypeError("callbackUrl requires HTTPS except for loopback HTTP.");
        }
        if (callback.searchParams.has("exposure-key") || callback.searchParams.has("confirmation-key")) {
            throw new Error("callbackUrl must not contain Inquiry keys");
        }
        this.pendingTtlSeconds = options.pendingTtlSeconds ?? 600;
        this.sessionTtlSeconds = options.sessionTtlSeconds ?? 2592000;
        for (const seconds of [this.pendingTtlSeconds, this.sessionTtlSeconds]) {
            if (!Number.isSafeInteger(seconds) || seconds <= 0) {
                throw new RangeError("Cookie lifetimes must be positive whole seconds.");
            }
        }
    }

    public async start(request: Request): Promise<Response> {
        if (request.method !== "POST") {
            return new Response(null, { status: 405 });
        }
        if (!this.sameOrigin(request)) {
            return new Response("Invalid request origin", { status: 403 });
        }
        const state = randomUUID();
        const inquiry = await this.options.connect.establish({
            applicationAnchor: this.options.applicationAnchor,
            returnMethods: [{ type: RETURN_METHOD.CALLBACK, payload: { callbackUrl: this.options.callbackUrl } }],
        });
        await this.options.store.putPending(
            state,
            { exposureKey: inquiry.exposureKey, hiddenKey: inquiry.hiddenKey },
            this.pendingTtlSeconds,
        );
        const via = new URL(this.options.viaUrl ?? "https://via.sudomimus.com/");
        via.searchParams.set("exposure-key", inquiry.exposureKey);
        return redirect(via.toString(), cookie(PENDING_COOKIE, state, this.secure, this.pendingTtlSeconds));
    }

    public async callback(request: Request): Promise<Response> {
        if (request.method !== "GET") {
            return new Response(null, { status: 405 });
        }
        const query = new URL(request.url).searchParams;
        const state = readCookie(request, PENDING_COOKIE);
        const exposureKey = query.get("exposure-key");
        const confirmationKey = query.get("confirmation-key");
        if (!state || !exposureKey || !confirmationKey) {
            return new Response("Invalid login callback", { status: 400 });
        }
        const pending = await this.options.store.takePending(state, exposureKey);
        if (!pending) {
            return new Response("Login expired or already used", { status: 400 });
        }
        let issued: RedeemResponse;
        try {
            issued = await this.options.connect.redeem({ exposureKey, hiddenKey: pending.hiddenKey, confirmationKey });
        } catch (error) {
            if (error instanceof ConnectApiError && requiresNewInquiry(error)) {
                return redirect(
                    this.options.reauthenticationUrl ?? this.options.afterLogoutUrl,
                    cookie(PENDING_COOKIE, "", this.secure, 0),
                );
            }
            throw error;
        }
        if (!hasTokenPair(issued)) {
            throw new TypeError("Invalid Connect redemption response.");
        }
        const verified = await this.options.session.verifyAccessToken(issued.accessToken);
        const sessionId = randomUUID();
        await this.options.store.putSession(
            sessionId,
            {
                state: "authenticated",
                subject: verified.body.sub,
                accessToken: issued.accessToken,
                refreshToken: issued.refreshToken,
                accessExpiresAt: verified.body.exp * 1000,
            },
            this.sessionTtlSeconds,
        );
        const response = redirect(
            this.options.afterLoginUrl,
            cookie(SESSION_COOKIE, sessionId, this.secure, this.sessionTtlSeconds),
        );
        response.headers.append("Set-Cookie", cookie(PENDING_COOKIE, "", this.secure, 0));
        return response;
    }

    public async current(request: Request): Promise<WebSession | undefined> {
        const id = readCookie(request, SESSION_COOKIE);
        if (!id) {
            return undefined;
        }
        const outcome = await this.options.store.withSession<WebSession | undefined | { error: unknown }>(
            id,
            async (current) => {
                if (!current || current.state === "reauthentication-required") {
                    return { value: current, result: undefined };
                }
                let pending: PendingVerification;
                if (current.state === "pending-verification") {
                    pending = current;
                } else {
                    if (current.accessExpiresAt > Date.now() + 30000) {
                        return { value: current, result: current };
                    }
                    try {
                        const rotated = await this.options.session.refresh({ refreshToken: current.refreshToken });
                        pending = {
                            state: "pending-verification",
                            subject: current.subject,
                            pendingAccessToken: rotated.accessToken,
                            refreshToken: rotated.refreshToken,
                        };
                    } catch (error) {
                        if (error instanceof SessionApiError && error.status === 401) {
                            return { value: undefined, result: undefined };
                        }
                        if (
                            error instanceof SessionRefreshResponseError ||
                            (error instanceof SessionApiError && requiresBasicTerms(error))
                        ) {
                            return {
                                value: { state: "reauthentication-required", refreshToken: current.refreshToken },
                                result: undefined,
                            };
                        }
                        throw error;
                    }
                }
                let verified: AccessToken;
                try {
                    verified = await this.options.session.verifyAccessToken(pending.pendingAccessToken);
                } catch (error) {
                    // Commit before propagating the error. The previous refresh token was consumed.
                    const rejected = error instanceof TokenError && error.code !== "INVALID_JWKS";
                    return { value: rejected ? undefined : pending, result: { error } };
                }
                if (verified.body.sub !== pending.subject) {
                    return { value: undefined, result: { error: new Error("Session subject changed") } };
                }
                const value: WebSession = {
                    state: "authenticated",
                    subject: pending.subject,
                    accessToken: pending.pendingAccessToken,
                    refreshToken: pending.refreshToken,
                    accessExpiresAt: verified.body.exp * 1000,
                };
                return { value, result: value };
            },
        );
        if (outcome && "error" in outcome) {
            throw outcome.error;
        }
        return outcome;
    }

    public async logout(request: Request): Promise<Response> {
        if (request.method !== "POST") {
            return new Response(null, { status: 405 });
        }
        if (!this.sameOrigin(request)) {
            return new Response("Invalid request origin", { status: 403 });
        }
        const id = readCookie(request, SESSION_COOKIE);
        if (id) {
            await this.options.store.withSession(id, async (current) => {
                if (current) {
                    await this.options.session.logout({ refreshToken: current.refreshToken });
                }
                return { value: undefined, result: undefined };
            });
        }
        const response = redirect(this.options.afterLogoutUrl, cookie(SESSION_COOKIE, "", this.secure, 0));
        response.headers.append("Set-Cookie", cookie(PENDING_COOKIE, "", this.secure, 0));
        return response;
    }

    private sameOrigin(request: Request): boolean {
        return request.headers.get("origin") === this.origin;
    }
}
