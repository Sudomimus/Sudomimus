using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using Xunit;

namespace Sudomimus.Session.Tests;

public class RotatingSessionClientTests
{
    [Fact]
    public async Task GetAccessTokenAsync_ReturnsNullWhenEmpty()
    {
        var wrapper = new RotatingSessionClient(NewClient(new FakeHttpMessageHandler()), new InMemoryTokenStore());

        Assert.Null(await wrapper.GetAccessTokenAsync());
        Assert.Null(await wrapper.GetTokensAsync());
    }

    [Fact]
    public async Task SeedAsync_PersistsInitialPair()
    {
        var wrapper = new RotatingSessionClient(NewClient(new FakeHttpMessageHandler()), new InMemoryTokenStore());

        await wrapper.SeedAsync(new TokenPair { AccessToken = "a1", RefreshToken = "r1" });

        Assert.Equal("a1", await wrapper.GetAccessTokenAsync());
        var tokens = await wrapper.GetTokensAsync();
        Assert.NotNull(tokens);
        Assert.Equal("a1", tokens!.AccessToken);
        Assert.Equal("r1", tokens.RefreshToken);
    }

    [Theory]
    [InlineData(" ", "new-refresh")]
    [InlineData("new-access", "")]
    public async Task SeedAsync_PreservesExistingPairOnBlankInput(string access, string refresh)
    {
        var original = new TokenPair { AccessToken = "a1", RefreshToken = "r1" };
        var store = new InMemoryTokenStore(original);
        var wrapper = new RotatingSessionClient(NewClient(new FakeHttpMessageHandler()), store);

        await Assert.ThrowsAsync<ArgumentException>(() =>
            wrapper.SeedAsync(new TokenPair { AccessToken = access, RefreshToken = refresh }));

        Assert.Equal(original, await store.LoadAsync());
    }

