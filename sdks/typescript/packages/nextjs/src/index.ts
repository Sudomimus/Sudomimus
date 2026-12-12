/**
 * @author WMXPY
 * @package Nextjs
 * @namespace Root
 * @description Index
 */

import { ConnectWeb, type WebAuthOptions } from "@sudomimus/web";

/**
 * Export start and logout as POST handlers and callback as GET in App Router routes.
 * Use current or currentFromCookieHeader to read the session on the server.
 */
export function createNextHandlers(options: WebAuthOptions) {
    const web = new ConnectWeb(options);
    return {
        start: (request: Request) => web.start(request),
        callback: (request: Request) => web.callback(request),
        logout: (request: Request) => web.logout(request),
        current: (request: Request) => web.current(request),
        currentFromCookieHeader: (cookieHeader: string) => web.current(new Request(options.callbackUrl, {
            headers: { cookie: cookieHeader },
        })),
    };
}
