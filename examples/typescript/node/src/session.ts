import { type RotatingSessionClient, SessionRefreshResponseError } from "@sudomimus/session";

export async function refreshAndSignOut(session: RotatingSessionClient, previousAccessToken: string): Promise<void> {
    console.log("Refreshing the session...");
    try {
        const accessToken = await session.refresh();
        console.log(`Session refreshed. Access token changed: ${accessToken !== previousAccessToken}`);
    } catch (error) {
        console.error(
            error instanceof SessionRefreshResponseError
                ? "Invalid refresh response. Sign in again."
                : "Refresh could not be confirmed. Sign in again.",
        );
        process.exitCode = 1;
    }

    // After an uncertain rotation, only use the saved pair for logout.
    try {
        await session.logout();
        console.log("Signed out locally. Revocation requested.");
    } catch {
        console.error("Signed out locally. Remote revocation could not be confirmed.");
        process.exitCode = 1;
    }
}