    [Fact]
    public async Task RefreshAsync_RotatesAndPersistsNewPair()
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.OK, RefreshJson("a2", "r2"));
        var store = new InMemoryTokenStore(new TokenPair { AccessToken = "a1", RefreshToken = "r1" });
        var wrapper = new RotatingSessionClient(NewClient(handler), store);

        var next = await wrapper.RefreshAsync();

        Assert.Equal("a2", next);
        var stored = await store.LoadAsync();
        Assert.Equal("a2", stored!.AccessToken);
        Assert.Equal("r2", stored.RefreshToken);

        var sent = JsonDocument.Parse(handler.Requests[0].Body!);
        Assert.Equal("r1", sent.RootElement.GetProperty("refreshToken").GetString());
    }

    [Theory]
    [InlineData("accessToken", "  ")]
    [InlineData("refreshToken", "")]
    [InlineData("refreshToken", null)]
    public async Task RefreshAsync_PreservesPairForLogoutOnInvalidSuccess(string field, string? value)
    {
        var body = JsonNode.Parse(RefreshJson("a2", "r2"))!;
        body[field] = value;
        await AssertInvalidRefreshAsync(body.ToJsonString());
    }

    [Theory]
    [InlineData("null")]
    [InlineData("{")]
    public Task RefreshAsync_RejectsUnusableJson(string body) => AssertInvalidRefreshAsync(body);

    [Theory]
    [InlineData("email", "state")]
    [InlineData("firstName", "requirement")]
    [InlineData("lastName", "state")]
    [InlineData("avatar", "requirement")]
    [InlineData("avatarAnimation", null)]
    public async Task RefreshAsync_RejectsInvalidClaim(string claim, string? field)
    {
        var body = JsonNode.Parse(RefreshJson("a2", "r2"))!;
        var claims = body["claims"]!;
        if (field is null)
            claims[claim] = null;
        else
            claims[claim]![field] = "INVALID";
        await AssertInvalidRefreshAsync(body.ToJsonString());
    }

    private static async Task AssertInvalidRefreshAsync(string body)
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.OK, body);
        handler.Enqueue(HttpStatusCode.OK, """{ "revoked": true }""");
        var store = new CountingStore();
        var wrapper = new RotatingSessionClient(NewClient(handler), store);

        await Assert.ThrowsAsync<JsonException>(() => wrapper.RefreshAsync());
        Assert.Equal(0, store.Saves);
        await wrapper.LogoutAsync();
        Assert.Equal(2, handler.Requests.Count);
        using var logout = JsonDocument.Parse(handler.Requests[1].Body!);
        Assert.Equal("r1", logout.RootElement.GetProperty("refreshToken").GetString());
    }

    [Fact]
    public async Task RefreshAsync_ThrowsWhenStoreIsEmpty()
    {
        var handler = new FakeHttpMessageHandler();
        var wrapper = new RotatingSessionClient(NewClient(handler), new InMemoryTokenStore());

        await Assert.ThrowsAsync<SessionConfigException>(() => wrapper.RefreshAsync());
        Assert.Empty(handler.Requests);
    }

    [Fact]
    public async Task RefreshAsync_CoalescesConcurrentCalls()
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.OK, RefreshJson("a2", "r2"));
        var (started, releaseResponse) = PauseResponse(handler);
        var wrapper = new RotatingSessionClient(
            NewClient(handler),
            new InMemoryTokenStore(new TokenPair { AccessToken = "a1", RefreshToken = "r1" }));

        var t1 = wrapper.RefreshAsync();
        await started.WaitAsync(TimeSpan.FromSeconds(5));

        var t2 = wrapper.RefreshAsync();
        var t3 = wrapper.RefreshAsync();
        releaseResponse.SetResult();

        var results = await Task.WhenAll(t1, t2, t3);

        Assert.All(results, r => Assert.Equal("a2", r));
        Assert.Single(handler.Requests);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task RefreshAsync_CancellationOnlyStopsOneWaiter(bool cancelFirst)
    {
        using var cancellation = new CancellationTokenSource();
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.OK, RefreshJson("a2", "r2"));
        handler.Enqueue(HttpStatusCode.OK, RefreshJson("a3", "r3"));
        var (started, release) = PauseResponse(handler);
        var store = new CountingStore();
        var wrapper = new RotatingSessionClient(NewClient(handler), store);
        var first = wrapper.RefreshAsync(cancelFirst ? cancellation.Token : default);
        await started.WaitAsync(TimeSpan.FromSeconds(5));
        var second = wrapper.RefreshAsync(cancelFirst ? default : cancellation.Token);
        cancellation.Cancel();
        Task<string> late;
        try
        {
            var leaving = cancelFirst ? first : second;
            await Assert.ThrowsAnyAsync<OperationCanceledException>(
                () => leaving.WaitAsync(TimeSpan.FromSeconds(5)));
            late = wrapper.RefreshAsync();
        }
        finally
        {
            release.SetResult();
        }

        Assert.Equal("a2", await (cancelFirst ? second : first));
        Assert.Equal("a2", await late);
        Assert.Single(handler.Requests);
        Assert.Equal(1, store.Saves);
        Assert.Equal(new TokenPair { AccessToken = "a2", RefreshToken = "r2" }, await store.LoadAsync());
        Assert.Equal("a3", await wrapper.RefreshAsync());
        Assert.Equal(2, handler.Requests.Count);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task LogoutAsync_WaitsForPendingRefresh(bool succeeds)
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(succeeds ? HttpStatusCode.OK : HttpStatusCode.ServiceUnavailable,
            succeeds ? RefreshJson("a2", "r2") : """{ "reason": "InternalServerError" }""");
        handler.Enqueue(HttpStatusCode.OK, """{ "revoked": true }""");
        var (started, release) = PauseResponse(handler);
        var store = new CountingStore();
        var wrapper = new RotatingSessionClient(NewClient(handler), store);
        var refresh = wrapper.RefreshAsync();
        await started.WaitAsync(TimeSpan.FromSeconds(5));
        var logout = wrapper.LogoutAsync();
        try
        {
            Assert.Single(handler.Requests);
        }
        finally
        {
            release.SetResult();
        }

        await logout.WaitAsync(TimeSpan.FromSeconds(5));
        if (succeeds)
        {
            Assert.Equal("a2", await refresh);
        }
        else
        {
            await Assert.ThrowsAsync<SessionApiException>(() => refresh);
        }
        Assert.Equal(2, handler.Requests.Count);
        var sent = JsonDocument.Parse(handler.Requests[1].Body!);
        Assert.Equal(succeeds ? "r2" : "r1", sent.RootElement.GetProperty("refreshToken").GetString());
        Assert.Null(await store.LoadAsync());
    }

    [Fact]
    public async Task LogoutAsync_ClearsLocalStateEvenWhenRevocationIsCancelled()
    {
        using var cancellation = new CancellationTokenSource();
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.OK, """{ "revoked": true }""");
        var (started, _) = PauseResponse(handler);
        var store = new CountingStore();
        var wrapper = new RotatingSessionClient(NewClient(handler), store);
        var logout = wrapper.LogoutAsync(cancellation.Token);
        await started.WaitAsync(TimeSpan.FromSeconds(5));
        cancellation.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(
            () => logout.WaitAsync(TimeSpan.FromSeconds(5)));
        Assert.Null(await store.LoadAsync());
    }

    private static (Task Started, TaskCompletionSource Release) PauseResponse(FakeHttpMessageHandler handler)
    {
        var started = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        handler.BeforeRespondAsync = ct =>
        {
            started.TrySetResult();
            return release.Task.WaitAsync(ct);
        };
        return (started.Task, release);
    }

    private sealed class CountingStore : ITokenStore
    {
        private readonly InMemoryTokenStore _store = new(new TokenPair { AccessToken = "a1", RefreshToken = "r1" });

        public int Saves { get; private set; }

        public Task<TokenPair?> LoadAsync(CancellationToken ct = default) => _store.LoadAsync(ct);

        public Task SaveAsync(TokenPair tokens, CancellationToken ct = default)
        {
            ct.ThrowIfCancellationRequested();
            Saves++;
            return _store.SaveAsync(tokens, ct);
        }

        public Task ClearAsync(CancellationToken ct = default)
        {
            ct.ThrowIfCancellationRequested();
            return _store.ClearAsync(ct);
        }
    }

    [Fact]
    public async Task RefreshAsync_ReleasesInFlightSlotOnSuccess()
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.OK, RefreshJson("a2", "r2"));
        handler.Enqueue(HttpStatusCode.OK, RefreshJson("a3", "r3"));
        var wrapper = new RotatingSessionClient(
            NewClient(handler),
            new InMemoryTokenStore(new TokenPair { AccessToken = "a1", RefreshToken = "r1" }));

        await wrapper.RefreshAsync();
        var next = await wrapper.RefreshAsync();

        Assert.Equal("a3", next);
        Assert.Equal(2, handler.Requests.Count);
        var secondSent = JsonDocument.Parse(handler.Requests[1].Body!);
        Assert.Equal("r2", secondSent.RootElement.GetProperty("refreshToken").GetString());
    }

    [Fact]
    public async Task RefreshAsync_ReleasesInFlightSlotOnFailure()
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.Unauthorized, """{ "reason": "RefreshTokenFamilyCompromised" }""");
        handler.Enqueue(HttpStatusCode.OK, RefreshJson("a2", "r2"));
        var wrapper = new RotatingSessionClient(
            NewClient(handler),
            new InMemoryTokenStore(new TokenPair { AccessToken = "a1", RefreshToken = "r1" }));

        await Assert.ThrowsAsync<SessionApiException>(() => wrapper.RefreshAsync());

        var next = await wrapper.RefreshAsync();
        Assert.Equal("a2", next);
    }

    [Fact]
    public async Task RefreshAsync_DoesNotPersistOnFailure()
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.Unauthorized, """{ "reason": "RefreshTokenExpired" }""");
        var store = new InMemoryTokenStore(new TokenPair { AccessToken = "a1", RefreshToken = "r1" });
        var wrapper = new RotatingSessionClient(NewClient(handler), store);

        await Assert.ThrowsAsync<SessionApiException>(() => wrapper.RefreshAsync());

        var stored = await store.LoadAsync();
        Assert.Equal("a1", stored!.AccessToken);
        Assert.Equal("r1", stored.RefreshToken);
    }

    [Fact]
    public async Task LogoutAsync_CallsLogoutAndClearsStore()
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.OK, """{ "revoked": true }""");
        var store = new InMemoryTokenStore(new TokenPair { AccessToken = "a1", RefreshToken = "r1" });
        var wrapper = new RotatingSessionClient(NewClient(handler), store);

        await wrapper.LogoutAsync();

        Assert.Single(handler.Requests);
        Assert.EndsWith("/logout", handler.Requests[0].RequestUri!.AbsolutePath);
        var sent = JsonDocument.Parse(handler.Requests[0].Body!);
        Assert.Equal("r1", sent.RootElement.GetProperty("refreshToken").GetString());
        Assert.Null(await store.LoadAsync());
    }

    [Fact]
    public async Task LogoutAsync_ClearsStoreEvenWhenLogoutFails()
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.InternalServerError, """{ "reason": "InternalError" }""");
        var store = new InMemoryTokenStore(new TokenPair { AccessToken = "a1", RefreshToken = "r1" });
        var wrapper = new RotatingSessionClient(NewClient(handler), store);

        await Assert.ThrowsAsync<SessionApiException>(() => wrapper.LogoutAsync());

        Assert.Null(await store.LoadAsync());
    }

    [Fact]
    public async Task LogoutAsync_NoOpWhenStoreEmpty()
    {
        var handler = new FakeHttpMessageHandler();
        var wrapper = new RotatingSessionClient(NewClient(handler), new InMemoryTokenStore());

        await wrapper.LogoutAsync();

        Assert.Empty(handler.Requests);
    }

    [Fact]
    public void Client_ExposesUnderlyingClient()
    {
        var client = NewClient(new FakeHttpMessageHandler());
        var wrapper = new RotatingSessionClient(client, new InMemoryTokenStore());

        Assert.Same(client, wrapper.Client);
    }

    private static SessionClient NewClient(FakeHttpMessageHandler handler)
    {
        return new SessionClient(new SessionClientOptions
        {
            BaseUrl = "https://session.example.com",
            HttpClient = new HttpClient(handler),
        });
    }

    private static string RefreshJson(string accessToken, string refreshToken) =>
        $$"""
        {
            "accessToken": "{{accessToken}}",
            "refreshToken": "{{refreshToken}}",
            "claims": {
                "email": { "requirement": "OFF", "state": "UNKNOWN" },
                "firstName": { "requirement": "OFF", "state": "UNKNOWN" },
                "lastName": { "requirement": "OFF", "state": "UNKNOWN" },
                "avatar": { "requirement": "OFF", "state": "UNKNOWN" },
                "avatarAnimation": { "requirement": "OFF", "state": "UNKNOWN" }
            }
        }
        """;
}

