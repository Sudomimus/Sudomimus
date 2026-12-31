// Sudomimus Native — Godot example.
//
// Drives the two Sudomimus Native direct-issue flows from a Godot 4 scene:
//
//   * Steam tab        — get a ticket from GodotSteam (identity =
//                        "sudomimus"), POST it to /direct-issue/steam-ticket.
//   * Access Key tab   — exchange a credential (identifier + secret) for
//                        tokens via /direct-issue/access-key. Included so
//                        SDK consumers can exercise the path; production
//                        games should not embed long-lived secrets.
//
// Both paths parse the returned access token with Sudomimus.Token (without
// signature verification — see README), show the resulting user, and seed
// a RotatingSessionClient + InMemoryTokenStore from the returned pair so
// the "Refresh token" and "Logout" buttons can demonstrate the OAuth 2.1
// strict-rotation primitives. A real game would persist the pair to disk
// (encrypted) instead of an InMemoryTokenStore so the player stays logged
// in across launches.

using Godot;
using Sudomimus.Examples;
using Sudomimus.Native;
using Sudomimus.Session;
using Sudomimus.Token;

namespace Sudomimus.Examples.Godot;

public partial class LoginNode : Control
{
    // App ID 480 is Steam's public test app (Spacewar). Replace with your
    // real App ID when wiring up against a production Sudomimus app.
    private const long SteamAppId = 480;
    private const int SteamResultOk = 1;

    private const string SessionBaseUrl = "https://session-api.sudomimus.com";

    private LineEdit _anchorInput = null!;
    private Button _steamLoginButton = null!;
    private LineEdit _accessKeyIdInput = null!;
    private LineEdit _accessKeySecretInput = null!;
    private Button _accessKeyLoginButton = null!;
    private Label _statusLabel = null!;
    private Label _resultLabel = null!;
    private Button _refreshButton = null!;
    private Button _logoutButton = null!;
    private Node _steam = null!;

    private bool _busy;
    private bool _refreshUncertain;
    private uint _pendingTicketHandle;
    private string _pendingSteamAnchor = "";
    private SteamAgreementAcceptance? _pendingSteamAcceptance;
    private RotatingSessionClient? _rotating;

    private NativeClient _native = null!;
    private NativeAuthenticator _authenticator = null!;

    public override void _Ready()
    {
        var form = GetNode<VBoxContainer>("Center/VBox");
        void FitForm() => form.CustomMinimumSize = new Vector2(Math.Clamp(Size.X - 32, 0, 520), 0);
        Resized += FitForm;
        FitForm();

        _anchorInput = form.GetNode<LineEdit>("AnchorInput");
        _steamLoginButton = form.GetNode<Button>("Tabs/Steam/SteamLoginButton");
        _accessKeyIdInput = form.GetNode<LineEdit>("Tabs/AccessKey/AccessKeyIdInput");
        _accessKeySecretInput = form.GetNode<LineEdit>("Tabs/AccessKey/AccessKeySecretInput");
        _accessKeyLoginButton = form.GetNode<Button>("Tabs/AccessKey/AccessKeyLoginButton");
        _statusLabel = form.GetNode<Label>("StatusLabel");
        _resultLabel = form.GetNode<Label>("ResultLabel");
        _refreshButton = form.GetNode<Button>("SessionButtons/RefreshButton");
        _logoutButton = form.GetNode<Button>("SessionButtons/LogoutButton");

        _steam = GetNode("/root/Steam");

        _steamLoginButton.Pressed += OnSteamLoginPressed;
        _accessKeyLoginButton.Pressed += OnAccessKeyLoginPressed;
        _refreshButton.Pressed += OnRefreshPressed;
        _logoutButton.Pressed += OnLogoutPressed;
        _steam.Connect("get_ticket_for_web_api_response", new Callable(this, nameof(OnTicketReady)));

        _native = new NativeClient();
        _authenticator = new NativeAuthenticator(_native, new NativeAuthenticatorOptions
        {
            // Open the errand URL in the player's default browser. OS.ShellOpen
            // is the host-specific opener the SDK deliberately cannot assume.
            OpenUrl = (uri, _) =>
            {
                OS.ShellOpen(uri.ToString());
                return Task.CompletedTask;
            },
            // The progress callback may run outside the main thread.
            // SetDeferred queues the label change so the scene tree
            // receives it on the main thread.
            Progress = new Progress<ErrandProgress>(p =>
                _statusLabel.SetDeferred("text", ErrandStatusText(p.Phase))),
        });

        SetBusy(false);
        _steam.Call("steamInit");
    }

