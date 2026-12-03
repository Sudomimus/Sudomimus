using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using Sudomimus.Token;

namespace Sudomimus.Session;

[JsonConverter(typeof(ApplicationJwkConverter))]
public sealed record ApplicationJsonWebKey
{
    [JsonPropertyName("kty")]
    public required string KeyType { get; init; }

    [JsonPropertyName("n")]
    public string? Modulus { get; init; }

    [JsonPropertyName("e")]
    public string? Exponent { get; init; }

    [JsonPropertyName("pub")]
    public string? PublicKey { get; init; }

    [JsonPropertyName("kid")]
    public required string KeyId { get; init; }

    [JsonPropertyName("use")]
    public required string Use { get; init; }

    [JsonPropertyName("alg")]
    public required string Algorithm { get; init; }

    public string ToPublicKeyPem()
    {
        if (string.IsNullOrEmpty(KeyId) || Use != "sig")
            throw new ArgumentException("Application JWKs require a key ID and signing use.");
        return ApplicationSigningAlgorithm.ImportPublicKey(Algorithm, KeyType, Modulus, Exponent, PublicKey);
    }
}

internal sealed class ApplicationJwkConverter : JsonConverter<ApplicationJsonWebKey>
{
    public override ApplicationJsonWebKey Read(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options)
    {
        using var document = JsonDocument.ParseValue(ref reader);
        if (document.RootElement.ValueKind != JsonValueKind.Object)
            throw new JsonException("Expected an application JWK object.");

        var fields = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var field in document.RootElement.EnumerateObject())
        {
            if (field.Name is not ("alg" or "kty" or "kid" or "use" or "n" or "e" or "pub")
                || field.Value.ValueKind != JsonValueKind.String || !fields.TryAdd(field.Name, field.Value.GetString()!))
                throw new JsonException("Invalid application JWK member.");
        }

        string Required(string name) => fields.TryGetValue(name, out var value)
            ? value : throw new JsonException($"Missing application JWK member {name}.");

        var key = new ApplicationJsonWebKey
        {
            KeyType = Required("kty"),
            Algorithm = Required("alg"),
            KeyId = Required("kid"),
            Use = Required("use"),
            Modulus = fields.GetValueOrDefault("n"),
            Exponent = fields.GetValueOrDefault("e"),
            PublicKey = fields.GetValueOrDefault("pub"),
        };
        try
        {
            key.ToPublicKeyPem();
            return key;
        }
        catch (Exception ex) when (ex is ArgumentException or FormatException or CryptographicException)
        {
            throw new JsonException("Invalid application JWK.", ex);
        }
    }

    public override void Write(Utf8JsonWriter writer, ApplicationJsonWebKey key, JsonSerializerOptions options)
    {
        key.ToPublicKeyPem();
        writer.WriteStartObject();
        writer.WriteString("kty", key.KeyType);
        writer.WriteString("kid", key.KeyId);
        writer.WriteString("use", key.Use);
        writer.WriteString("alg", key.Algorithm);
        if (key.KeyType == "RSA")
        {
            writer.WriteString("n", key.Modulus);
            writer.WriteString("e", key.Exponent);
        }
        else
        {
            writer.WriteString("pub", key.PublicKey);
        }
        writer.WriteEndObject();
    }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ApplicationJwksResponse
{
    private IReadOnlyList<ApplicationJsonWebKey> _keys = Array.Empty<ApplicationJsonWebKey>();

    [JsonPropertyName("keys")]
    public required IReadOnlyList<ApplicationJsonWebKey> Keys
    {
        get => _keys;
        init
        {
            if (value == null || value.Count > 32)
                throw new JsonException("Expected an array with at most 32 application keys.");

            var ids = new HashSet<string>(StringComparer.Ordinal);
            foreach (var key in value)
            {
                if (key == null || !ids.Add(key.KeyId))
                    throw new JsonException("Application signing keys must have unique key IDs.");
            }
            _keys = Array.AsReadOnly(value.ToArray());
        }
    }
}
