using System.Text;
using System.Text.Json;
using Sudomimus.Token;
using Xunit;

namespace Sudomimus.Token.Tests;

public class TokenVerifierTests
{
    private static TokenVerifier MakeVerifier(string publicKeyPem, DateTimeOffset? now = null)
    {
        var clock = now is { } fixed_ ? () => fixed_ : (Func<DateTimeOffset>)(() => DateTimeOffset.UtcNow);
        return new TokenVerifier((_, _, _) => Task.FromResult(publicKeyPem), clock);
    }

    [Fact]
    public async Task VerifyAccessTokenAsync_RoundTrips_WithValidKeyPair()
    {
        var keys = TestHelpers.GenerateRsaKeyPair();
        var jwt = TestHelpers.MintAccessToken(keys.PrivateKeyPem);

        var verifier = MakeVerifier(keys.PublicKeyPem);
        var token = await verifier.VerifyAccessTokenAsync(jwt);

        Assert.Equal("subject-1", token.Body.Subject);
        Assert.Equal("session-1", token.Body.SessionId);
    }

    [Fact]
    public async Task VerifyWorkloadAccessTokenAsync_ExposesOwnerAndActorSubjects()
    {
        var keys = TestHelpers.GenerateRsaKeyPair();
        var jwt = TestHelpers.MintWorkloadAccessToken(keys.PrivateKeyPem);

        var token = await MakeVerifier(keys.PublicKeyPem).VerifyWorkloadAccessTokenAsync(jwt);

        Assert.Equal("owner-subject", token.Body.Subject);
        Assert.Equal("workload-subject", token.Body.Actor.Subject);
    }

    [Fact]
    public async Task VerifyAccessTokenAsync_ThrowsWrongTokenType_OnRefreshToken()
    {
        var keys = TestHelpers.GenerateRsaKeyPair();
        var jwt = TestHelpers.MintRefreshToken(keys.PrivateKeyPem);

        var verifier = MakeVerifier(keys.PublicKeyPem);
        var ex = await Assert.ThrowsAsync<TokenException>(() => verifier.VerifyAccessTokenAsync(jwt));

        Assert.Equal(TokenErrorCode.WrongTokenType, ex.Code);
    }

    [Fact]
    public async Task VerifyRefreshTokenAsync_RoundTrips()
    {
        var keys = TestHelpers.GenerateRsaKeyPair();
        var jwt = TestHelpers.MintRefreshToken(keys.PrivateKeyPem);

        var verifier = MakeVerifier(keys.PublicKeyPem);
        var token = await verifier.VerifyRefreshTokenAsync(jwt);

        Assert.Equal("session-1", token.Body.SessionId);
        Assert.Equal(1, token.Body.RotationVersion);
    }

    [Fact]
    public async Task VerifyAccessTokenAsync_ThrowsInvalidSignature_WhenPublicKeyDoesNotMatch()
    {
        var signingKeys = TestHelpers.GenerateRsaKeyPair();
        var unrelatedKeys = TestHelpers.GenerateRsaKeyPair();
        var jwt = TestHelpers.MintAccessToken(signingKeys.PrivateKeyPem);

        var verifier = MakeVerifier(unrelatedKeys.PublicKeyPem);
        var ex = await Assert.ThrowsAsync<TokenException>(() => verifier.VerifyAccessTokenAsync(jwt));

        Assert.Equal(TokenErrorCode.InvalidSignature, ex.Code);
    }

    [Fact]
    public async Task VerifyAccessTokenAsync_ThrowsExpired_WhenClockIsPastExp()
    {
        var keys = TestHelpers.GenerateRsaKeyPair();
        var jwt = TestHelpers.MintAccessToken(keys.PrivateKeyPem);

        var future = DateTimeOffset.UtcNow.AddSeconds(7200);
        var verifier = MakeVerifier(keys.PublicKeyPem, future);

        var ex = await Assert.ThrowsAsync<TokenException>(() => verifier.VerifyAccessTokenAsync(jwt));
        Assert.Equal(TokenErrorCode.Expired, ex.Code);
    }

    [Fact]
    public async Task VerifyAccessTokenAsync_ThrowsMissingAudience_WhenPayloadHasNoAud()
    {
        var keys = TestHelpers.GenerateRsaKeyPair();
        var header = new { alg = "RS256", typ = TokenVerifier.AccessTokenType, kid = "key-1" };
        var body = new
        {
            iss = "https://connect-api.sudomimus.com",
            sub = "subject-1",
            sid = "session-1",
            jti = "access-1",
            iat = 0,
            exp = long.MaxValue,
        };
        var jwt = TestHelpers.MintToken(header, body, keys.PrivateKeyPem);

        var verifier = MakeVerifier(keys.PublicKeyPem);
        var ex = await Assert.ThrowsAsync<TokenException>(() => verifier.VerifyAccessTokenAsync(jwt));

        Assert.Equal(TokenErrorCode.MissingAudience, ex.Code);
    }

    [Fact]
    public async Task VerifyAccessTokenAsync_PassesAudienceToResolver()
    {
        var keys = TestHelpers.GenerateRsaKeyPair();
        var jwt = TestHelpers.MintAccessToken(keys.PrivateKeyPem, applicationAnchor: "anchor-zzz");

        string? observedAnchor = null;
        var verifier = new TokenVerifier((anchor, keyId, _) =>
        {
            observedAnchor = anchor;
            Assert.Equal("key-1", keyId);
            return Task.FromResult(keys.PublicKeyPem);
        });

        await verifier.VerifyAccessTokenAsync(jwt);
        Assert.Equal("anchor-zzz", observedAnchor);
    }

    [Fact]
    public async Task Rejects_application_RSA_public_keys_under_2048_bits()
    {
        var keys = TestHelpers.GenerateRsaKeyPair(1024);
        var jwt = TestHelpers.MintAccessToken(keys.PrivateKeyPem);
        var verifier = new TokenVerifier((_, _, _) => Task.FromResult(keys.PublicKeyPem));
        var error = await Assert.ThrowsAsync<TokenException>(() => verifier.VerifyAccessTokenAsync(jwt));
        Assert.Equal(TokenErrorCode.InvalidSignature, error.Code);
    }
}
