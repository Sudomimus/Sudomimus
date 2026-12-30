import { useEffect, useState } from "react";

type User = { subject: string };

export const App = () => {
    const [user, setUser] = useState<User | null | undefined>(undefined);
    const [error, setError] = useState<string | null>(null);

    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        async function checkSession() {
            try {
                const response = await fetch("/auth/me", { credentials: "same-origin", signal });
                if (!response.ok) {
                    if (!signal.aborted) {
                        setError(`Session check failed (${response.status}).`);
                    }
                    return;
                }
                const result: User | null = await response.json();
                if (!signal.aborted) {
                    setUser(result);
                }
            } catch {
                if (!signal.aborted) {
                    setError("Could not check the session. Check your connection and try again.");
                }
            }
        }
        void checkSession();
        return () => void controller.abort();
    }, [attempt]);

    function retry() {
        setError(null);
        setAttempt((previous) => previous + 1);
    }

    return (
        <main>
            <h1>Sudomimus Connect — React example</h1>
            {error && (
                <>
                    <p role="alert">{error}</p>
                    <button type="button" onClick={retry}>
                        Check session again
                    </button>
                </>
            )}
            {user === undefined && !error && <p role="status">Checking session…</p>}
            {user === null && (
                <form action="/auth/start" method="post">
                    <button type="submit">Log in</button>
                </form>
            )}
            {user && (
                <>
                    <p>
                        Logged in as <bdi>{user.subject}</bdi>
                    </p>
                    <form action="/auth/logout" method="post">
                        <button type="submit">Log out</button>
                    </form>
                </>
            )}
        </main>
    );
};
