using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Sudomimus.Session;
using Sudomimus.Token;
using Xunit;

namespace Sudomimus.Contract.Tests;

public class ApplicationSignatureTests
{
    private static readonly JsonElement Fixture = JsonSerializer.Deserialize<JsonElement>(
        File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "application-token-signatures.json")));

    [Fact]
    public async Task Core_tokens_verify_through_the_session_jwks_resolver()
    {
        var handler = new JwksHandler(Fixture.GetProperty("jwks").GetRawText());
        using var http = new HttpClient(handler);
        var session = new SessionClient(new SessionClientOptions { HttpClient = http });
        var now = Fixture.GetProperty("verificationTime").GetDateTimeOffset();
        var verifier = new TokenVerifier(session.ResolveApplicationPublicKeyAsync, () => now);
        var audience = Fixture.GetProperty("audience").GetString()!;

        foreach (var sample in Fixture.GetProperty("cases").EnumerateArray())
        {
            string access = sample.GetProperty("accessToken").GetString()!;
            string refresh = sample.GetProperty("refreshToken").GetString()!;
            string workload = sample.GetProperty("workloadAccessToken").GetString()!;
            string algorithm = sample.GetProperty("algorithm").GetString()!;
            string kid = sample.GetProperty("kid").GetString()!;

            Assert.Equal(algorithm, (await verifier.VerifyAccessTokenAsync(access)).Header.Algorithm);
            Assert.Equal(kid, (await verifier.VerifyRefreshTokenAsync(refresh)).Header.KeyId);
            Assert.Equal(audience, (await verifier.VerifyWorkloadAccessTokenAsync(workload)).Body.Audience);

            var otherKid = Fixture.GetProperty("cases").EnumerateArray()
                .Single(row => row.GetProperty("kid").GetString() != kid).GetProperty("kid").GetString()!;
            var otherPem = await session.ResolveApplicationPublicKeyAsync(audience, otherKid);
            var wrongKey = new TokenVerifier((_, _, _) => Task.FromResult(otherPem), () => now);
            Assert.Equal(TokenErrorCode.InvalidSignature, (await Assert.ThrowsAsync<TokenException>(
                () => wrongKey.VerifyAccessTokenAsync(access))).Code);

            int offset = access.LastIndexOf('.') + 1;
            string damaged = access[..offset] + (access[offset] == 'A' ? 'B' : 'A') + access[(offset + 1)..];
            Assert.Equal(TokenErrorCode.InvalidSignature, (await Assert.ThrowsAsync<TokenException>(
                () => verifier.VerifyAccessTokenAsync(damaged))).Code);

            if (algorithm == ApplicationSigningAlgorithm.MlDsa44)
            {
                var signature = TokenParser.ParseAccessToken(access).Signature;
                foreach (var invalid in new[] { signature[..^1], signature.Concat(new byte[] { 0 }).ToArray() })
                {
                    var encoded = Convert.ToBase64String(invalid).TrimEnd('=').Replace('+', '-').Replace('/', '_');
                    Assert.Equal(TokenErrorCode.InvalidSignature, (await Assert.ThrowsAsync<TokenException>(
                        () => verifier.VerifyAccessTokenAsync(access[..offset] + encoded))).Code);
                }
            }
        }
        Assert.Equal(1, handler.RequestCount);
    }

    [Fact]
    public void Serialized_jwks_matches_each_spec_variant()
    {
        JsonElement original = Fixture.GetProperty("jwks");
        var model = original.Deserialize<ApplicationJwksResponse>()!;
        var actual = JsonSerializer.SerializeToNode(model);
        Assert.True(JsonNode.DeepEquals(JsonNode.Parse(original.GetRawText()), actual));

        var spec = SpecDocument.Load("session");
        foreach (var key in model.Keys)
        {
            string schema = key.KeyType == "RSA" ? "RsaApplicationJsonWebKey" : "MlDsa44ApplicationJsonWebKey";
            var names = JsonSerializer.SerializeToElement(key).EnumerateObject().Select(p => p.Name).ToHashSet();
            Assert.True(spec.PropertyNames(schema).SetEquals(names));
            Assert.True(spec.RequiredNames(schema).SetEquals(names));
            Assert.Contains(key.Algorithm, spec.PropertyEnum(schema, "alg"));
        }
    }

    [Fact]
    public void Invalid_public_keys_and_ambiguous_key_sets_are_rejected()
    {
        var keys = Fixture.GetProperty("jwks").GetProperty("keys");
        var rsa = JsonNode.Parse(keys[0].GetRawText())!.AsObject();
        var akp = JsonNode.Parse(keys[1].GetRawText())!.AsObject();

        void RejectKey(JsonObject key, string field, JsonNode? value)
        {
            var clone = key.DeepClone().AsObject();
            clone[field] = value;
            Assert.Throws<JsonException>(() => clone.Deserialize<ApplicationJsonWebKey>());
        }
        RejectKey(rsa, "kid", "");
        RejectKey(rsa, "use", "enc");
        RejectKey(rsa, "n", "AQ");
        RejectKey(rsa, "e", "Ag");
        RejectKey(rsa, "d", "AQ");
        RejectKey(rsa, "pub", null);
        RejectKey(akp, "alg", "RS256");
        RejectKey(akp, "pub", akp["pub"]!.GetValue<string>() + "=");
        RejectKey(akp, "pub", "AQ");
        RejectKey(akp, "priv", "AQ");

        var duplicate = new JsonObject { ["keys"] = new JsonArray(rsa.DeepClone(), rsa.DeepClone()) };
        Assert.Throws<JsonException>(() => duplicate.Deserialize<ApplicationJwksResponse>());
        var many = new JsonArray();
        for (int i = 0; i < 33; i++)
        {
            var key = akp.DeepClone().AsObject();
            key["kid"] = i.ToString();
            many.Add(key);
        }
        Assert.Throws<JsonException>(() => new JsonObject { ["keys"] = many }.Deserialize<ApplicationJwksResponse>());
    }

    private sealed class JwksHandler(string body) : HttpMessageHandler
    {
        public int RequestCount { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Assert.Equal($"/applications/{Fixture.GetProperty("audience").GetString()}/jwks.json", request.RequestUri!.AbsolutePath);
            RequestCount++;
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(body, Encoding.UTF8, "application/json"),
            });
        }
    }
}
