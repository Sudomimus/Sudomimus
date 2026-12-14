using System.Text.Json.Serialization;

namespace Sudomimus.Connect;

/// <summary>Authentication-rule method discriminator values.</summary>
public static class AuthenticationMethod
{
    public const string PasskeyUsernameless = "PASSKEY_USERNAMELESS";
    public const string PasskeyReasoned = "PASSKEY_REASONED";
    public const string EmailVerification = "EMAIL_VERIFICATION";
    public const string SteamTicket = "STEAM_TICKET";
    public const string SteamOpenId = "STEAM_OPENID";
    public const string AccessKeyDirect = "ACCESS_KEY_DIRECT";
    public const string AgentAccessKeyDirect = "AGENT_ACCESS_KEY_DIRECT";
    public const string AutomationAccessKeyDirect = "AUTOMATION_ACCESS_KEY_DIRECT";
    public const string PublicKeyDirect = "PUBLIC_KEY_DIRECT";
    public const string AgentPublicKeyDirect = "AGENT_PUBLIC_KEY_DIRECT";
    public const string AutomationPublicKeyDirect = "AUTOMATION_PUBLIC_KEY_DIRECT";
    public const string GoogleOAuth = "GOOGLE_OAUTH";
    public const string GitHubOAuth = "GITHUB_OAUTH";
    public const string DiscordOAuth = "DISCORD_OAUTH";
    public const string BattleNetOAuth = "BATTLENET_OAUTH";
    public const string XOAuth = "X_OAUTH";
    public const string GitLabOAuth = "GITLAB_OAUTH";
    public const string MicrosoftOAuth = "MICROSOFT_OAUTH";
    public const string GitHubOAuthByoa = "GITHUB_OAUTH_BYOA";
    public const string DiscordOAuthByoa = "DISCORD_OAUTH_BYOA";
    public const string GoogleOAuthByoa = "GOOGLE_OAUTH_BYOA";
    public const string GitLabOAuthByoa = "GITLAB_OAUTH_BYOA";
    public const string XOAuthByoa = "X_OAUTH_BYOA";
    public const string BattleNetOAuthByoa = "BATTLENET_OAUTH_BYOA";
    public const string MicrosoftOAuthByoa = "MICROSOFT_OAUTH_BYOA";
    public const string EnterpriseFederationApplicationManaged = "ENTERPRISE_FEDERATION_APPLICATION_MANAGED";
    public const string EnterpriseFederationDomainManaged = "ENTERPRISE_FEDERATION_DOMAIN_MANAGED";
}

/// <summary>
/// Per-inquiry narrowing of the application's authentication-rule layer.
/// The shape of <see cref="Payload"/> is determined by <see cref="Method"/>.
/// </summary>
public sealed record AuthenticationRuleConstraint
{
    /// <summary>One of <see cref="AuthenticationMethod"/>.</summary>
    [JsonPropertyName("method")]
    public required string Method { get; init; }

    [JsonPropertyName("payload")]
    public required AuthenticationRulePayload Payload { get; init; }

    [JsonPropertyName("accessTokenTtlSeconds")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? AccessTokenTtlSeconds { get; init; }

    [JsonPropertyName("refreshTokenTtlSeconds")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? RefreshTokenTtlSeconds { get; init; }
}

/// <summary>
/// Set only the fields for the selected <see cref="AuthenticationMethod"/>.
/// Both passkey methods take an empty payload. Select the login flow with
/// <see cref="AuthenticationRuleConstraint.Method"/>.
/// </summary>
public sealed record AuthenticationRulePayload
{
    /// <summary>Required for organization-owned OAuth and application-managed enterprise federation connectors.</summary>
    [JsonPropertyName("connectorAnchor")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? ConnectorAnchor { get; init; }

    /// <summary>Legacy option. Leave unset for both passkey methods.</summary>
    [JsonPropertyName("allowUsernameless")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? AllowUsernameless { get; init; }

    /// <summary>STEAM_TICKET: non-empty list of accepted Steam App IDs.</summary>
    [JsonPropertyName("allowedSteamAppIds")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public IReadOnlyList<long>? AllowedSteamAppIds { get; init; }

    /// <summary>
    /// GOOGLE_OAUTH: exact, case-insensitive Google Workspace hosted domains.
    /// Empty or absent means no hosted-domain gating.
    /// </summary>
    [JsonPropertyName("allowedHostedDomains")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public IReadOnlyList<string>? AllowedHostedDomains { get; init; }

    /// <summary>
    /// GITHUB_OAUTH: case-insensitive list of GitHub org <c>login</c>
    /// values. Empty array means no org gating; non-empty requires
    /// membership in at least one listed org.
    /// </summary>
    [JsonPropertyName("allowedGitHubOrgs")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public IReadOnlyList<string>? AllowedGitHubOrgs { get; init; }

    /// <summary>
    /// DISCORD_OAUTH: guild IDs accepted by the rule. Empty or absent means
    /// no guild gating; non-empty requires membership in at least one guild.
    /// </summary>
    [JsonPropertyName("allowedDiscordGuilds")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public IReadOnlyList<string>? AllowedDiscordGuilds { get; init; }
}
