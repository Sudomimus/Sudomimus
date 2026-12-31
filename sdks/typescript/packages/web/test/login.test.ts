/**
 * @author WMXPY
 * @package Web
 * @namespace Test
 * @description Login.test
 */

import type { ConnectClient } from "@sudomimus/connect";
import { ConnectApiError } from "@sudomimus/connect";
import { SessionApiError, SessionClient } from "@sudomimus/session";
import { TokenError } from "@sudomimus/token";
import { ConnectWeb, MemoryWebAuthStore } from "../src/index.js";

const origin = "https://example.test";

function request(path: string, method: string, cookie?: string): Request {
    return new Request(`${origin}${path}`, { method, headers: { origin, ...(cookie ? { cookie } : {}) } });
}

function webOptions() {
    return {
        applicationAnchor: "my-app",
        callbackUrl: origin + "/callback",
        afterLoginUrl: "/home",
        afterLogoutUrl: "/",
        connect: {
            establish: jest.fn().mockResolvedValue({ exposureKey: "exp_one", hiddenKey: "hid_secret" }),
        } as unknown as ConnectClient,
        session: {} as SessionClient,
        store: new MemoryWebAuthStore(),
    };
}

test.each(["http://example.test", "ftp://localhost", "http://localhost.example.test", origin + "/?confirmation-key=x"])(
    "rejects an ineligible callback %s before establishing a login",
    (callbackUrl) => {
        const options = webOptions();
        expect(() => new ConnectWeb({ ...options, callbackUrl })).toThrow();
        expect(options.connect.establish).not.toHaveBeenCalled();
    },
);

test.each(["http://localhost:3131", "http://127.0.0.1", "http://[::1]"])("accepts local callback %s", async (local) => {
    const options = webOptions();
    const web = new ConnectWeb({ ...options, callbackUrl: local + "/callback" });
    const response = await web.start(new Request(local + "/login", { method: "POST", headers: { origin: local } }));
    expect(response.status).toBe(303);
    expect(response.headers.get("set-cookie")).not.toContain("Secure");
});

test.each([0, -1, NaN, Infinity, 0.5])("rejects invalid store and cookie lifetimes %#", (seconds) => {
    expect(() => new ConnectWeb({ ...webOptions(), pendingTtlSeconds: seconds })).toThrow(RangeError);
    expect(() => new ConnectWeb({ ...webOptions(), sessionTtlSeconds: seconds })).toThrow(RangeError);
});

test("malformed cookie escapes never reach storage", async () => {
    const options = webOptions();
    const take = jest.spyOn(options.store, "takePending");
    const lookup = jest.spyOn(options.store, "withSession");
    const web = new ConnectWeb(options);
    const malformed = "sudomimus_session=%; sudomimus_pending=%E0%A4";
    await expect(web.current(request("/", "GET", malformed))).resolves.toBeUndefined();
    const callback = request("/callback?exposure-key=x&confirmation-key=y", "GET", malformed);
    expect((await web.callback(callback)).status).toBe(400);
    expect(take).not.toHaveBeenCalled();
    expect(lookup).not.toHaveBeenCalled();
});

test("callback redeems once, refreshes atomically, and logs out", async () => {
    const connect = {
        establish: jest.fn().mockResolvedValue({ exposureKey: "exp_one", hiddenKey: "hid_secret" }),
        redeem: jest.fn().mockResolvedValue({ accessToken: "access-1", refreshToken: "refresh-1" }),
    } as unknown as ConnectClient;
    const session = {
        verifyAccessToken: jest
            .fn()
            .mockResolvedValueOnce({ body: { sub: "subject", exp: Math.floor(Date.now() / 1000) + 1 } })
            .mockResolvedValue({ body: { sub: "subject", exp: Math.floor(Date.now() / 1000) + 3600 } }),
        refresh: jest.fn().mockResolvedValue({ accessToken: "access-2", refreshToken: "refresh-2" }),
        logout: jest.fn().mockResolvedValue({}),
    } as unknown as SessionClient;
    const web = new ConnectWeb({
        applicationAnchor: "my-app",
        callbackUrl: `${origin}/auth/callback`,
        afterLoginUrl: "/home",
        afterLogoutUrl: "/",
        connect,
        session,
        store: new MemoryWebAuthStore(),
    });

    const started = await web.start(request("/login", "POST"));
    expect(started.status).toBe(303);
    expect(started.headers.get("set-cookie")).toContain("Max-Age=600; Secure");
    expect(started.headers.get("location")).toContain("exposure-key=exp_one");
    expect(started.headers.get("set-cookie")).not.toContain("hid_secret");
    const pendingCookie = started.headers.get("set-cookie")!.split(";")[0];

    const callbackRequest = request(
        "/auth/callback?exposure-key=exp_one&confirmation-key=cnf_one",
        "GET",
        pendingCookie,
    );
    const completed = await web.callback(callbackRequest);
    expect(completed.status).toBe(303);
    expect(completed.headers.get("set-cookie")).toContain("Max-Age=2592000; Secure");
    expect(await web.callback(callbackRequest).then((response) => response.status)).toBe(400);
    expect(connect.redeem).toHaveBeenCalledTimes(1);
    const sessionCookie = completed.headers.get("set-cookie")!.match(/sudomimus_session=[^;]+/)![0];

    const currentRequest = request("/account", "GET", sessionCookie);
    const [first, second] = await Promise.all([web.current(currentRequest), web.current(currentRequest)]);
    expect(first?.accessToken).toBe("access-2");
    expect(second?.accessToken).toBe("access-2");
    expect(session.refresh).toHaveBeenCalledTimes(1);
    expect((await web.logout(request("/logout", "POST", sessionCookie))).status).toBe(303);
    expect(session.logout).toHaveBeenCalledWith({ refreshToken: "refresh-2" });
    expect(await web.current(currentRequest)).toBeUndefined();
});

