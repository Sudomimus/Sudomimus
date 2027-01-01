// Sudomimus Native — .NET console example.
//
// Interactive CLI that demonstrates the full Native API login flow via
// either of the two direct-issue methods:
//
//   * steam-ticket — exchange a Steam Web API auth ticket for tokens.
//   * access-key   — exchange a long-lived access-key credential for tokens.
//
// Login runs through NativeAuthenticator in its automatic (polling) mode: if
// the application requires a claim the user has not granted (or the account
// lacks the data), the Native API returns an errand handoff. The authenticator
// opens that URL in the system browser, polls until the user finishes, and
// retries — so a claim-gated first login completes instead of dead-ending.
//
// Both paths converge: the example prints the per-claim view, parses the
// returned access token via Sudomimus.Token to show the user, then seeds a
// RotatingSessionClient + InMemoryTokenStore from the returned pair and
// demonstrates one /refresh rotation followed by a /logout.
//
// A real game uses steam-ticket; CI / server-to-server / automation uses
// access-key.

using System.Diagnostics;
using Sudomimus.Examples;
using Sudomimus.Native;
using Sudomimus.Session;
using Sudomimus.Token;

const string PemEndLine = "-----END PUBLIC KEY-----";
const string SessionBaseUrl = "https://session-api.sudomimus.com";

Console.Write("Auth method (steam-ticket / access-key): ");
var method = (Console.ReadLine() ?? string.Empty).Trim().ToLowerInvariant();

Console.Write("applicationAnchor: ");
var anchor = (Console.ReadLine() ?? string.Empty).Trim();

var nativeClient = new NativeClient();
var authenticator = new NativeAuthenticator(nativeClient, new NativeAuthenticatorOptions
{
    OpenUrl = OpenBrowser,
    ConfirmSteamTerms = ConfirmSteamTerms,
    Progress = new Progress<ErrandProgress>(p => Console.WriteLine($"  [errand] {p.Phase}")),
});

DirectIssueResult login;
try
{
    switch (method)
    {
        case "steam-ticket":
        case "steam":
        {
            Console.Write("steamAppId: ");
            if (!long.TryParse(Console.ReadLine(), out var appId) || appId <= 0)
            {
                Console.Error.WriteLine("steamAppId must be a positive integer.");
                return 1;
            }

            Console.WriteLine();
            Console.WriteLine("Calling /direct-issue/steam-ticket ...");

            // The factory is invoked once per attempt; an errand retry needs a
            // FRESH ticket, since Steam tickets are single-use and replay-protected.
            var steamAttempt = 0;
            login = await authenticator.AuthenticateSteamTicketAsync(_ =>
            {
                steamAttempt++;
                Console.Write(steamAttempt == 1
                    ? "steamTicketHex (hidden): "
                    : "Acquire a FRESH Steam ticket and paste steamTicketHex: ");
                var ticketHex = ReadSecret();
                if (ticketHex.Length == 0)
                {
                    throw new LoginCanceledException();
                }
                return Task.FromResult(new DirectIssueSteamTicketRequest
                {
                    ApplicationAnchor = anchor,
                    SteamTicketHex = ticketHex,
                    SteamAppId = appId,
                });
            });
            break;
        }

        case "access-key":
        case "accesskey":
        {
            Console.Write("accessKeyIdentifier (acs_k_<UUID v4>): ");
            var keyId = (Console.ReadLine() ?? string.Empty).Trim();

            Console.Write("accessKeySecret (acs_t_<64 hex chars>, hidden): ");
            var keySecret = ReadSecret();
            if (keyId.Length == 0 || keySecret.Length == 0)
            {
                Console.Error.WriteLine("Both accessKeyIdentifier and accessKeySecret are required.");
                return 1;
            }

            Console.WriteLine();
            Console.WriteLine("Calling /direct-issue/access-key ...");

            login = await authenticator.AuthenticateAccessKeyAsync(new DirectIssueAccessKeyRequest
            {
                ApplicationAnchor = anchor,
                AccessKeyIdentifier = keyId,
                AccessKeySecret = keySecret,
            });
            break;
        }

        default:
            Console.Error.WriteLine($"Unknown auth method: \"{method}\". Use \"steam-ticket\" or \"access-key\".");
            return 1;
    }
}
catch (LoginCanceledException)
{
    Console.Error.WriteLine("Login canceled.");
    return 1;
}
catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException)
{
    Console.Error.WriteLine("Could not reach the sign-in service. Check your connection and try again.");
    return 2;
}
catch (NativeApiException ex)
{
    Console.Error.WriteLine($"Native API rejected the request: {(int)ex.StatusCode} {ex.Reason ?? "(no reason)"}");
    if (ex.IsLegalAgreementRequired && ex.Body?.TermsUrl is { } termsUrl)
    {
        Console.Error.WriteLine($"Basic Terms: {termsUrl}");
        Console.Error.WriteLine("Complete a browser sign-in to accept the terms, then try again.");
    }
    else if (ex.Reason == NativeReason.LegalAgreementRevisionMismatch)
    {
        Console.Error.WriteLine("The terms changed. Run the login again to review the current version.");
    }
    return 2;
}
catch (System.Text.Json.JsonException)
{
    Console.Error.WriteLine("The server returned an invalid login response. Sign in again.");
    return 2;
}
catch (ErrandPollTimeoutException)
{
    Console.Error.WriteLine("Timed out waiting for the browser errand to complete. Re-run and finish the browser step.");
    return 2;
}

var accessToken = login.AccessToken;
var refreshToken = login.RefreshToken;

Console.WriteLine();
Console.WriteLine("Optional: paste the application's PEM public key to verify");
Console.WriteLine($"the access token (end with the literal line \"{PemEndLine}\"),");
Console.WriteLine("or press Enter to skip verification.");