public class InMemoryTokenStoreTests
{
    [Fact]
    public async Task StartsEmpty()
    {
        var store = new InMemoryTokenStore();

        Assert.Null(await store.LoadAsync());
    }

    [Fact]
    public async Task ReturnsInitialPair()
    {
        var initial = new TokenPair { AccessToken = "a", RefreshToken = "r" };
        var store = new InMemoryTokenStore(initial);

        var loaded = await store.LoadAsync();
        Assert.NotNull(loaded);
        Assert.Equal("a", loaded!.AccessToken);
        Assert.Equal("r", loaded.RefreshToken);
    }

    [Fact]
    public async Task SaveOverwrites()
    {
        var store = new InMemoryTokenStore(new TokenPair { AccessToken = "a1", RefreshToken = "r1" });

        await store.SaveAsync(new TokenPair { AccessToken = "a2", RefreshToken = "r2" });

        var loaded = await store.LoadAsync();
        Assert.Equal("a2", loaded!.AccessToken);
        Assert.Equal("r2", loaded.RefreshToken);
    }

    [Fact]
    public async Task ClearEmpties()
    {
        var store = new InMemoryTokenStore(new TokenPair { AccessToken = "a", RefreshToken = "r" });

        await store.ClearAsync();

        Assert.Null(await store.LoadAsync());
    }
}