test("a partial redemption cannot create a session or redirect to the application", async () => {
    const store = new MemoryWebAuthStore();
    await store.putPending("key", { exposureKey: "exp_one", hiddenKey: "hid_secret" }, 600);
    const put = jest.spyOn(store, "putSession");
    const verifyAccessToken = jest.fn().mockResolvedValue({ body: { sub: "subject", exp: 1 } });
    const web = new ConnectWeb({
        applicationAnchor: "my-app",
        callbackUrl: origin + "/callback",
        afterLoginUrl: "/home",
        afterLogoutUrl: "/",
        connect: { redeem: jest.fn().mockResolvedValue({ accessToken: "access-1" }) } as unknown as ConnectClient,
        session: { verifyAccessToken } as unknown as SessionClient,
        store,
    });
    const callback = request("/callback?exposure-key=exp_one&confirmation-key=cnf_one", "GET", "sudomimus_pending=key");
    await expect(web.callback(callback)).rejects.toThrow(TypeError);
    expect(verifyAccessToken).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
});

test("cross-origin login is rejected before establish", async () => {
    const connect = { establish: jest.fn() } as unknown as ConnectClient;
    const web = new ConnectWeb({
        applicationAnchor: "my-app",
        callbackUrl: `${origin}/callback`,
        afterLoginUrl: "/",
        afterLogoutUrl: "/",
        connect,
        session: {} as SessionClient,
        store: new MemoryWebAuthStore(),
    });
    const response = await web.start(
        new Request(`${origin}/login`, { method: "POST", headers: { origin: "https://other.test" } }),
    );
    expect(response.status).toBe(403);
    expect(connect.establish).not.toHaveBeenCalled();
});

