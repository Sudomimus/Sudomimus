namespace Sudomimus.Connect;

public static class ConnectConstants
{
    public const string ProductionBaseUrl = "https://connect-api.sudomimus.com";

    public const string DefaultPublicKeyLocale = "en-US";

    /// <summary>
    /// Fixed <c>aud</c> claim value the server requires on Connect client-auth
    /// JWTs (<c>/establish</c>).
    /// </summary>
    public const string ClientJwtAudience = "sudomimus-connect";

    /// <summary>
    /// HTTP <c>Authorization</c> scheme used to carry the client-auth JWT.
    /// </summary>
    public const string ClientJwtAuthScheme = "SudomimusClientJWT";

    /// <summary>Default JWT lifetime (<c>exp - iat</c>) in seconds.</summary>
    public const int ClientJwtDefaultLifetimeSeconds = 30;

    /// <summary>Maximum JWT lifetime the server accepts.</summary>
    public const int ClientJwtMaxLifetimeSeconds = 60;
}
