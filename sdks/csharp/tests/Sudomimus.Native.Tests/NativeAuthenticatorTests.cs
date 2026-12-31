using System.Net;
using System.Text.Json;
using Sudomimus.Native;
using Xunit;

namespace Sudomimus.Native.Tests;

public class NativeAuthenticatorTests
{
    private const string ErrandKey = "ernd_courier-route-abcdef012345-seal";
    private const string ErrandUrl = "https://via.sudomimus.com/errand?key=ernd_courier-route-abcdef012345-seal";
    private const string ValidAccessKeyIdentifier = "acs_k_01890c5e-1234-4abc-9def-0123456789ab";
    private static readonly string ValidAccessKeySecret = "acs_t_" + new string('a', 64);

    private const string Gate403 = """
        {
            "reason": "ClaimConsentRequired",
            "claims": {
                "email": { "requirement": "REQUIRED", "state": "UNKNOWN" },
                "firstName": { "requirement": "OFF", "state": "UNKNOWN" },
                "lastName": { "requirement": "OFF", "state": "UNKNOWN" },
                "avatar": { "requirement": "OFF", "state": "UNKNOWN" },
                "avatarAnimation": { "requirement": "OFF", "state": "UNKNOWN" }
            },
            "errand": {
                "errandKey": "ernd_courier-route-abcdef012345-seal",
                "url": "https://via.sudomimus.com/errand?key=ernd_courier-route-abcdef012345-seal",
                "expiresAt": "2026-06-10T12:30:00.000Z"
            }
        }
        """;

    private const string Success200 = """
        {
            "applicationAnchor": "anchor-1",
            "accessToken": "a-jwt",
            "refreshToken": "r-jwt",
            "claims": {
                "email": { "requirement": "REQUIRED", "state": "GRANTED" },
                "firstName": { "requirement": "OFF", "state": "UNKNOWN" },
                "lastName": { "requirement": "OFF", "state": "UNKNOWN" },
                "avatar": { "requirement": "OFF", "state": "UNKNOWN" },
                "avatarAnimation": { "requirement": "OFF", "state": "UNKNOWN" }
            }
        }
        """;

