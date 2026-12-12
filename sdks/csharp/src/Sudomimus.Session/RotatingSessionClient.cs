namespace Sudomimus.Session;

/// <summary>
/// Coordinates refreshes for one session. Concurrent calls on the same
/// instance share a request. Other instances must coordinate the full
/// load, refresh and save sequence when they share a store.
///
/// A successful refresh saves both tokens before returning. An independent
/// read may still see the previous pair until that save completes.
/// </summary>
public sealed class RotatingSessionClient
{
    private readonly SessionClient _client;
    private readonly ITokenStore _store;
    private readonly SemaphoreSlim _refreshGate = new(1, 1);
    private Task<string>? _inFlightRefresh;

    public RotatingSessionClient(SessionClient client, ITokenStore store)
    {
        _client = client ?? throw new ArgumentNullException(nameof(client));
        _store = store ?? throw new ArgumentNullException(nameof(store));
    }

    /// <summary>
    /// The underlying low-level client. Exposed for callers that need
    /// to drive non-rotation endpoints (<c>/introspect</c>,
    /// <c>/revoke-all</c>, <c>/health</c>) without re-wiring.
    /// </summary>
    public SessionClient Client => _client;

    public ITokenStore Store => _store;

    /// <summary>
    /// Persist the initial pair returned by an ordinary login flow. Call this
    /// once, right after a successful redeem, before any other method
    /// on this wrapper.
    /// </summary>
    public Task SeedAsync(TokenPair tokens, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(tokens);
        return _store.SaveAsync(
            new TokenPair { AccessToken = tokens.AccessToken, RefreshToken = tokens.RefreshToken },
            ct);
    }

    /// <summary>
    /// Read the currently-persisted access token. Returns <c>null</c>
    /// when no session is loaded (no <see cref="SeedAsync"/> yet, or
    /// <see cref="LogoutAsync"/> cleared it). Does NOT auto-refresh —
    /// the caller decides when to rotate (typically on a 401 from the
    /// upstream API, or when about to make a long-running call).
    /// </summary>
    public async Task<string?> GetAccessTokenAsync(CancellationToken ct = default)
    {
        var pair = await _store.LoadAsync(ct).ConfigureAwait(false);
        return pair?.AccessToken;
    }

    /// <summary>
    /// Read the currently-persisted token pair. Returns <c>null</c>
    /// when no session is loaded.
    /// </summary>
    public Task<TokenPair?> GetTokensAsync(CancellationToken ct = default)
    {
        return _store.LoadAsync(ct);
    }

    /// <summary>
    /// Rotate the stored pair and return its new access token. Concurrent calls
    /// on this instance share the in-flight refresh. A caller can cancel its
    /// own wait while the rotation continues. An empty store raises
    /// <see cref="SessionConfigException"/>. The server can reject a refresh
    /// without a reason code. If it reports <c>RefreshTokenFamilyCompromised</c>,
    /// start a new sign-in.
    /// </summary>
    public async Task<string> RefreshAsync(CancellationToken ct = default)
    {
        Task<string> task;
        await _refreshGate.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            if (_inFlightRefresh is not { IsCompleted: false })
            {
                _inFlightRefresh = PerformRefreshAsync();
                _ = ReleaseWhenCompletedAsync(_inFlightRefresh);
            }
            task = _inFlightRefresh;
        }
        finally
        {
            _refreshGate.Release();
        }

        return await task.WaitAsync(ct).ConfigureAwait(false);
    }

    private async Task ReleaseWhenCompletedAsync(Task task)
    {
        // Observe faults even if all callers have cancelled their waits.
        await task.ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
        await _refreshGate.WaitAsync().ConfigureAwait(false);
        try
        {
            if (ReferenceEquals(_inFlightRefresh, task))
            {
                _inFlightRefresh = null;
            }
        }
        finally
        {
            _refreshGate.Release();
        }
    }

    /// <summary>
    /// Wait for a pending rotation, then revoke the session on the server
    /// and clear local state. An empty store is a no-op. Cancellation or
    /// failure of the revocation does not cancel local cleanup.
    /// </summary>
    public async Task LogoutAsync(CancellationToken ct = default)
    {
        await _refreshGate.WaitAsync().ConfigureAwait(false);
        try
        {
            if (_inFlightRefresh is Task pending)
            {
                // A failed refresh should not prevent logout with the stored pair.
                await pending.ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
            }
            var pair = await _store.LoadAsync().ConfigureAwait(false);
            if (pair is null)
            {
                return;
            }

            try
            {
                await _client.LogoutAsync(
                    new LogoutRequest { RefreshToken = pair.RefreshToken },
                    ct).ConfigureAwait(false);
            }
            finally
            {
                await _store.ClearAsync().ConfigureAwait(false);
            }
        }
        finally
        {
            _refreshGate.Release();
        }
    }

    private async Task<string> PerformRefreshAsync()
    {
        // Yield once so the in-flight slot held by the caller survives at
        // least one continuation. Without this, an entirely synchronous
        // store + transport (in-memory store with a completed fake HTTP
        // response) would complete the work and clear the slot before any
        // concurrent caller had a chance to attach, defeating coalescing.
        await Task.Yield();

        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(100));
        var ct = timeout.Token;

        var pair = await _store.LoadAsync(ct).ConfigureAwait(false);
        if (pair is null)
        {
            throw new SessionConfigException(
                "RotatingSessionClient.RefreshAsync called before SeedAsync — no token pair to rotate.");
        }

        var response = await _client.RefreshAsync(
            new RefreshRequest { RefreshToken = pair.RefreshToken },
            ct).ConfigureAwait(false);

        await _store.SaveAsync(
            new TokenPair
            {
                AccessToken = response.AccessToken,
                RefreshToken = response.RefreshToken,
            },
            ct).ConfigureAwait(false);
        return response.AccessToken;
    }
}