    private void SetBusy(bool busy)
    {
        _busy = busy;
        _steamLoginButton.Disabled = busy;
        _accessKeyLoginButton.Disabled = busy;
        _refreshButton.Disabled = busy || _refreshUncertain || _rotating is null;
        _logoutButton.Disabled = busy || _rotating is null;
    }

    private void OnSteamLoginPressed()
    {
        if (_busy)
        {
            return;
        }

        var anchor = _anchorInput.Text.Trim();
        if (string.IsNullOrEmpty(anchor))
        {
            _statusLabel.Text = "Application anchor is required.";
            _anchorInput.GrabFocus();
            return;
        }

        RequestSteamTicket(anchor);
    }

    private void RequestSteamTicket(string anchor, SteamAgreementAcceptance? acceptance = null)
    {
        _pendingSteamAnchor = anchor;
        _pendingSteamAcceptance = acceptance;
        SetBusy(true);
        _statusLabel.Text = "Requesting Steam ticket...";

        var result = _steam.Call("getAuthTicketForWebApi", NativeConstants.SteamTicketIdentity);
        _pendingTicketHandle = result.AsUInt32();
        if (_pendingTicketHandle == 0)
        {
            _pendingSteamAcceptance = null;
            _statusLabel.Text = "Steam could not start the ticket request.";
            SetBusy(false);
        }
    }

    // Signature comes from GodotSteam's get_ticket_for_web_api_response
    // signal: (auth_ticket, result, ticket_size, ticket_buffer_string).
    // Some GodotSteam versions emit the buffer as a hex string already;
    // others as raw bytes. We accept a Variant and normalize.
    private async void OnTicketReady(uint authTicket, int result, uint ticketSize, Variant ticketBuffer)
    {
        if (_pendingTicketHandle == 0 || authTicket != _pendingTicketHandle)
        {
            return;
        }

        _pendingTicketHandle = 0;
        var anchor = _pendingSteamAnchor;
        var acceptance = _pendingSteamAcceptance;
        var awaitingTerms = false;
        _pendingSteamAcceptance = null;
        try
        {
            if (result != SteamResultOk)
            {
                _statusLabel.Text = $"Steam refused to issue a ticket (result={result}).";
                return;
            }

            var ticketHex = NormalizeTicketHex(ticketBuffer);
            _statusLabel.Text = "Calling /direct-issue/steam-ticket...";

            // Manual mode: one attempt with this freshly-acquired ticket. On a
            // claim gate the SDK opens the errand in the browser and hands it
            // back — a Steam ticket is single-use, so the natural retry is for
            // the player to finish in the browser and click Login with Steam
            // again (which acquires a fresh ticket).
            var outcome = await _authenticator.TryAuthenticateSteamTicketAsync(_ => Task.FromResult(
                new DirectIssueSteamTicketRequest
                {
                    ApplicationAnchor = anchor,
                    SteamTicketHex = ticketHex,
                    SteamAppId = SteamAppId,
                    AgreementAcceptance = acceptance,
                }));

            switch (outcome)
            {
                case DirectIssueOutcome.Authenticated authenticated:
                    await OnLoginSucceeded(authenticated.Result);
                    break;
                case DirectIssueOutcome.ErrandRequired:
                    _statusLabel.Text = "Finish setup in your browser, then click Login with Steam again.";
                    break;
            }
        }
        catch (NativeApiException ex) when (ex.IsLegalAgreementRequired && ex.Body?.Agreement is { } agreement)
        {
            awaitingTerms = ShowSteamTerms(anchor, agreement);
        }
        catch (NativeApiException ex) when (ex.Reason == NativeReason.LegalAgreementRevisionMismatch)
        {
            _statusLabel.Text = "The terms changed. Click Login with Steam to review the current version.";
        }
        catch (System.Text.Json.JsonException)
        {
            _statusLabel.Text = "The server returned an invalid response. Try signing in again.";
        }
        catch (NativeApiException ex)
        {
            _statusLabel.Text = $"Native API error: {(int)ex.StatusCode} {ex.Reason ?? "(no reason)"}";
        }
        finally
        {
            _steam.Call("cancelAuthTicket", authTicket);
            if (!awaitingTerms)
            {
                SetBusy(false);
            }
        }
    }