    [Fact]
    public async Task AuthenticateAsync_Succeeds_WithoutErrand_DoesNotOpenBrowser()
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.OK, Success200);
        using var http = new HttpClient(handler);
        var (auth, opened) = NewAuth(http);

        var result = await auth.AuthenticateAccessKeyAsync(Req());

        Assert.Equal("a-jwt", result.AccessToken);
        Assert.Equal("r-jwt", result.RefreshToken);
        Assert.Equal(ClaimGrantState.Granted, result.Claims.Email.State);
        Assert.Empty(opened);
        Assert.Single(handler.Requests);
    }

    [Fact]
    public async Task AuthenticateAsync_RecoversViaErrand_OpensPollsAndRetries()
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.Forbidden, Gate403);
        handler.Enqueue(HttpStatusCode.OK, """{ "status": "COMPLETED" }""");
        handler.Enqueue(HttpStatusCode.OK, Success200);
        using var http = new HttpClient(handler);
        var phases = new List<ErrandPhase>();
        var (auth, opened) = NewAuth(http, progress: new Progress<ErrandProgress>(p => phases.Add(p.Phase)));

        var result = await auth.AuthenticateAccessKeyAsync(Req());

        Assert.Equal("a-jwt", result.AccessToken);

        Assert.Equal(ErrandUrl, Assert.Single(opened).ToString());

        Assert.Equal(3, handler.Requests.Count);
        Assert.Equal(HttpMethod.Post, handler.Requests[0].Method);
        Assert.Equal(HttpMethod.Get, handler.Requests[1].Method);
        Assert.Equal(
            $"https://native.example.com/errand/{ErrandKey}/status",
            handler.Requests[1].RequestUri!.ToString());
        Assert.Equal(HttpMethod.Post, handler.Requests[2].Method);
    }

    [Fact]
    public async Task TryAuthenticateAsync_OpensBrowser_ReturnsErrandRequired_DoesNotPoll()
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.Forbidden, Gate403);
        using var http = new HttpClient(handler);
        var (auth, opened) = NewAuth(http);

        var outcome = await auth.TryAuthenticateAccessKeyAsync(Req());

        var errandRequired = Assert.IsType<DirectIssueOutcome.ErrandRequired>(outcome);
        Assert.Equal(ErrandKey, errandRequired.Errand.ErrandKey);
        Assert.Equal(NativeReason.ClaimConsentRequired, errandRequired.Reason);
        Assert.Equal(ClaimRequirement.Required, errandRequired.Claims.Email.Requirement);

        Assert.Equal(ErrandUrl, Assert.Single(opened).ToString());
        Assert.Single(handler.Requests);
    }

    [Fact]
    public async Task TryAuthenticateAsync_SecondCall_AfterUserFinishes_Authenticates()
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.Forbidden, Gate403);
        handler.Enqueue(HttpStatusCode.OK, Success200);
        using var http = new HttpClient(handler);
        var (auth, opened) = NewAuth(http);

        var first = await auth.TryAuthenticateAccessKeyAsync(Req());
        Assert.IsType<DirectIssueOutcome.ErrandRequired>(first);

        var second = await auth.TryAuthenticateAccessKeyAsync(Req());

        var authenticated = Assert.IsType<DirectIssueOutcome.Authenticated>(second);
        Assert.Equal("a-jwt", authenticated.Result.AccessToken);
        Assert.Single(opened);
    }

    [Theory]
    [InlineData(HttpStatusCode.Forbidden, "claims")]
    [InlineData(HttpStatusCode.Forbidden, "errand")]
    [InlineData(HttpStatusCode.Unauthorized, null)]
    public async Task TryAuthenticateAsync_RejectsInvalidHandoff(HttpStatusCode status, string? omit)
    {
        var body = System.Text.Json.Nodes.JsonNode.Parse(Gate403)!.AsObject();
        if (omit is not null) body.Remove(omit);
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(status, body.ToJsonString());
        using var http = new HttpClient(handler);
        var (auth, opened) = NewAuth(http);

        var error = await Assert.ThrowsAsync<NativeApiException>(() => auth.TryAuthenticateAccessKeyAsync(Req()));

        Assert.Equal(status, error.StatusCode);
        Assert.Equal(NativeReason.ClaimConsentRequired, error.Reason);
        Assert.False(error.IsClaimGate);
        Assert.Empty(opened);
        Assert.Single(handler.Requests);
    }

    [Theory]
    [InlineData("errandKey", "")]
    [InlineData("errandKey", "  ")]
    [InlineData("url", null)]
    [InlineData("url", "")]
    [InlineData("url", "not a url")]
    [InlineData("url", "/errand")]
    [InlineData("url", "file:///example")]
    public async Task InvalidErrandFields_KeepApiErrorWithoutOpeningOrPolling(string field, string? value)
    {
        var body = System.Text.Json.Nodes.JsonNode.Parse(Gate403)!;
        body["errand"]![field] = value;
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.Forbidden, body.ToJsonString());
        handler.Enqueue(HttpStatusCode.Forbidden, body.ToJsonString());
        using var http = new HttpClient(handler);
        var (auth, opened) = NewAuth(http);

        var automatic = await Assert.ThrowsAsync<NativeApiException>(() => auth.AuthenticateAccessKeyAsync(Req()));
        var manual = await Assert.ThrowsAsync<NativeApiException>(() => auth.TryAuthenticateAccessKeyAsync(Req()));

        foreach (var error in new[] { automatic, manual })
        {
            Assert.Equal(HttpStatusCode.Forbidden, error.StatusCode);
            Assert.Equal(NativeReason.ClaimConsentRequired, error.Reason);
            Assert.False(error.IsClaimGate);
        }
        Assert.Empty(opened);
        Assert.Equal(2, handler.Requests.Count);
    }

    [Fact]
    public async Task AuthenticateAsync_NonClaimGate_Bubbles_DoesNotOpenBrowser()
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.Forbidden, """{ "reason": "Layer1Denied" }""");
        using var http = new HttpClient(handler);
        var (auth, opened) = NewAuth(http);

        var ex = await Assert.ThrowsAsync<NativeApiException>(() => auth.AuthenticateAccessKeyAsync(Req()));

        Assert.Equal(NativeReason.Layer1Denied, ex.Reason);
        Assert.False(ex.IsClaimGate);
        Assert.Empty(opened);
    }

    [Fact]
    public async Task AuthenticateAsync_ExhaustsRounds_Throws()
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.Forbidden, Gate403);
        handler.Enqueue(HttpStatusCode.OK, """{ "status": "COMPLETED" }""");
        handler.Enqueue(HttpStatusCode.Forbidden, Gate403);
        using var http = new HttpClient(handler);
        var (auth, opened) = NewAuth(http, maxRounds: 1);

        var ex = await Assert.ThrowsAsync<NativeApiException>(() => auth.AuthenticateAccessKeyAsync(Req()));

        Assert.True(ex.IsClaimGate);
        Assert.Single(opened);
    }

    [Fact]
    public void Constructor_RejectsNegativePollInterval()
    {
        using var http = new HttpClient(new FakeHttpMessageHandler());
        Assert.Throws<ArgumentOutOfRangeException>(() => NewAuth(http, pollInterval: TimeSpan.FromSeconds(-2)));
    }

    [Theory]
    [InlineData(1)]
    [InlineData(60000)]
    [InlineData(Timeout.Infinite)]
    public async Task AuthenticateAsync_PollTimeout_Throws(int intervalMilliseconds)
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.Forbidden, Gate403);
        handler.Enqueue(HttpStatusCode.OK, """{ "status": "PENDING" }""");
        using var http = new HttpClient(handler);

        var baseTime = new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero);
        var calls = 0;
        var (auth, opened) = NewAuth(
            http,
            pollTimeout: TimeSpan.FromMilliseconds(20),
            pollInterval: TimeSpan.FromMilliseconds(intervalMilliseconds),
            clock: () => calls++ < 3 ? baseTime : baseTime.AddMinutes(1));

        var ex = await Assert.ThrowsAsync<ErrandPollTimeoutException>(() => auth.AuthenticateAccessKeyAsync(Req()).WaitAsync(TimeSpan.FromSeconds(5)));

        Assert.Equal(ErrandKey, ex.Errand.ErrandKey);
        Assert.Single(opened);
        Assert.Equal(new[] { HttpMethod.Post, HttpMethod.Get }, handler.Requests.Select(request => request.Method));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task AuthenticateSteamTicketAsync_RetriesOnlyAfterConfirmation(bool accepted)
    {
        using var fixture = JsonDocument.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "native-terms.json")));
        var challenge = fixture.RootElement.GetProperty("steamChallenge");
        var hash = challenge.GetProperty("agreement").GetProperty("locales").GetProperty("zh-CN")
            .GetProperty("contentSha256").GetString();
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.Forbidden, challenge.GetRawText());
        handler.Enqueue(HttpStatusCode.OK, Success200);
        using var http = new HttpClient(handler);
        var auth = new NativeAuthenticator(new NativeClient("https://native.example.com", http), new()
        {
            OpenUrl = (_, _) => throw new InvalidOperationException("Expected in-app confirmation."),
            ConfirmSteamTerms = (agreement, _) =>
            {
                Assert.Single(handler.Requests);
                var section = Assert.Single(agreement.Locales["zh-CN"].Document.Sections);
                Assert.Equal("Reference", section.Link?.Label);
                Assert.Equal("https://example.test/cell", Assert.Single(Assert.Single(section.Table!.Rows)).Url);
                return Task.FromResult<string?>(accepted ? "zh-CN" : null);
            },
        });
        int ticketRequests = 0;
        var login = auth.AuthenticateSteamTicketAsync(_ => Task.FromResult(new DirectIssueSteamTicketRequest
        {
            ApplicationAnchor = "anchor-1",
            SteamAppId = 480,
            SteamTicketHex = ++ticketRequests == 1 ? "abcd" : "ef01",
        }));

        if (!accepted)
        {
            var refusal = await Assert.ThrowsAsync<NativeApiException>(() => login);
            Assert.True(refusal.IsLegalAgreementRequired);
            Assert.Single(handler.Requests);
            Assert.Equal(1, ticketRequests);
            return;
        }

        Assert.Equal("a-jwt", (await login).AccessToken);
        Assert.Equal(2, handler.Requests.Count);
        using var initial = JsonDocument.Parse(handler.Requests[0].Body!);
        Assert.False(initial.RootElement.TryGetProperty("agreementAcceptance", out _));
        using var retry = JsonDocument.Parse(handler.Requests[1].Body!);
        Assert.Equal("ef01", retry.RootElement.GetProperty("steamTicketHex").GetString());
        var acceptance = retry.RootElement.GetProperty("agreementAcceptance");
        Assert.Equal(2, acceptance.GetProperty("revision").GetInt32());
        Assert.Equal("zh-CN", acceptance.GetProperty("locale").GetString());
        Assert.Equal(hash, acceptance.GetProperty("contentSha256").GetString());
        Assert.True(acceptance.GetProperty("confirmed").GetBoolean());
    }

    private static DirectIssueAccessKeyRequest Req() => new()
    {
        ApplicationAnchor = "anchor-1",
        AccessKeyIdentifier = ValidAccessKeyIdentifier,
        AccessKeySecret = ValidAccessKeySecret,
    };

    private static (NativeAuthenticator Auth, List<Uri> Opened) NewAuth(
        HttpClient http,
        int maxRounds = 2,
        TimeSpan? pollTimeout = null,
        TimeSpan? pollInterval = null,
        Func<DateTimeOffset>? clock = null,
        IProgress<ErrandProgress>? progress = null)
    {
        var client = new NativeClient("https://native.example.com", http);
        var opened = new List<Uri>();
        var options = new NativeAuthenticatorOptions
        {
            OpenUrl = (uri, _) =>
            {
                opened.Add(uri);
                return Task.CompletedTask;
            },
            PollInterval = pollInterval ?? TimeSpan.FromMilliseconds(1),
            PollTimeout = pollTimeout ?? TimeSpan.FromMinutes(30),
            MaxErrandRounds = maxRounds,
            Clock = clock ?? (() => DateTimeOffset.UtcNow),
            Progress = progress,
        };
        return (new NativeAuthenticator(client, options), opened);
    }
}
