/**
 * @author WMXPY
 * @package Web
 * @namespace Root
 * @description Index
 */

import { randomUUID } from "node:crypto";
import { ConnectApiError, ConnectClient, RETURN_METHOD, type RedeemResponse } from "@sudomimus/connect";
import { SessionApiError, SessionClient } from "@sudomimus/session";
import { TokenError, type AccessToken } from "@sudomimus/token";
export { MemoryWebAuthStore } from "./memory-store.js";

export interface PendingLogin {
    exposureKey: string;
    hiddenKey: string;
}

export interface WebSession {
    subject: string;
    accessToken: string;
    refreshToken: string;
    accessExpiresAt: number;
    reauthenticationRequired?: true;
    /** Unverified replacement held only in server-side storage. */
    pendingAccessToken?: string;
}

/** Implement with a shared, durable store in multi-instance deployments. */
export interface WebAuthStore {
    putPending(key: string, value: PendingLogin, ttlSeconds: number): Promise<void>;
    takePending(key: string, exposureKey: string): Promise<PendingLogin | undefined>;
    putSession(key: string, value: WebSession, ttlSeconds: number): Promise<void>;
    /** Execute and persist the callback atomically per session key. */
    withSession<T>(key: string, update: (session: WebSession | undefined) => Promise<{ value: WebSession | undefined; result: T }>): Promise<T>;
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
    const entry = request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
    return entry === undefined ? undefined : decodeURIComponent(entry.slice(name.length + 1));
}

