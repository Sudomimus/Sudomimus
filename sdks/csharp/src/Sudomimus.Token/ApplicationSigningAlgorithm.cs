using System.Formats.Asn1;
using System.Numerics;
using System.Security.Cryptography;
using Org.BouncyCastle.Crypto.Parameters;
using Org.BouncyCastle.Crypto.Signers;

namespace Sudomimus.Token;

/// <summary>Algorithms used for Sudomimus application-token signatures and their public keys.</summary>
public static class ApplicationSigningAlgorithm
{
    public const string Rs256 = "RS256";
    public const string MlDsa44 = "ML-DSA-44";

    private const string MlDsa44Oid = "2.16.840.1.101.3.4.3.17";
    private const int MlDsa44KeySize = 1312;
    private const int MlDsa44SignatureSize = 2420;

    internal static bool IsSupported(string algorithm) => algorithm is Rs256 or MlDsa44;

    /// <summary>Convert the public parameters of a supported application JWK to SubjectPublicKeyInfo PEM.</summary>
    public static string ImportPublicKey(string algorithm, string keyType, string? modulus,
        string? exponent, string? publicKey)
    {
        if (algorithm == Rs256 && keyType == "RSA" && modulus != null && exponent != null && publicKey == null)
        {
            var n = ReadBase64Url(modulus);
            var e = ReadBase64Url(exponent);
            if (!ValidRsaParameters(n, e))
                throw new ArgumentException("Invalid application RSA public parameters.");

            using var rsa = RSA.Create();
            rsa.ImportParameters(new RSAParameters { Modulus = n, Exponent = e });
            return rsa.ExportSubjectPublicKeyInfoPem();
        }

        if (algorithm == MlDsa44 && keyType == "AKP" && publicKey != null && modulus == null && exponent == null)
        {
            byte[] raw = ReadBase64Url(publicKey);
            if (raw.Length != MlDsa44KeySize)
                throw new ArgumentException("An ML-DSA-44 public key must contain 1312 bytes.");

            var spki = new AsnWriter(AsnEncodingRules.DER);
            using (spki.PushSequence())
            {
                using (spki.PushSequence())
                    spki.WriteObjectIdentifier(MlDsa44Oid);
                spki.WriteBitString(raw);
            }
            return PemEncoding.WriteString("PUBLIC KEY", spki.Encode());
        }

        throw new ArgumentException("Application JWK fields do not match its signing algorithm.");
    }

    internal static bool Verify(string algorithm, string pem, byte[] input, byte[] signature)
    {
        if (!PemEncoding.TryFind(pem, out var fields))
            return false;

        try
        {
            var label = pem[fields.Label];
            var der = Convert.FromBase64String(pem[fields.Base64Data]);
            if (algorithm == Rs256)
            {
                using var rsa = RSA.Create();
                int bytesRead;
                if (label == "PUBLIC KEY")
                    rsa.ImportSubjectPublicKeyInfo(der, out bytesRead);
                else if (label == "RSA PUBLIC KEY")
                    rsa.ImportRSAPublicKey(der, out bytesRead);
                else
                    return false;
                var key = rsa.ExportParameters(false);
                return bytesRead == der.Length && ValidRsaParameters(key.Modulus!, key.Exponent!)
                    && rsa.VerifyData(input, signature, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
            }

            if (algorithm != MlDsa44 || label != "PUBLIC KEY" || signature.Length != MlDsa44SignatureSize)
                return false;

            var reader = new AsnReader(der, AsnEncodingRules.DER);
            var spki = reader.ReadSequence();
            var identifier = spki.ReadSequence();
            if (identifier.ReadObjectIdentifier() != MlDsa44Oid || identifier.HasData)
                return false;
            var raw = spki.ReadBitString(out int unusedBits);
            if (reader.HasData || spki.HasData || unusedBits != 0 || raw.Length != MlDsa44KeySize)
                return false;

            var parameters = MLDsaParameters.ml_dsa_44;
            var verifier = new MLDsaSigner(parameters, deterministic: false);
            verifier.Init(false, MLDsaPublicKeyParameters.FromEncoding(parameters, raw));
            verifier.BlockUpdate(input, 0, input.Length);
            return verifier.VerifySignature(signature);
        }
        catch (Exception ex) when (ex is CryptographicException or FormatException or AsnContentException or ArgumentException)
        {
            return false;
        }
    }

    private static bool ValidRsaParameters(byte[] modulus, byte[] exponent)
    {
        var n = new BigInteger(modulus, isUnsigned: true, isBigEndian: true);
        var e = new BigInteger(exponent, isUnsigned: true, isBigEndian: true);
        return modulus[0] != 0 && exponent[0] != 0 && n.GetBitLength() >= 2048 && !n.IsEven
            && e >= 3 && !e.IsEven && e < n;
    }

    private static byte[] ReadBase64Url(string value)
    {
        var raw = JwtCodec.DecodeBase64UrlSegment(value);
        if (raw.Length == 0 || JwtCodec.EncodeBase64UrlBytes(raw) != value)
            throw new ArgumentException("Application public keys require canonical unpadded base64url.");
        return raw;
    }
}
