# Sudomimus.Native

Direct issuance rejects blank credentials. Unknown errand states stop polling. The client only exposes an agreement for confirmation when both locales contain displayable version 1 documents.

C# SDK for the [Sudomimus](https://sudomimus.com) Native API. Exchanges a
Steam ticket, access key, or signed Ed25519 public-key assertion for application
access and refresh tokens in a single round trip.

Mirrors the [`@sudomimus/native`](https://www.npmjs.com/package/@sudomimus/native)
TypeScript SDK. Generic .NET 8 package — no Steam SDK, no Godot dependency.
Works in plain console apps, Godot, Unity, ASP.NET Core, or any .NET host.

```csharp
using Sudomimus.Native;

using var http = new HttpClient();
var client = new NativeClient(NativeClient.ProductionBaseUrl, http);

var response = await client.DirectIssueSteamTicketAsync(new DirectIssueSteamTicketRequest
{
    ApplicationAnchor = "anchor-xxx",
    SteamTicketHex = ticketHex,    // bytes from ISteamUser::GetAuthTicketForWebApi("sudomimus"), hex-encoded
    SteamAppId = 480,
});

// response.AccessToken / response.RefreshToken — parse with Sudomimus.Token.
```

For a registered public key, supply a signer that returns the raw 64-byte
Ed25519 signature. The SDK signs a fresh assertion over the exact request body:

```csharp
var response = await client.DirectIssuePublicKeyAsync(
    new DirectIssuePublicKeyRequest { ApplicationAnchor = "anchor-xxx" },
    new PublicKeyCredential
    {
        KeyId = "pky_...",
        SignAsync = (input, ct) => SignWithEd25519Async(input, ct),
    });
```

For tickets to verify, the calling Steam client SDK **must** pass identity
`"sudomimus"` to `GetAuthTicketForWebApi(identity)` — Steam binds the issued
ticket to the identity string and the server hardcodes the same value. See
[`NativeConstants.SteamTicketIdentity`](./NativeConstants.cs).

## Error handling

Non-success responses throw `NativeApiException`; inspect `StatusCode` and
`Reason`. A `409` distinguishes `NativeReason.ReplayProtectionAlreadySeen`
from `NativeReason.AuthorizationArtifactStale`. Steam and access-key admission
budgets or failure circuits return `429`; unavailable admission counters
return `503`. Both use empty bodies, so `Reason` is `null` and the caller
should back off before retrying.

## Basic Terms confirmation

Set `NativeAuthenticatorOptions.ConfirmSteamTerms` to render the complete
terms in one locale and ask the Steam player to confirm. Return the accepted
locale after confirmation or `null` to decline. The SDK calls the request
factory again for a fresh Steam ticket and submits `AgreementAcceptance`.
The direct client also exposes the challenge through
`NativeApiException.Body.Agreement` for callers that manage the UI themselves.

On `LegalAgreementRevisionMismatch`, start again with a fresh ticket and
request confirmation for the new document. On `LegalAgreementRequired` for
AccessKey or PublicKey, show `NativeApiException.Body.TermsUrl` and ask the
account holder to accept the terms during a browser sign-in before retrying.

## Claims on every response

Each successful direct-issue response includes the application policy and the
user's consent state in `claims`. Read shared profile values from Session
UserInfo. `AvatarAnimation` is subordinate to `Avatar`.

```csharp
ClaimsStateView claims = response.Claims;
// claims.Email.Requirement -> ClaimRequirement.Off / Optional / Required / SyntheticOnly / SyntheticFallback
// claims.Email.State       -> ClaimGrantState.Unknown / Granted / Denied
bool realEmailShared = claims.Email.Requirement != ClaimRequirement.Off
                    && claims.Email.State == ClaimGrantState.Granted;
```

## Errand recovery for claim-gated logins

When an application marks a claim **REQUIRED** and the user has not yet granted
it (or the account lacks the data, e.g. a Steam-first account with no email),
direct-issue cannot prompt — it returns a `403` whose body carries an **errand
handoff**: a short-lived browser URL where the user grants consent / completes
the missing data. After they finish, retrying direct-issue succeeds.

`IsClaimGate` requires HTTP 403, a claim-gate reason and both `claims` and
`errand`. The handoff needs a nonblank errand key and an absolute HTTP or
HTTPS URL. Otherwise the authenticator propagates the API error without
opening a browser.

To handle the response directly, catch `NativeApiException`.

```csharp
catch (NativeApiException ex) when (ex.IsClaimGate)
{
    // ex.Errand.Url        — open in the system browser
    // ex.Errand.ErrandKey  — poll GetErrandStatusAsync(key) until COMPLETED
    // ex.Claims            — what is still owed
}
```

**`NativeAuthenticator`** can also run the loop for you. It does not open the
browser itself (the SDK can't know your host) — it calls the `OpenUrl` callback
you supply (Godot `OS.ShellOpen`, Unity `Application.OpenURL`, console
`Process.Start`). Two invocation styles:

**Automatic** — opens the browser, polls the errand, retries, returns tokens:

```csharp
var auth = new NativeAuthenticator(client, new NativeAuthenticatorOptions
{
    OpenUrl = (uri, _) => { /* OS.ShellOpen / Process.Start */ return Task.CompletedTask; },
    Progress = new Progress<ErrandProgress>(p => Console.WriteLine($"[errand] {p.Phase}")),
});

DirectIssueResult login = await auth.AuthenticateAccessKeyAsync(new DirectIssueAccessKeyRequest
{
    ApplicationAnchor = "anchor-xxx",
    AccessKeyIdentifier = id,
    AccessKeySecret = secret,
});
// login.AccessToken / login.RefreshToken / login.Claims
```

For Steam, pass a **factory** so each attempt (and each retry) gets a fresh,
single-use ticket:

```csharp
DirectIssueResult login = await auth.AuthenticateSteamTicketAsync(async ct =>
    new DirectIssueSteamTicketRequest
    {
        ApplicationAnchor = "anchor-xxx",
        SteamTicketHex = await AcquireFreshTicketHexAsync(ct),
        SteamAppId = 480,
    });
```

**Manual** — opens the browser and hands the errand back; your app decides when
to retry (e.g. an "I'm done" button). No polling:

```csharp
DirectIssueOutcome outcome = await auth.TryAuthenticateAccessKeyAsync(request);
if (outcome is DirectIssueOutcome.ErrandRequired errand)
{
    // browser already opened; show your own "finished?" affordance, then:
    outcome = await auth.TryAuthenticateAccessKeyAsync(request);
}
if (outcome is DirectIssueOutcome.Authenticated ok)
{
    // ok.Result.AccessToken / ok.Result.RefreshToken / ok.Result.Claims
}
```

Non-claim-gate failures (Layer denials, account disabled, replay, …) propagate
as `NativeApiException` in both styles — only the recoverable claim gate is
handled.

```mermaid
sequenceDiagram
    participant App as NativeAuthenticator
    participant Native as native-api
    participant Browser as System browser → core-ui /errand
    App->>Native: POST /direct-issue/* (attempt)
    Native-->>App: 403 { reason, claims, errand{ errandKey, url, expiresAt } }
    App->>Browser: OpenUrl(errand.url)
    Browser->>Browser: (re-auth) → register email → complete name → consent
    loop automatic mode, every ~2s
        App->>Native: GET /errand/{errandKey}/status
        Native-->>App: { status: PENDING }
    end
    Native-->>App: { status: COMPLETED }
    App->>Native: POST /direct-issue/* (retry, fresh Steam ticket)
    Native-->>App: 200 { accessToken, refreshToken, claims }
```