string? publicKeyPem = null;
var firstLine = Console.ReadLine();
if (!string.IsNullOrEmpty(firstLine))
{
    var pemLines = new List<string> { firstLine };
    while (firstLine!.Trim() != PemEndLine)
    {
        firstLine = Console.ReadLine();
        if (firstLine is null) break;
        pemLines.Add(firstLine);
    }
    publicKeyPem = string.Join('\n', pemLines) + "\n";
}

JwtToken<AccessTokenBody> parsed;
if (publicKeyPem is not null)
{
    var verifier = new TokenVerifier((_, _, _) => Task.FromResult(publicKeyPem));
    try
    {
        parsed = await verifier.VerifyAccessTokenAsync(accessToken);
        Console.WriteLine("Login successful. Signature verified.");
    }
    catch (TokenException ex)
    {
        Console.Error.WriteLine($"Token verification failed: {ex.Code} — {ex.Message}");
        return 3;
    }
}
else
{
    parsed = TokenParser.ParseAccessToken(accessToken);
    Console.WriteLine("Signed in without signature verification. No public key was provided.");
}

Console.WriteLine($"  subject:           {parsed.Body.Subject}");

PrintClaims(login.Claims);

// Demonstrate refresh-token rotation. The SessionClient does not need
// clientAuth here — /refresh and /logout authorize themselves with the
// refresh token. InMemoryTokenStore is fine for a short-lived CLI; a
// real game would persist the pair to disk (encrypted) so the user
// stays logged in across launches.
Console.WriteLine();
Console.WriteLine("Seeding RotatingSessionClient and calling /refresh ...");

var sessionClient = new SessionClient(SessionBaseUrl);
var rotating = new RotatingSessionClient(sessionClient, new InMemoryTokenStore());
await rotating.SeedAsync(new TokenPair { AccessToken = accessToken, RefreshToken = refreshToken });

var exitCode = 0;
try
{
    var rotatedAccessToken = await rotating.RefreshAsync();
    Console.WriteLine($"✓ Rotated. accessToken changed={!string.Equals(rotatedAccessToken, accessToken, StringComparison.Ordinal)}");
}
catch (SessionApiException ex)
{
    Console.Error.WriteLine($"Refresh failed: {(int)ex.StatusCode} {ex.Reason ?? "(no reason)"}");
    return 4;
}
catch (System.Text.Json.JsonException)
{
    Console.Error.WriteLine("Invalid refresh response. Sign in again.");
    exitCode = 4;
}
catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException)
{
    Console.Error.WriteLine("Refresh could not be confirmed. Sign in again.");
    exitCode = 4;
}

Console.WriteLine();
Console.WriteLine("Calling /logout ...");
try
{
    await rotating.LogoutAsync();
    Console.WriteLine("✓ Signed out locally. Revocation requested.");
}
catch (Exception ex) when (ex is SessionApiException or System.Text.Json.JsonException or HttpRequestException or OperationCanceledException)
{
    Console.Error.WriteLine("Signed out locally. Remote revocation could not be confirmed.");
    return exitCode == 0 ? 5 : exitCode;
}

return exitCode;

static void PrintClaims(Sudomimus.Native.ClaimsStateView claims)
{
    Console.WriteLine("  claims:");
    PrintClaim("email", claims.Email);
    PrintClaim("firstName", claims.FirstName);
    PrintClaim("lastName", claims.LastName);
    PrintClaim("avatar", claims.Avatar);
    PrintClaim("avatarAnimation", claims.AvatarAnimation);

    static void PrintClaim(string name, Sudomimus.Native.ClaimRequirementStateView claim)
        => Console.WriteLine($"    {name,-16} requirement={claim.Requirement,-18} state={claim.State}");
}

static Task<string?> ConfirmSteamTerms(
    NativeLegalAgreementChallenge challenge,
    CancellationToken cancellationToken)
{
    cancellationToken.ThrowIfCancellationRequested();
    Console.Write("Terms language (en-US / zh-CN, Enter to cancel): ");
    var locale = Console.ReadLine()?.Trim();
    if (locale is null || !challenge.Locales.TryGetValue(locale, out var snapshot))
    {
        throw new LoginCanceledException();
    }

    Console.WriteLine(SteamTermsText.Render(snapshot));
    Console.Write("Type ACCEPT to confirm these Basic Terms: ");
    if (Console.ReadLine() != "ACCEPT")
    {
        throw new LoginCanceledException();
    }
    return Task.FromResult<string?>(locale);
}

static string ReadSecret()
{
    if (Console.IsInputRedirected)
    {
        return Console.ReadLine()?.Trim() ?? "";
    }

    var input = new System.Text.StringBuilder();
    while (true)
    {
        var key = Console.ReadKey(intercept: true);
        if (key.Key == ConsoleKey.Enter)
        {
            Console.WriteLine();
            return input.ToString().Trim();
        }
        if (key.Key == ConsoleKey.Backspace && input.Length > 0)
        {
            input.Length--;
        }
        else if (!char.IsControl(key.KeyChar))
        {
            input.Append(key.KeyChar);
        }
    }
}

static Task OpenBrowser(Uri uri, CancellationToken cancellationToken)
{
    try
    {
        Process.Start(new ProcessStartInfo
        {
            FileName = uri.ToString(),
            UseShellExecute = true,
        });
    }
    catch (Exception ex)
    {
        Console.Error.WriteLine($"  Could not open a browser automatically ({ex.Message}). Open this URL manually:");
        Console.Error.WriteLine($"    {uri}");
    }

    return Task.CompletedTask;
}

sealed class LoginCanceledException : OperationCanceledException { }