test.each([
    [403, "LegalAgreementRequired"],
    [403, "ClaimConsentRequired"],
    [409, "AuthorizationArtifactStale"],
] as const)("recovers a %i %s callback and retains logout authority on a terms refusal", async (status, reason) => {
    const redeem = jest
        .fn()
        .mockRejectedValueOnce(new ConnectApiError(status, reason, undefined))
        .mockResolvedValueOnce({ accessToken: "access-1", refreshToken: "refresh-1" });
    const connect = {
        establish: jest
            .fn()
            .mockResolvedValueOnce({ exposureKey: "exp_one", hiddenKey: "hid_one" })
            .mockResolvedValueOnce({ exposureKey: "exp_two", hiddenKey: "hid_two" }),
        redeem,
    } as unknown as ConnectClient;
    const refresh = jest
        .fn()
        .mockRejectedValueOnce(new SessionApiError(403, "Layer2Denied"))
        .mockRejectedValueOnce(new SessionApiError(403, "LegalAgreementRequired"));
    const session = {
        verifyAccessToken: jest.fn().mockResolvedValue({ body: { sub: "subject", exp: 1 } }),
        refresh,
        logout: jest.fn().mockResolvedValue({ revoked: true }),
    } as unknown as SessionClient;
    const web = new ConnectWeb({
        applicationAnchor: "my-app",
        callbackUrl: origin + "/callback",
        afterLoginUrl: "/home",
        afterLogoutUrl: "/",
        reauthenticationUrl: "/sign-in",
        connect,
        session,
        store: new MemoryWebAuthStore(),
    });

    const first = await web.start(request("/login", "POST"));
    const firstCookie = first.headers.get("set-cookie")!.split(";")[0];
    const oldCallback = request("/callback?exposure-key=exp_one&confirmation-key=cnf_one", "GET", firstCookie);
    const retry = await web.callback(oldCallback);
    expect(retry.status).toBe(303);
    expect(retry.headers.get("location")).toBe("/sign-in");
    expect(retry.headers.get("set-cookie")).toContain("sudomimus_pending=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
    expect((await web.callback(oldCallback)).status).toBe(400);

    const second = await web.start(request("/login", "POST"));
    const secondCookie = second.headers.get("set-cookie")!.split(";")[0];
    const result = await web.callback(
        request("/callback?exposure-key=exp_two&confirmation-key=cnf_two", "GET", secondCookie),
    );
    const sessionCookie = result.headers.get("set-cookie")!.match(/sudomimus_session=[^;]+/)![0];
    const current = request("/account", "GET", sessionCookie);
    await expect(web.current(current)).rejects.toMatchObject({ reason: "Layer2Denied" });
    await expect(web.current(current)).resolves.toBeUndefined();
    await expect(web.current(current)).resolves.toBeUndefined();
    expect(refresh).toHaveBeenCalledTimes(2);

    expect((await web.logout(request("/logout", "POST", sessionCookie))).status).toBe(303);
    expect(session.logout).toHaveBeenCalledTimes(1);
    expect(session.logout).toHaveBeenCalledWith({ refreshToken: "refresh-1" });
    await web.logout(request("/logout", "POST", sessionCookie));
    expect(session.logout).toHaveBeenCalledTimes(1);
});

test("refresh retries a transport failure but clears the session after a 401 with an interrupted body", async () => {
    const store = new MemoryWebAuthStore();
    await store.putSession(
        "key",
        { state: "authenticated", subject: "subject", accessToken: "old", accessExpiresAt: 1, refreshToken: "r1" },
        600,
    );
    const fetch = jest
        .fn()
        .mockRejectedValueOnce(new TypeError("offline"))
        .mockImplementationOnce(
            () =>
                new Response(
                    new ReadableStream({
                        start(controller) {
                            controller.error(new TypeError("body interrupted"));
                        },
                    }),
                    { status: 401 },
                ),
        );
    const web = new ConnectWeb({
        applicationAnchor: "my-app",
        callbackUrl: origin + "/callback",
        afterLoginUrl: "/home",
        afterLogoutUrl: "/",
        connect: {} as ConnectClient,
        session: new SessionClient({ fetch }),
        store,
    });
    const current = () => web.current(request("/", "GET", "sudomimus_session=key"));
    await expect(current()).rejects.toThrow("offline");
    await expect(current()).resolves.toBeUndefined();
    await expect(current()).resolves.toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(2);
});

const inactiveClaim = { requirement: "OFF", state: "UNKNOWN" };
const claims = {
    email: inactiveClaim,
    firstName: inactiveClaim,
    lastName: inactiveClaim,
    avatar: inactiveClaim,
    avatarAnimation: inactiveClaim,
};

test.each([
    ["a blank refresh token", JSON.stringify({ accessToken: "new", refreshToken: " ", claims })],
    ["missing claims", JSON.stringify({ accessToken: "new", refreshToken: "r2" })],
    ["unreadable JSON", "{"],
])("a successful refresh with %s requires sign-in and retains only logout authority", async (_, body) => {
    const store = new MemoryWebAuthStore();
    await store.putSession(
        "key",
        { state: "authenticated", subject: "subject", accessToken: "old", accessExpiresAt: 1, refreshToken: "r1" },
        600,
    );
    const fetch = jest
        .fn()
        .mockResolvedValueOnce(new Response(body))
        .mockResolvedValueOnce(Response.json({ revoked: true }));
    const web = new ConnectWeb({
        applicationAnchor: "my-app",
        callbackUrl: origin + "/callback",
        afterLoginUrl: "/home",
        afterLogoutUrl: "/",
        connect: {} as ConnectClient,
        session: new SessionClient({ baseUrl: origin, fetch }),
        store,
    });
    const cookie = "sudomimus_session=key";
    const current = () => web.current(request("/", "GET", cookie));

    expect(await current()).toBeUndefined();
    const saved = await store.withSession("key", async (value) => ({ value, result: value }));
    expect(saved).toEqual({ state: "reauthentication-required", refreshToken: "r1" });
    expect(await current()).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);

    await web.logout(request("/logout", "POST", cookie));
    expect(fetch.mock.calls.map(([url, init]) => [url, JSON.parse(init.body)])).toEqual([
        [origin + "/refresh", { refreshToken: "r1" }],
        [origin + "/logout", { refreshToken: "r1" }],
    ]);
    expect(await store.withSession("key", async (value) => ({ value, result: value }))).toBeUndefined();
});