    private bool ShowSteamTerms(string anchor, NativeLegalAgreementChallenge agreement)
    {
        var locale = OS.GetLocaleLanguage() == "zh" ? "zh-CN" : "en-US";
        if (!agreement.Locales.TryGetValue(locale, out var snapshot))
        {
            _statusLabel.Text = "Could not load the current terms. Try signing in again.";
            return false;
        }
        var dialog = new ConfirmationDialog
        {
            Title = snapshot.Document.Title,
            OkButtonText = locale == "zh-CN" ? "同意并继续" : "Accept and continue",
            CancelButtonText = locale == "zh-CN" ? "取消" : "Cancel",
            Exclusive = true,
        };
        dialog.AddChild(new TextEdit
        {
            Text = SteamTermsText.Render(snapshot),
            Editable = false,
            WrapMode = TextEdit.LineWrappingMode.Boundary,
        });
        AddChild(dialog);
        dialog.Confirmed += () =>
        {
            dialog.QueueFree();
            RequestSteamTicket(anchor, new SteamAgreementAcceptance
            {
                Revision = agreement.RequiredRevision,
                Locale = locale,
                ContentSha256 = snapshot.ContentSha256,
                Confirmed = true,
            });
        };
        dialog.Canceled += () =>
        {
            dialog.QueueFree();
            SetBusy(false);
            _statusLabel.Text = "Steam login canceled.";
            _steamLoginButton.GrabFocus();
        };
        _statusLabel.Text = "Review the current Basic Terms.";
        dialog.PopupCenteredClamped(new Vector2I(600, 400), 0.9f);
        return true;
    }

    private async void OnAccessKeyLoginPressed()
    {
        if (_busy)
        {
            return;
        }

        var anchor = _anchorInput.Text.Trim();
        var keyId = _accessKeyIdInput.Text.Trim();
        var keySecret = _accessKeySecretInput.Text.Trim();

        var missing = anchor.Length == 0 ? _anchorInput
            : keyId.Length == 0 ? _accessKeyIdInput
            : keySecret.Length == 0 ? _accessKeySecretInput : null;
        if (missing is not null)
        {
            _statusLabel.Text = "Enter the application anchor, key identifier and secret.";
            missing.GrabFocus();
            return;
        }

        SetBusy(true);
        _statusLabel.Text = "Calling /direct-issue/access-key...";

        try
        {
            // Automatic mode: an access-key credential is reusable, so the SDK
            // can open the errand in the browser, poll, and retry on its own —
            // the Progress hook drives the status label while the player
            // completes the browser step.
            var login = await _authenticator.AuthenticateAccessKeyAsync(new DirectIssueAccessKeyRequest
            {
                ApplicationAnchor = anchor,
                AccessKeyIdentifier = keyId,
                AccessKeySecret = keySecret,
            });
            await OnLoginSucceeded(login);
        }
        catch (NativeApiException ex) when (ex.IsLegalAgreementRequired && ex.Body?.TermsUrl is { } termsUrl)
        {
            _statusLabel.Text = $"Complete a browser sign-in to accept the Basic Terms, then try again.\n{termsUrl}";
        }
        catch (System.Text.Json.JsonException)
        {
            _statusLabel.Text = "The server returned an invalid response. Try signing in again.";
        }
        catch (NativeApiException ex)
        {
            _statusLabel.Text = $"Native API error: {(int)ex.StatusCode} {ex.Reason ?? "(no reason)"}";
        }
        catch (ErrandPollTimeoutException)
        {
            _statusLabel.Text = "Timed out waiting for browser setup. Try again.";
        }
        finally
        {
            SetBusy(false);
        }
    }

