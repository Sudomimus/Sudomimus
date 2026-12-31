using System.Net.Http.Json;
using System.Text.Json;

namespace Sudomimus.Native;

public sealed class NativeClient
{
    public const string ProductionBaseUrl = "https://native-api.sudomimus.com";

    private static readonly JsonSerializerOptions s_jsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
    };

    /// <summary>
    /// Process-wide HttpClient used when the caller does not supply one.
    /// Following .NET guidance, a long-lived shared instance is preferred
    /// over per-call <c>new HttpClient()</c>.
    /// </summary>
    private static readonly HttpClient s_defaultHttpClient = new();

    private readonly HttpClient _http;
    private readonly Uri _baseUrl;

    /// <summary>
    /// Construct a client against the given base URL. Uses a shared
    /// process-wide <see cref="HttpClient"/>. Pass an explicit
    /// <see cref="HttpClient"/> if you need custom handlers, proxies, or
    /// timeouts.
    /// </summary>
    public NativeClient(string baseUrl = ProductionBaseUrl)
        : this(baseUrl, s_defaultHttpClient)
    {
    }

    /// <summary>
    /// Construct a client that uses the supplied <see cref="HttpClient"/>.
    /// The caller retains ownership of the <see cref="HttpClient"/>.
    /// </summary>
    public NativeClient(string baseUrl, HttpClient httpClient)
    {
        if (string.IsNullOrEmpty(baseUrl))
        {
            throw new ArgumentException("baseUrl must not be null or empty.", nameof(baseUrl));
        }

        _baseUrl = new Uri(baseUrl.TrimEnd('/'));
        _http = httpClient ?? throw new ArgumentNullException(nameof(httpClient));
    }

    /// <summary>
    /// The base URL the client targets (no trailing slash).
    /// </summary>
    public string BaseUrl => _baseUrl.ToString().TrimEnd('/');

    /// <summary>
    /// Exchange a Steam Web API auth ticket for application access and
    /// refresh tokens.
    /// </summary>
    /// <exception cref="NativeApiException">
    /// Thrown for any non-2xx response. Inspect
    /// <see cref="NativeApiException.StatusCode"/> and
    /// <see cref="NativeApiException.Reason"/> to distinguish failure modes
    /// (Steam ticket invalid, Layer 1/2/3 denied, replay conflict, etc.).
    /// </exception>
    public Task<DirectIssueSteamTicketResponse> DirectIssueSteamTicketAsync(
        DirectIssueSteamTicketRequest request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        return PostJsonAsync<DirectIssueSteamTicketRequest, DirectIssueSteamTicketResponse>(
            "/direct-issue/steam-ticket",
            request,
            cancellationToken);
    }

    /// <summary>
    /// Exchange a long-lived access key for an Account or Workload token pair.
    /// Use the complete secret returned at creation, including its prefix.
    /// See <see cref="DirectIssueAccessKeyRequest.AccessKeySecret"/>.
    /// </summary>
    /// <exception cref="NativeApiException">
    /// The server rejected the request. Invalid credentials share the same
    /// <c>AccessKeyDirectDenied</c> reason on HTTP 401.
    /// </exception>
    public Task<DirectIssueAccessKeyResponse> DirectIssueAccessKeyAsync(
        DirectIssueAccessKeyRequest request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        return PostJsonAsync<DirectIssueAccessKeyRequest, DirectIssueAccessKeyResponse>(
            "/direct-issue/access-key",
            request,
            cancellationToken);
    }

    /// <summary>
    /// Exchange a fresh assertion signed by a registered Ed25519 public-key
    /// credential for Account or Workload application tokens.
    /// </summary>
    public async Task<DirectIssueAccessKeyResponse> DirectIssuePublicKeyAsync(
        DirectIssuePublicKeyRequest request,
        PublicKeyCredential credential,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(credential);
        var signed = await PublicKeyAssertion
            .SignAsync(request, credential, s_jsonOptions, cancellationToken)
            .ConfigureAwait(false);
        using var content = new ByteArrayContent(signed.Body);
        content.Headers.ContentType = new("application/json");
        using var httpRequest = new HttpRequestMessage(
            HttpMethod.Post,
            new Uri(_baseUrl, "/direct-issue/public-key"))
        {
            Content = content,
        };
        httpRequest.Headers.Accept.ParseAdd("application/json");
        httpRequest.Headers.TryAddWithoutValidation("Authorization", signed.Authorization);

        using var response = await _http.SendAsync(httpRequest, cancellationToken).ConfigureAwait(false);
        return await ReadAsync<DirectIssueAccessKeyResponse>(response, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>
    /// Proactively mint an errand for a user you already authenticated.
    /// </summary>
    /// <exception cref="NativeApiException">
    /// The Native API returned a non-success HTTP status.
    /// </exception>
    public Task<CreateErrandResponse> CreateErrandAsync(
        CreateErrandRequest request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        return PostJsonAsync<CreateErrandRequest, CreateErrandResponse>(
            "/errand",
            request,
            cancellationToken);
    }

    /// <summary>
    /// Poll the status of an errand handed back on a claim-gate 403
    /// (<see cref="NativeApiException.Errand"/>). A pure, side-effect-free read
    /// — safe to call every couple of seconds while the user completes the
    /// browser side-trip. Unknown, malformed, and expired keys all report
    /// <see cref="ErrandStatus.Expired"/> (the endpoint is not a key-validity
    /// oracle). On <see cref="ErrandStatus.Completed"/>, retry the original
    /// direct-issue request once.
    /// </summary>
    /// <exception cref="ArgumentException">
    /// <paramref name="errandKey"/> is null or empty.
    /// </exception>
    /// <exception cref="NativeApiException">
    /// The Native API returned a non-success HTTP status.
    /// </exception>
    public async Task<ErrandStatusResponse> GetErrandStatusAsync(
        string errandKey,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrEmpty(errandKey))
        {
            throw new ArgumentException("errandKey must not be null or empty.", nameof(errandKey));
        }

        var path = $"/errand/{Uri.EscapeDataString(errandKey)}/status";
        using var httpRequest = new HttpRequestMessage(HttpMethod.Get, new Uri(_baseUrl, path));
        httpRequest.Headers.Accept.ParseAdd("application/json");

        using var response = await _http.SendAsync(httpRequest, cancellationToken).ConfigureAwait(false);

        return await ReadAsync<ErrandStatusResponse>(response, cancellationToken).ConfigureAwait(false);
    }

    private async Task<TResponse> PostJsonAsync<TRequest, TResponse>(
        string path,
        TRequest request,
        CancellationToken cancellationToken)
        where TRequest : class
        where TResponse : class
    {
        using var httpRequest = new HttpRequestMessage(
            HttpMethod.Post,
            new Uri(_baseUrl, path))
        {
            Content = JsonContent.Create(request, options: s_jsonOptions),
        };
        httpRequest.Headers.Accept.ParseAdd("application/json");

        using var response = await _http.SendAsync(httpRequest, cancellationToken).ConfigureAwait(false);

        return await ReadAsync<TResponse>(response, cancellationToken).ConfigureAwait(false);
    }

    private static async Task<T> ReadAsync<T>(HttpResponseMessage response, CancellationToken ct) where T : class
    {
        if (!response.IsSuccessStatusCode)
        {
            var errorBody = await TryReadErrorBodyAsync(response, ct).ConfigureAwait(false);
            throw new NativeApiException(response.StatusCode, errorBody?.Reason, errorBody);
        }

        var result = await response.Content.ReadFromJsonAsync<T>(s_jsonOptions, ct).ConfigureAwait(false)
            ?? throw new NativeApiException(response.StatusCode, "EmptyResponseBody", null);
        switch (result)
        {
            case DirectIssueAccessKeyResponse access:
                CheckTokens(access.AccessToken, access.RefreshToken);
                break;
            case DirectIssueSteamTicketResponse steam:
                CheckTokens(steam.AccessToken, steam.RefreshToken);
                break;
            case ErrandStatusResponse status when status.Status is not
                (ErrandStatus.Pending or ErrandStatus.Completed or ErrandStatus.Expired):
                throw new JsonException("Unknown errand status.");
        }
        return result;
    }

    private static void CheckTokens(string access, string refresh)
    {
        if (string.IsNullOrWhiteSpace(access) || string.IsNullOrWhiteSpace(refresh))
            throw new JsonException("Direct issuance requires nonblank access and refresh tokens.");
    }

    private static async Task<NativeErrorBody?> TryReadErrorBodyAsync(
        HttpResponseMessage response,
        CancellationToken cancellationToken)
    {
        try
        {
            var text = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
            if (string.IsNullOrEmpty(text))
            {
                return null;
            }
            var body = JsonSerializer.Deserialize<NativeErrorBody>(text, s_jsonOptions);
            if (body?.Agreement is { } agreement && !agreement.IsDisplayable())
                return body with { Agreement = null };
            return body;
        }
        catch
        {
            return null;
        }
    }
}
