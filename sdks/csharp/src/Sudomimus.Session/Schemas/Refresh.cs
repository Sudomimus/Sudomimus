using System.Text.Json.Serialization;

namespace Sudomimus.Session;

public sealed record RefreshRequest
{
    [JsonPropertyName("refreshToken")]
    public required string RefreshToken { get; init; }
}

public sealed record RefreshResponse
{
    [JsonPropertyName("accessToken")]
    public required string AccessToken { get; init; }

    /// <summary>
    /// Store this value with the returned access token. Eligible concurrent
    /// retries receive the same refresh token. Reusing an older version outside
    /// that allowance revokes the session.
    /// </summary>
    [JsonPropertyName("refreshToken")]
    public required string RefreshToken { get; init; }

    /// <summary>Policy and consent for each claim. Read shared profile values from Session UserInfo.</summary>
    [JsonPropertyName("claims")]
    public required ClaimsStateView Claims { get; init; }
}
