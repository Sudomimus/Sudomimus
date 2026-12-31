/**
 * @author WMXPY
 * @package Session
 * @namespace Root
 * @description Token Store
 */

/**
 * A pair of Sudomimus application tokens. Initial login flows such as Connect
 * `/redeem`, Device `/device-token`, and Native `/direct-issue/*` return this
 * shape; Session `/refresh` returns the same shape after rotation.
 */
export interface TokenPair {
    readonly accessToken: string;

    readonly refreshToken: string;
}

/** Check the two required fields without verifying token contents or expiry. */
export function hasTokenPair(tokens: unknown): tokens is TokenPair {
    return (
        typeof tokens === "object" &&
        tokens !== null &&
        "accessToken" in tokens &&
        typeof tokens.accessToken === "string" &&
        !!tokens.accessToken.trim() &&
        "refreshToken" in tokens &&
        typeof tokens.refreshToken === "string" &&
        !!tokens.refreshToken.trim()
    );
}

export function copyTokenPair(tokens: TokenPair): TokenPair {
    if (!hasTokenPair(tokens)) {
        throw new TypeError("A session requires nonblank access and refresh tokens.");
    }
    return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken };
}

/**
 * Store one session per instance and replace both tokens atomically on each save.
 * Eligible concurrent refreshes can return the same refresh token with different
 * access tokens. Persist the exact pair returned by the server.
 */
export interface TokenStore {
    load(): Promise<TokenPair | null>;

    save(tokens: TokenPair): Promise<void>;

    clear(): Promise<void>;
}

export class InMemoryTokenStore implements TokenStore {
    private _pair: TokenPair | null;

    public constructor(initial?: TokenPair) {
        this._pair = initial === undefined ? null : copyTokenPair(initial);
    }

    public async load(): Promise<TokenPair | null> {
        return this._pair && { ...this._pair };
    }

    public async save(tokens: TokenPair): Promise<void> {
        this._pair = copyTokenPair(tokens);
    }

    public async clear(): Promise<void> {
        this._pair = null;
    }
}
