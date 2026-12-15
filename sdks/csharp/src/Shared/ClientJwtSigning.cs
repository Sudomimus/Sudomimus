using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Sudomimus.Internal;

internal static class ClientJwtSigning
{
    internal static string Sha256Base64(string input)
    {
        var bytes = Encoding.UTF8.GetBytes(input);
        var hash = SHA256.HashData(bytes);
        return Convert.ToBase64String(hash);
    }

    internal static string Sign(
        string applicationAnchor,
        string audience,
        string privateKeyPem,
        string rawBody,
        DateTimeOffset now,
        int lifetime,
        Func<string>? jtiGenerator)
    {
        var iat = now.ToUnixTimeSeconds();
        var exp = iat + lifetime;
        var jti = (jtiGenerator ?? (() => Guid.NewGuid().ToString()))();

        var claims = new Dictionary<string, object>
        {
            ["iss"] = applicationAnchor,
            ["aud"] = audience,
            ["iat"] = iat,
            ["exp"] = exp,
            ["jti"] = jti,
            ["body_sha256"] = Sha256Base64(rawBody),
        };

        var header = new Dictionary<string, object>
        {
            ["alg"] = "RS256",
            ["typ"] = "JWT",
        };

        var headerSegment = Base64UrlEncode(JsonSerializer.SerializeToUtf8Bytes(header));
        var bodySegment = Base64UrlEncode(JsonSerializer.SerializeToUtf8Bytes(claims));
        var signingInput = $"{headerSegment}.{bodySegment}";

        using var rsa = RSA.Create();
        rsa.ImportFromPem(privateKeyPem);
        var signature = rsa.SignData(
            Encoding.ASCII.GetBytes(signingInput),
            HashAlgorithmName.SHA256,
            RSASignaturePadding.Pkcs1);

        return $"{signingInput}.{Base64UrlEncode(signature)}";
    }

    private static string Base64UrlEncode(byte[] bytes)
    {
        return Convert.ToBase64String(bytes)
            .TrimEnd('=')
            .Replace('+', '-')
            .Replace('/', '_');
    }
}