async function rotatingWeb() {
    const store = new MemoryWebAuthStore();
    await store.putSession(
        "key",
        { state: "authenticated", subject: "subject", accessToken: "old", accessExpiresAt: 1, refreshToken: "r1" },
        600,
    );
    const verifyAccessToken = jest.fn();
    const refresh = jest.fn().mockResolvedValue({ accessToken: "new", refreshToken: "r2" });
    const logout = jest.fn().mockResolvedValue({ revoked: true });
    const web = new ConnectWeb({
        applicationAnchor: "my-app",
        callbackUrl: origin + "/callback",
        afterLoginUrl: "/home",
        afterLogoutUrl: "/",
        connect: {} as ConnectClient,
        session: { refresh, verifyAccessToken, logout } as unknown as SessionClient,
        store,
    });
    const current = () => web.current(request("/", "GET", "sudomimus_session=key"));
    return { web, current, verifyAccessToken, refresh, logout, store };
}

test("a failed key lookup retries verification without replaying the consumed refresh token", async () => {
    const { current, verifyAccessToken, refresh, store } = await rotatingWeb();
    verifyAccessToken
        .mockRejectedValueOnce(new SessionApiError(503))
        .mockResolvedValue({ body: { sub: "subject", exp: Math.floor(Date.now() / 1000) + 3600 } });
    await expect(current()).rejects.toBeInstanceOf(SessionApiError);
    const saved = await store.withSession("key", async (value) => ({ value, result: value }));
    expect(saved).toEqual({
        state: "pending-verification",
        subject: "subject",
        pendingAccessToken: "new",
        refreshToken: "r2",
    });
    const recovered = await Promise.all([current(), current()]);
    for (const session of recovered) {
        expect(session).toMatchObject({
            state: "authenticated",
            subject: "subject",
            accessToken: "new",
            refreshToken: "r2",
        });
        expect(session).not.toHaveProperty("pendingAccessToken");
    }
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(verifyAccessToken.mock.calls).toEqual([["new"], ["new"]]);
});

test("logout uses the replacement token during a verification outage", async () => {
    const { current, web, logout, verifyAccessToken } = await rotatingWeb();
    verifyAccessToken.mockRejectedValueOnce(new TypeError("offline"));
    await expect(current()).rejects.toThrow("offline");
    await web.logout(request("/logout", "POST", "sudomimus_session=key"));
    expect(logout).toHaveBeenCalledWith({ refreshToken: "r2" });
    expect(await current()).toBeUndefined();
});

test.each(["signature", "subject"])("a rejected %s permanently clears a rotated pair", async (kind) => {
    const { current, verifyAccessToken, refresh } = await rotatingWeb();
    if (kind === "signature") {
        verifyAccessToken.mockRejectedValue(new TokenError("INVALID_SIGNATURE", "Rejected"));
    } else {
        verifyAccessToken.mockResolvedValue({ body: { sub: "other", exp: 123 } });
    }
    await expect(current()).rejects.toThrow();
    expect(await current()).toBeUndefined();
    expect(refresh).toHaveBeenCalledTimes(1);
});

it("expires unused inquiries while keeping a mismatched live inquiry available", async () => {
    jest.useFakeTimers();
    try {
        const store = new MemoryWebAuthStore();
        const value = { exposureKey: "exp", hiddenKey: "hid" };
        await store.putPending("old", value, 1);
        jest.advanceTimersByTime(1000);
        await store.putPending("new", value, 10);
        expect(store["pending"].size).toBe(1);
        expect(await store.takePending("new", "other")).toBeUndefined();
        expect(await store.takePending("new", "exp")).toEqual(value);
    } finally {
        jest.useRealTimers();
    }
});

it("reclaims abandoned sessions even when live sessions precede them", async () => {
    jest.useFakeTimers();
    try {
        const store = new MemoryWebAuthStore();
        const value = { state: "reauthentication-required", refreshToken: "refresh" } as const;
        for (let i = 0; i < 64; i++) {
            await store.putSession(String(i), value, i < 32 ? 60 : 1);
        }
        jest.advanceTimersByTime(1000);
        const read = (key: string) => store.withSession(key, async (session) => ({ value: session, result: session }));
        expect(await read("63")).toBeUndefined();
        for (let i = 0; i < 32; i++) {
            await store.putSession("new-" + i, value, 60);
        }
        expect(store["sessions"].size).toBe(64);
        expect(await read("0")).toEqual(value);
    } finally {
        jest.useRealTimers();
    }
});

it("does not let a stale session callback erase a replacement", async () => {
    const store = new MemoryWebAuthStore();
    const replacement = { state: "reauthentication-required", refreshToken: "new" } as const;
    await store.putSession("key", { ...replacement, refreshToken: "old" }, 60);
    await store.withSession("key", async () => {
        await store.putSession("key", replacement, 60);
        return { value: undefined, result: undefined };
    });
    expect(await store.withSession("key", async (value) => ({ value, result: value }))).toEqual(replacement);
});
