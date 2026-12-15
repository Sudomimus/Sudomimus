using Sudomimus.Internal;

namespace Sudomimus.Connect;

/// <summary>
/// Builds and signs the client-auth JWT carried via
/// <c>Authorization: SudomimusClientJWT &lt;jwt&gt;</c>.
/// </summary>
/// <remarks>
/// All claims (<c>iss</c>, <c>aud</c>, <c>iat</c>, <c>exp</c>, <c>jti</c>,
/// <c>body_sha256</c>) are emitted in the JWT body (payload), not the
/// header. The server's <c>verifyEstablishClientJwt</c> reader inspects
/// the body — header-only claims would be ignored. The JWT header carries
/// only the standard <c>alg</c>/<c>typ</c> fields.
/// </remarks>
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
        ConnectClientAuthWithKey config,
        string rawBody,
        DateTimeOffset now)
    {
        var lifetime = config.LifetimeSeconds ?? ConnectConstants.ClientJwtDefaultLifetimeSeconds;
        if (lifetime <= 0 || lifetime > ConnectConstants.ClientJwtMaxLifetimeSeconds)
        {
            throw new ConnectConfigException(
                $"ClientAuth.LifetimeSeconds must be in (0, {ConnectConstants.ClientJwtMaxLifetimeSeconds}]; got {lifetime}.");
        }

        return ClientJwtSigning.Sign(
            config.ApplicationAnchor,
            ConnectConstants.ClientJwtAudience,
            config.PrivateKeyPem,
            rawBody,
            now,
            lifetime,
            config.JtiGenerator);
    }
}
