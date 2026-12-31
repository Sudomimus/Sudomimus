/**
 * @author WMXPY
 * @package Web
 * @namespace Root
 * @description Memory Store
 */

import type { PendingLogin, StoredWebSession, WebAuthStore } from "./index.js";

class ExpiringMap<T> extends Map<string, { value: T; expiresAt: number }> {
    private cursor = this.entries();

    public put(key: string, value: T, ttlSeconds: number): void {
        const now = Date.now();
        // Rotate through abandoned entries without scanning the whole store on every write.
        for (let i = 0; i < 8; i++) {
            const next = this.cursor.next();
            if (next.done) {
                this.cursor = this.entries();
                break;
            }
            const [id, entry] = next.value;
            if (entry.expiresAt <= now) {
                this.delete(id);
            }
        }
        if (Number.isFinite(ttlSeconds) && ttlSeconds > 0) {
            this.set(key, { value, expiresAt: now + ttlSeconds * 1000 });
        } else {
            this.delete(key);
        }
    }

    public live(key: string) {
        const entry = this.get(key);
        if (entry && entry.expiresAt <= Date.now()) {
            this.delete(key);
            return undefined;
        }
        return entry;
    }
}

/** For local development and tests. Use a shared store in production. */
export class MemoryWebAuthStore implements WebAuthStore {
    private readonly pending = new ExpiringMap<PendingLogin>();
    private readonly sessions = new ExpiringMap<StoredWebSession>();
    private readonly locks = new Map<string, Promise<void>>();

    public async putPending(key: string, value: PendingLogin, ttlSeconds: number): Promise<void> {
        this.pending.put(key, value, ttlSeconds);
    }

    public async takePending(key: string, exposureKey: string): Promise<PendingLogin | undefined> {
        const found = this.pending.live(key);
        if (!found || found.value.exposureKey !== exposureKey) {
            return undefined;
        }
        this.pending.delete(key);
        return found.value;
    }

    public async putSession(key: string, value: StoredWebSession, ttlSeconds: number): Promise<void> {
        this.sessions.put(key, value, ttlSeconds);
    }

    public async withSession<T>(
        key: string,
        update: (session: StoredWebSession | undefined) => Promise<{ value: StoredWebSession | undefined; result: T }>,
    ): Promise<T> {
        const previous = this.locks.get(key) ?? Promise.resolve();
        let release!: () => void;
        const next = new Promise<void>((resolve) => {
            release = resolve;
        });
        this.locks.set(key, next);
        await previous;
        try {
            const found = this.sessions.live(key);
            const { value, result } = await update(found?.value);
            // A write or sweep may have replaced or removed this entry while the callback ran.
            if (found && this.sessions.get(key) === found) {
                if (value) {
                    found.value = value;
                } else {
                    this.sessions.delete(key);
                }
            }
            return result;
        } finally {
            release();
            if (this.locks.get(key) === next) {
                this.locks.delete(key);
            }
        }
    }
}