function cookie(name: string, value: string, secure: boolean, maxAge: number): string {
    return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

function redirect(url: string, setCookie?: string): Response {
    const headers = new Headers({ Location: url, "Cache-Control": "no-store" });
    if (setCookie) headers.append("Set-Cookie", setCookie);
    return new Response(null, { status: 303, headers });
}

function requiresBasicTerms(error: ConnectApiError | SessionApiError): boolean {
    return error.status === 403 && error.reason === "LegalAgreementRequired";
}

function requiresNewInquiry(error: ConnectApiError): boolean {
    return requiresBasicTerms(error)
        || (error.status === 403 && error.reason === "ClaimConsentRequired")
        || (error.status === 409 && error.reason === "AuthorizationArtifactStale");
}

export class ConnectWeb {
    public constructor(private readonly options: WebAuthOptions) {
        const callback = new URL(options.callbackUrl);
        if (callback.searchParams.has("exposure-key") || callback.searchParams.has("confirmation-key")) {
            throw new Error("callbackUrl must not contain Inquiry keys");
        }
    }

    public async start(request: Request): Promise<Response> {
        if (request.method !== "POST") return new Response(null, { status: 405 });
        if (!this.sameOrigin(request)) return new Response("Invalid request origin", { status: 403 });
        const state = randomUUID();
        const inquiry = await this.options.connect.establish({
            applicationAnchor: this.options.applicationAnchor,
            returnMethods: [{ type: RETURN_METHOD.CALLBACK, payload: { callbackUrl: this.options.callbackUrl } }],
        });
        await this.options.store.putPending(state, {
            exposureKey: inquiry.exposureKey,
            hiddenKey: inquiry.hiddenKey,
        }, this.options.pendingTtlSeconds ?? 600);
        const via = new URL(this.options.viaUrl ?? "https://via.sudomimus.com/");
        via.searchParams.set("exposure-key", inquiry.exposureKey);
        return redirect(via.toString(), cookie(PENDING_COOKIE, state, this.secure, this.options.pendingTtlSeconds ?? 600));
    }

    public async callback(request: Request): Promise<Response> {
        if (request.method !== "GET") return new Response(null, { status: 405 });
        const query = new URL(request.url).searchParams;
        const state = readCookie(request, PENDING_COOKIE);
        const exposureKey = query.get("exposure-key");
        const confirmationKey = query.get("confirmation-key");
        if (!state || !exposureKey || !confirmationKey) return new Response("Invalid login callback", { status: 400 });
        const pending = await this.options.store.takePending(state, exposureKey);
        if (!pending) return new Response("Login expired or already used", { status: 400 });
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
        const verified = await this.options.session.verifyAccessToken(issued.accessToken);
        const sessionId = randomUUID();
        await this.options.store.putSession(sessionId, {
            subject: verified.body.sub,
            accessToken: issued.accessToken,
            refreshToken: issued.refreshToken,
            accessExpiresAt: verified.body.exp * 1000,
        }, this.options.sessionTtlSeconds ?? 2592000);
        const response = redirect(this.options.afterLoginUrl, cookie(SESSION_COOKIE, sessionId, this.secure, this.options.sessionTtlSeconds ?? 2592000));
        response.headers.append("Set-Cookie", cookie(PENDING_COOKIE, "", this.secure, 0));
        return response;
    }

    public async current(request: Request): Promise<WebSession | undefined> {
        const id = readCookie(request, SESSION_COOKIE);
        if (!id) return undefined;
        const outcome = await this.options.store.withSession<WebSession | undefined | { error: unknown }>(id, async (current) => {
            if (!current || current.reauthenticationRequired) return { value: current, result: undefined };
            if (current.pendingAccessToken === undefined && current.accessExpiresAt > Date.now() + 30000) {
                return { value: current, result: current };
            }
            let pending = current.pendingAccessToken;
            let refreshToken = current.refreshToken;
            if (pending === undefined) {
                try {
                    const rotated = await this.options.session.refresh({ refreshToken });
                    pending = rotated.accessToken;
                    refreshToken = rotated.refreshToken;
                } catch (error) {
                    if (error instanceof SessionApiError) {
                        if (error.status === 401) return { value: undefined, result: undefined };
                        if (requiresBasicTerms(error)) {
                            return {
                                value: { ...current, accessToken: "", reauthenticationRequired: true },
                                result: undefined,
                            };
                        }
                    }
                    throw error;
                }
            }
            let verified: AccessToken;
            try {
                verified = await this.options.session.verifyAccessToken(pending);
            } catch (error) {
                // Commit before propagating the error. The previous refresh token was consumed.
                const rejected = error instanceof TokenError && error.code !== "INVALID_JWKS";
                return {
                    value: rejected ? undefined : {
                        subject: current.subject, accessToken: "", accessExpiresAt: 0,
                        refreshToken, pendingAccessToken: pending,
                    },
                    result: { error },
                };
            }
            if (verified.body.sub !== current.subject) {
                return { value: undefined, result: { error: new Error("Session subject changed") } };
            }
            const value = {
                subject: current.subject,
                accessToken: pending,
                refreshToken,
                accessExpiresAt: verified.body.exp * 1000,
            };
            return { value, result: value };
        });
        if (outcome && "error" in outcome) throw outcome.error;
        return outcome;
    }

    public async logout(request: Request): Promise<Response> {
        if (request.method !== "POST") return new Response(null, { status: 405 });
        if (!this.sameOrigin(request)) return new Response("Invalid request origin", { status: 403 });
        const id = readCookie(request, SESSION_COOKIE);
        if (id) {
            await this.options.store.withSession(id, async (current) => {
                if (current) await this.options.session.logout({ refreshToken: current.refreshToken });
                return { value: undefined, result: undefined };
            });
        }
        const response = redirect(this.options.afterLogoutUrl, cookie(SESSION_COOKIE, "", this.secure, 0));
        response.headers.append("Set-Cookie", cookie(PENDING_COOKIE, "", this.secure, 0));
        return response;
    }

    private get secure(): boolean {
        return new URL(this.options.callbackUrl).protocol === "https:";
    }

    private sameOrigin(request: Request): boolean {
        const origin = request.headers.get("origin");
        return origin !== null && origin === new URL(this.options.callbackUrl).origin;
    }
}
