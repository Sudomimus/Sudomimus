using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Xunit;

namespace Sudomimus.Session.Tests;

public class SessionClientTests
{
    [Theory]
    [InlineData("https://session.example.com/")]
    [InlineData("https://session.example.com/team/session")]
    [InlineData("https://session.example.com/team/session/")]
    public async Task Requests_KeepConfiguredBasePath(string baseUrl)
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.OK, RefreshResponseJson("new-a", "new-r"));
        handler.Enqueue(HttpStatusCode.OK, """{ "keys": [] }""");
        handler.Enqueue(HttpStatusCode.OK, """{ "revoked": true }""");
        using var http = new HttpClient(handler);
        var client = new SessionClient(new SessionClientOptions { BaseUrl = baseUrl, HttpClient = http });

        var pair = await client.RefreshAsync(new RefreshRequest { RefreshToken = "r" });
        await client.ApplicationJwksAsync("anchor-1");
        await client.LogoutAsync(new LogoutRequest { RefreshToken = pair.RefreshToken });

        var expectedBase = baseUrl.TrimEnd('/');
        Assert.Equal(expectedBase, client.BaseUrl);
        Assert.Equal($"{expectedBase}/refresh", handler.Requests[0].RequestUri!.AbsoluteUri);
        Assert.Equal($"{expectedBase}/applications/anchor-1/jwks.json", handler.Requests[1].RequestUri!.AbsoluteUri);
        Assert.Equal($"{expectedBase}/logout", handler.Requests[2].RequestUri!.AbsoluteUri);
    }

    [Fact]
    public async Task RefreshAsync_RoundTrips()
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.OK, RefreshResponseJson("new-a", "new-r"));
        var client = NewClient(handler);

        var resp = await client.RefreshAsync(new RefreshRequest { RefreshToken = "r" });

        Assert.Equal("new-a", resp.AccessToken);
        Assert.Equal("new-r", resp.RefreshToken);
        Assert.Equal(ClaimRequirement.Optional, resp.Claims.Email.Requirement);
        Assert.Equal(ClaimGrantState.Granted, resp.Claims.Email.State);
    }

    [Fact]
    public async Task IntrospectAsync_ParsesStatus()
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.OK, """{ "status": "active", "recommendedRecheckSeconds": 30 }""");
        var client = NewClient(handler);

        var resp = await client.IntrospectAsync(new IntrospectRequest { AccessToken = "a" });

        Assert.Equal(IntrospectStatus.Active, resp.Status);
        Assert.Equal(30, resp.RecommendedRecheckSeconds);
    }

    [Fact]
    public async Task LogoutAsync_ReportsRevoked()
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.OK, """{ "revoked": true }""");
        var client = NewClient(handler);

        var resp = await client.LogoutAsync(new LogoutRequest { RefreshToken = "r" });

        Assert.True(resp.Revoked);
    }

    [Fact]
    public async Task UserInfoAndClaimStateAsync_UseBearerAccessToken()
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.OK, """{ "sub": "subject-1", "email": "ada@example.com" }""");
        handler.Enqueue(HttpStatusCode.OK, """
        {
            "sub": "subject-1",
            "claims": {
                "email": { "requirement": "OFF", "state": "UNKNOWN" },
                "given_name": { "requirement": "OFF", "state": "UNKNOWN" },
                "family_name": { "requirement": "OFF", "state": "UNKNOWN" },
                "picture": { "requirement": "OFF", "state": "UNKNOWN" },
                "picture_animated": { "requirement": "OFF", "state": "UNKNOWN" }
            }
        }
        """);
        var client = NewClient(handler);

        var userinfo = await client.UserInfoAsync("a1");
        var claimState = await client.ClaimStateAsync("a1");

        Assert.Equal("subject-1", userinfo.Subject);
        Assert.Equal("ada@example.com", userinfo.Email);
        Assert.Equal(ClaimRequirement.Off, claimState.Claims.GivenName.Requirement);
        Assert.All(handler.Requests, request => Assert.Equal("Bearer", request.AuthScheme));
        Assert.All(handler.Requests, request => Assert.Equal("a1", request.AuthParameter));
    }

    [Fact]
    public async Task HealthAsync_ParsesResponse()
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.OK, """{ "status": "ok", "service": "session", "version": "1" }""");
        var client = NewClient(handler);

        var resp = await client.HealthAsync();

        Assert.Equal(HealthStatus.Ok, resp.Status);
        Assert.Equal("session", resp.Service);
    }

    [Fact]
    public async Task ResolveApplicationPublicKeyAsync_UsesKidAndCachesJwks()
    {
        using var rsa = RSA.Create(2048);
        var parameters = rsa.ExportParameters(false);
        var jwks = $$"""
        {
            "keys": [{
                "kty": "RSA",
                "n": "{{EncodeBase64Url(parameters.Modulus!)}}",
                "e": "{{EncodeBase64Url(parameters.Exponent!)}}",
                "kid": "key-1",
                "use": "sig",
                "alg": "RS256"
            }]
        }
        """;
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.OK, jwks);
        var client = NewClient(handler);

        var first = await client.ResolveApplicationPublicKeyAsync("anchor-1", "key-1");
        var second = await client.ResolveApplicationPublicKeyAsync("anchor-1", "key-1");

        Assert.Equal(first, second);
        Assert.Single(handler.Requests);
        Assert.Equal(
            "https://session.example.com/applications/anchor-1/jwks.json",
            handler.Requests[0].RequestUri!.ToString());
        using var resolved = RSA.Create();
        resolved.ImportFromPem(first);
        Assert.Equal(parameters.Modulus, resolved.ExportParameters(false).Modulus);
    }

    [Fact]
    public async Task RevokeAllAsync_WithoutClientAuth_Throws()
    {
        var handler = new FakeHttpMessageHandler();
        var client = NewClient(handler);

        await Assert.ThrowsAsync<SessionConfigException>(() =>
            client.RevokeAllAsync(new RevokeAllRequest { Subject = "subject-1" }));
    }

    [Fact]
    public async Task RevokeAllAsync_UsesByoSignerWhenConfigured()
    {
        var capturedRawBody = "";
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.OK, """{ "revoked": true }""");

        var client = new SessionClient(new SessionClientOptions
        {
            BaseUrl = "https://session.example.com",
            HttpClient = new HttpClient(handler),
            ClientAuth = new SessionClientAuthWithSigner
            {
                ApplicationAnchor = "anchor-1",
                Signer = (rawBody, ct) =>
                {
                    capturedRawBody = rawBody;
                    return Task.FromResult("external.signed.jwt");
                },
            },
        });

        var resp = await client.RevokeAllAsync(new RevokeAllRequest
        {
            Subject = "subject-1",
        });

        Assert.True(resp.Revoked);
        var req = Assert.Single(handler.Requests);
        Assert.Equal("external.signed.jwt", req.AuthParameter);
        Assert.Equal(req.Body, capturedRawBody);
    }

    [Fact]
    public void Sign_UsesSessionAudience()
    {
        using var rsa = RSA.Create(2048);
        var pem = rsa.ExportPkcs8PrivateKeyPem();

        var jwt = ClientJwtSigner.Sign(
            new SessionClientAuthWithKey
            {
                ApplicationAnchor = "anchor-1",
                PrivateKeyPem = pem,
                LifetimeSeconds = 30,
                JtiGenerator = () => "jti-fixed",
            },
            rawBody: """{"subject":"subject-1"}""",
            now: DateTimeOffset.FromUnixTimeSeconds(1_700_000_000));

        var body = JsonDocument.Parse(DecodeBase64Url(jwt.Split('.')[1])).RootElement;
        Assert.Equal("anchor-1", body.GetProperty("iss").GetString());
        Assert.Equal("sudomimus-session", body.GetProperty("aud").GetString());
        Assert.Equal(
            ClientJwtSigner.Sha256Base64("""{"subject":"subject-1"}"""),
            body.GetProperty("body_sha256").GetString());
    }

    [Fact]
    public async Task ApiError_NullReason_WhenBodyEmpty()
    {
        var handler = new FakeHttpMessageHandler();
        handler.Enqueue(HttpStatusCode.Unauthorized, null);
        var client = NewClient(handler);

        var ex = await Assert.ThrowsAsync<SessionApiException>(() => client.HealthAsync());

        Assert.Equal(HttpStatusCode.Unauthorized, ex.StatusCode);
        Assert.Null(ex.Reason);
        Assert.Null(ex.Body);
    }

    private static SessionClient NewClient(FakeHttpMessageHandler handler)
    {
        return new SessionClient(new SessionClientOptions
        {
            BaseUrl = "https://session.example.com",
            HttpClient = new HttpClient(handler),
        });
    }

    private static string RefreshResponseJson(string accessToken, string refreshToken) =>
        $$"""
        {
            "accessToken": "{{accessToken}}",
            "refreshToken": "{{refreshToken}}",
            "claims": {
                "email": { "requirement": "OPTIONAL", "state": "GRANTED" },
                "firstName": { "requirement": "OFF", "state": "UNKNOWN" },
                "lastName": { "requirement": "OFF", "state": "UNKNOWN" },
                "avatar": { "requirement": "OFF", "state": "UNKNOWN" },
                "avatarAnimation": { "requirement": "OFF", "state": "UNKNOWN" }
            }
        }
        """;

    private static string DecodeBase64Url(string segment)
    {
        var padded = segment.Replace('-', '+').Replace('_', '/');
        padded = padded.PadRight(padded.Length + (4 - padded.Length % 4) % 4, '=');
        return Encoding.UTF8.GetString(Convert.FromBase64String(padded));
    }

    private static string EncodeBase64Url(byte[] value) =>
        Convert.ToBase64String(value).TrimEnd('=').Replace('+', '-').Replace('/', '_');
}
