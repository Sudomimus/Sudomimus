using System.Text.Json.Serialization;

namespace Sudomimus.Connect;

/// <summary>Realize-rule constraint-type discriminator values.</summary>
public static class RealizeConstraintType
{
    public const string Email = "EMAIL";
    public const string SteamId = "STEAM_ID";
    public const string AccountAlias = "ACCOUNT_ALIAS";
    public const string SectorSubject = "SECTOR_SUBJECT";
    public const string Everyone = "EVERYONE";
}

public sealed record RealizeRuleConstraint
{
    /// <summary>One of <see cref="RealizeConstraintType"/>.</summary>
    [JsonPropertyName("constraintType")]
    public required string ConstraintType { get; init; }

    [JsonPropertyName("payload")]
    public required RealizeRulePayload Payload { get; init; }

    [JsonPropertyName("accessTokenTtlSeconds")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? AccessTokenTtlSeconds { get; init; }

    [JsonPropertyName("refreshTokenTtlSeconds")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? RefreshTokenTtlSeconds { get; init; }
}

/// <summary>
/// Use an empty payload for <see cref="RealizeConstraintType.Everyone"/>.
/// For other constraints, set only the field for the selected constraint type.
/// </summary>
public sealed record RealizeRulePayload
{
    /// <summary>EMAIL: email addresses or glob patterns the realized identity must match.</summary>
    [JsonPropertyName("allowedEmails")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public IReadOnlyList<string>? AllowedEmails { get; init; }

    /// <summary>STEAM_ID: decimal SteamID64 strings, or the literal <c>"*"</c> wildcard.</summary>
    [JsonPropertyName("allowedSteamIds")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public IReadOnlyList<string>? AllowedSteamIds { get; init; }

    /// <summary>
    /// ACCOUNT_ALIAS: exact-match account aliases — the user-visible,
    /// application-invisible, rotatable handle. No wildcard; matches
    /// nothing for fresh sign-ups because the account does not yet exist.
    /// Opaque: never parsed or format-validated.
    /// </summary>
    [JsonPropertyName("allowedAccountAliases")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public IReadOnlyList<string>? AllowedAccountAliases { get; init; }

    /// <summary>
    /// SECTOR_SUBJECT: exact-match sector subjects (the application-visible
    /// token <c>sub</c>) for the realizing application's sector. No
    /// wildcard. Opaque: never parsed or format-validated.
    /// </summary>
    [JsonPropertyName("allowedSectorSubjects")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public IReadOnlyList<string>? AllowedSectorSubjects { get; init; }
}

/// <summary>Legacy email-only shape. For new constraints use <see cref="RealizeRulePayload.AllowedEmails"/>.</summary>
public sealed record RealizeRuleEmailPayload
{
    [JsonPropertyName("allowedEmails")]
    public required IReadOnlyList<string> AllowedEmails { get; init; }
}
