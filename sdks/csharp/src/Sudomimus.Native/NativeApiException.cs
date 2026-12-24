using System.Net;

namespace Sudomimus.Native;

/// <summary>
/// Thrown by <see cref="NativeClient"/> when the Native API returns a
/// non-success HTTP status. The <see cref="StatusCode"/> and
/// <see cref="Reason"/> together identify the failure mode.
/// </summary>
public sealed class NativeApiException : Exception
{
    public HttpStatusCode StatusCode { get; }

    /// <summary>
    /// Server-emitted stable reason string (e.g. <c>"Layer1Denied"</c>).
    /// <c>null</c> when the response body was empty or unparseable.
    /// </summary>
    public string? Reason { get; }

    public NativeErrorBody? Body { get; }

    /// <summary>
    /// The per-claim view carried on a claim-gate 403, else <c>null</c>.
    /// </summary>
    public ClaimsStateView? Claims => Body?.Claims;

    /// <summary>
    /// The errand browser handoff carried on a claim-gate 403, else <c>null</c>.
    /// Open <see cref="ErrandHandoff.Url"/> in the system browser, poll
    /// <see cref="NativeClient.GetErrandStatusAsync"/> until completion, then
    /// retry the original direct-issue request once.
    /// </summary>
    public ErrandHandoff? Errand => Body?.Errand;

    /// <summary>
    /// True when this is a claim-gate 403 carrying an errand recovery handoff
    /// (<see cref="NativeReason.ClaimConsentRequired"/> /
    /// <see cref="NativeReason.RequiredClaimDataMissing"/> with both
    /// <see cref="Claims"/> and a usable <see cref="Errand"/> key and browser URL).
    /// </summary>
    public bool IsClaimGate =>
        StatusCode == HttpStatusCode.Forbidden
        && Claims is not null
        && Errand is { } errand
        && !string.IsNullOrWhiteSpace(errand.ErrandKey)
        && Uri.TryCreate(errand.Url, UriKind.Absolute, out var url)
        && (url.Scheme == Uri.UriSchemeHttps || url.Scheme == Uri.UriSchemeHttp)
        && (string.Equals(Reason, NativeReason.ClaimConsentRequired, StringComparison.Ordinal)
            || string.Equals(Reason, NativeReason.RequiredClaimDataMissing, StringComparison.Ordinal));

    /// <summary>True when direct issue requires confirmation of the current basic terms.</summary>
    public bool IsLegalAgreementRequired =>
        StatusCode == HttpStatusCode.Forbidden && Reason == NativeReason.LegalAgreementRequired;

    public NativeApiException(HttpStatusCode statusCode, string? reason, NativeErrorBody? body)
        : base(reason is null
            ? $"Native API error {(int)statusCode}"
            : $"Native API error {(int)statusCode}: {reason}")
    {
        StatusCode = statusCode;
        Reason = reason;
        Body = body;
    }
}
