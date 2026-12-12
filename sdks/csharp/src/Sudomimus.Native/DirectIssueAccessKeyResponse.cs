using System.Text.Json.Serialization;

namespace Sudomimus.Native;

/// <summary>
/// An access key can issue an Account or Workload access token.
/// Workload tokens identify the actor in <c>act.sub</c>.
/// </summary>
public sealed record DirectIssueAccessKeyResponse
{
    [JsonPropertyName("applicationAnchor")]
    public required string ApplicationAnchor { get; init; }

    /// <summary>Short-lived application access token (JWT).</summary>
    [JsonPropertyName("accessToken")]
    public required string AccessToken { get; init; }

    /// <summary>Long-lived application refresh token (JWT).</summary>
    [JsonPropertyName("refreshToken")]
    public required string RefreshToken { get; init; }

    /// <summary>Policy and consent for each claim. Read shared profile values from Session UserInfo.</summary>
    [JsonPropertyName("claims")]
    public required ClaimsStateView Claims { get; init; }
}