    private async void OnRefreshPressed()
    {
        if (_busy || _refreshUncertain || _rotating is null)
        {
            return;
        }

        SetBusy(true);
        _statusLabel.Text = "Calling /refresh...";

        try
        {
            var rotatedAccessToken = await _rotating.RefreshAsync();
            DisplayLoggedInUser(rotatedAccessToken);
            _statusLabel.Text = "✓ Refresh rotated the pair.";
        }
        catch (SessionApiException ex)
        {
            // This demo asks the player to sign in again after any refresh rejection.
            _statusLabel.Text = $"Refresh rejected: {(int)ex.StatusCode} {ex.Reason ?? "(no reason)"} — please log in again.";
            _resultLabel.Text = "";
            _rotating = null;
        }
        catch (Exception ex) when (ex is System.Text.Json.JsonException or HttpRequestException or OperationCanceledException)
        {
            _refreshUncertain = true;
            _resultLabel.Text = "";
            _statusLabel.Text = "Refresh could not be confirmed. Log out or sign in again.";
        }
        finally
        {
            SetBusy(false);
        }
    }

    private async void OnLogoutPressed()
    {
        if (_busy || _rotating is null)
        {
            return;
        }

        SetBusy(true);
        _statusLabel.Text = "Calling /logout...";

        try
        {
            await _rotating.LogoutAsync();
            _statusLabel.Text = "✓ Signed out locally. Revocation requested.";
        }
        catch (SessionApiException ex)
        {
            _statusLabel.Text = $"Logout server-side failed ({(int)ex.StatusCode} {ex.Reason ?? "(no reason)"}); store cleared locally.";
        }
        catch (Exception ex) when (ex is System.Text.Json.JsonException or HttpRequestException or OperationCanceledException)
        {
            _statusLabel.Text = "Signed out locally. Remote revocation could not be confirmed.";
        }
        finally
        {
            _resultLabel.Text = "";
            _rotating = null;
            SetBusy(false);
        }
    }

    private async Task OnLoginSucceeded(DirectIssueResult login)
    {
        DisplayLoggedInUser(login.AccessToken, login.Claims);

        // /refresh and /logout do not need clientAuth — the refresh token
        // authorizes both. One SessionClient + RotatingSessionClient per
        // session is the natural shape here.
        var session = new SessionClient(SessionBaseUrl);
        _rotating = new RotatingSessionClient(session, new InMemoryTokenStore());
        await _rotating.SeedAsync(new TokenPair { AccessToken = login.AccessToken, RefreshToken = login.RefreshToken });
        _refreshUncertain = false;
    }

    private void DisplayLoggedInUser(string accessToken, Sudomimus.Native.ClaimsStateView? claims = null)
    {
        try
        {
            // Demo simplification: decode without verifying the signature.
            // A production game backend that consumes these tokens should
            // verify them with Sudomimus.Token's TokenVerifier.
            var parsed = TokenParser.ParseAccessToken(accessToken);
            _statusLabel.Text = "✓ Login successful.";
            var text = $"subject: {parsed.Body.Subject}";
            if (claims is not null)
            {
                text +=
                    $"\nclaims.email: {claims.Email.Requirement}/{claims.Email.State}" +
                    $"\nclaims.firstName: {claims.FirstName.Requirement}/{claims.FirstName.State}" +
                    $"\nclaims.lastName: {claims.LastName.Requirement}/{claims.LastName.State}" +
                    $"\nclaims.avatar: {claims.Avatar.Requirement}/{claims.Avatar.State}" +
                    $"\nclaims.avatarAnimation: {claims.AvatarAnimation.Requirement}/{claims.AvatarAnimation.State}";
            }
            _resultLabel.Text = text;
        }
        catch (TokenException ex)
        {
            _statusLabel.Text = $"Token parse failed: {ex.Code} — {ex.Message}";
        }
    }

    private static string ErrandStatusText(ErrandPhase phase) => phase switch
    {
        ErrandPhase.Attempting => "Signing in...",
        ErrandPhase.BrowserOpened => "Finish setup in your browser...",
        ErrandPhase.Polling => "Waiting for you to finish in the browser...",
        ErrandPhase.Retrying => "Browser step done — finishing sign-in...",
        ErrandPhase.Expired => "Browser step expired, retrying...",
        ErrandPhase.Succeeded => "✓ Login successful.",
        _ => "Working...",
    };

    private static string NormalizeTicketHex(Variant ticketBuffer)
    {
        if (ticketBuffer.VariantType == Variant.Type.String)
        {
            return ticketBuffer.AsString().ToLowerInvariant();
        }

        var bytes = ticketBuffer.AsByteArray();
        return Convert.ToHexString(bytes).ToLowerInvariant();
    }
}
