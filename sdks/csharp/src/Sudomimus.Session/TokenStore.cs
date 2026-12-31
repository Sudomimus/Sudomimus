namespace Sudomimus.Session;

/// <summary>
/// A pair of Sudomimus application tokens. Initial login flows and
/// <c>/refresh</c> return this shape — persist both verbatim so the next
/// rotation can present the current refresh token.
/// </summary>
public sealed record TokenPair
{
    public required string AccessToken { get; init; }

    public required string RefreshToken { get; init; }

    internal void Validate()
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(AccessToken);
        ArgumentException.ThrowIfNullOrWhiteSpace(RefreshToken);
    }
}

/// <summary>
/// Store one session per instance. A successful save must replace both tokens
/// atomically and subsequent reads must return that pair. Eligible concurrent
/// refreshes may receive the same refresh token and different access tokens.
///
/// Support concurrent calls within a process. Callers sharing a store across
/// processes must serialize the full load, refresh and save sequence.
/// </summary>
public interface ITokenStore
{
    /// <summary>
    /// Read the current pair. Returns <c>null</c> when no session has
    /// been established yet (or after <see cref="ClearAsync"/>).
    /// </summary>
    Task<TokenPair?> LoadAsync(CancellationToken ct = default);

    /// <summary>
    /// Atomically overwrite the stored pair. Called after the initial login
    /// flow and after every successful <c>/refresh</c>.
    /// </summary>
    Task SaveAsync(TokenPair tokens, CancellationToken ct = default);

    /// <summary>
    /// Forget the pair (e.g. on <c>/logout</c> or family compromise).
    /// </summary>
    Task ClearAsync(CancellationToken ct = default);
}

/// <summary>
/// For tests and short-lived processes. Use shared storage across processes
/// so that every caller can read the latest pair after a refresh.
/// </summary>
public sealed class InMemoryTokenStore : ITokenStore
{
    private readonly object _gate = new();
    private TokenPair? _pair;

    public InMemoryTokenStore(TokenPair? initial = null)
    {
        initial?.Validate();
        _pair = initial;
    }

    public Task<TokenPair?> LoadAsync(CancellationToken ct = default)
    {
        TokenPair? snapshot;
        lock (_gate)
        {
            snapshot = _pair;
        }
        return Task.FromResult(snapshot);
    }

    public Task SaveAsync(TokenPair tokens, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(tokens);
        tokens.Validate();
        lock (_gate)
        {
            _pair = tokens;
        }
        return Task.CompletedTask;
    }

    public Task ClearAsync(CancellationToken ct = default)
    {
        lock (_gate)
        {
            _pair = null;
        }
        return Task.CompletedTask;
    }
}
