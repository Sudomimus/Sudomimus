using Sudomimus.Internal;

namespace Sudomimus.Session;

/// <summary>
/// Signs the client-auth JWT for <c>/revoke-all</c>. The payload includes the
/// application anchor, Session audience, lifetime, unique ID and request body hash.
/// </summary>
public static class ClientJwtSigner
{
    /// <summary>
    /// Standard base64 of <c>SHA-256(rawBody UTF-8 bytes)</c>. The server
    /// hashes the raw HTTP body the same way — any drift produces a
    /// <c>S_ClientJwtBodyHashMismatch</c> rejection.
    /// </summary>
    public static string Sha256Base64(string input)
    {
        return ClientJwtSigning.Sha256Base64(input);
    }

    /// <summary>
    /// Sign a client-auth JWT for the given raw HTTP body. Returns the
    /// compact JWT (header.body.signature); the caller is responsible for
    /// prefixing it with the <c>SudomimusClientJWT</c> scheme.
    /// </summary>
    public static string Sign(
        SessionClientAuthWithKey config,
        string rawBody,
        DateTimeOffset now)
    {
        var lifetime = config.LifetimeSeconds ?? SessionConstants.ClientJwtDefaultLifetimeSeconds;
        if (lifetime <= 0 || lifetime > SessionConstants.ClientJwtMaxLifetimeSeconds)
        {
            throw new SessionConfigException(
                $"ClientAuth.LifetimeSeconds must be in (0, {SessionConstants.ClientJwtMaxLifetimeSeconds}]; got {lifetime}.");
        }

        return ClientJwtSigning.Sign(
            config.ApplicationAnchor,
            SessionConstants.ClientJwtAudience,
            config.PrivateKeyPem,
            rawBody,
            now,
            lifetime,
            config.JtiGenerator);
    }
}
