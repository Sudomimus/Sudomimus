namespace Sudomimus.Native;

/// <summary>Progress phases reported by <see cref="NativeAuthenticator"/>.</summary>
public enum ErrandPhase
{
    /// <summary>About to run (or retry) a direct-issue attempt.</summary>
    Attempting,

    /// <summary>The SDK is about to request a browser handoff for a claim gate.</summary>
    BrowserOpened,

    /// <summary>Polling the errand status, waiting for the user to finish.</summary>
    Polling,

    /// <summary>The errand completed; about to retry the direct-issue attempt.</summary>
    Retrying,

    /// <summary>Tokens were issued.</summary>
    Succeeded,

    /// <summary>The errand expired before completion.</summary>
    Expired,
}
