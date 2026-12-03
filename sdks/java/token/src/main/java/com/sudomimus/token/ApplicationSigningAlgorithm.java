package com.sudomimus.token;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.Signature;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.RSAPublicKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.Base64;

import org.bouncycastle.asn1.nist.NISTObjectIdentifiers;
import org.bouncycastle.asn1.x509.AlgorithmIdentifier;
import org.bouncycastle.asn1.x509.SubjectPublicKeyInfo;
import org.bouncycastle.jce.provider.BouncyCastleProvider;

enum ApplicationSigningAlgorithm {
    RS256("RS256", "RSA"),
    ML_DSA_44("ML-DSA-44", "AKP");

    private static final String PEM_HEADER = "-----BEGIN PUBLIC KEY-----";
    private static final String PEM_FOOTER = "-----END PUBLIC KEY-----";
    private static final int ML_DSA_44_KEY_SIZE = 1312;
    private static final int ML_DSA_44_SIGNATURE_SIZE = 2420;

    // Load the provider only for ML-DSA and scope it to this verification operation.
    private static final class MlDsaProvider {
        private static final BouncyCastleProvider INSTANCE = new BouncyCastleProvider();
    }

    private final String joseName;
    private final String keyType;

    ApplicationSigningAlgorithm(String joseName, String keyType) {
        this.joseName = joseName;
        this.keyType = keyType;
    }

    static ApplicationSigningAlgorithm find(String algorithm) {
        for (var candidate : values()) {
            if (candidate.joseName.equals(algorithm)) return candidate;
        }
        return null;
    }

    String publicKeyPem(ApplicationJsonWebKey key) {
        if (!keyType.equals(key.keyType) || !"sig".equals(key.use) || key.keyId == null || key.keyId.isEmpty()) {
            throw new IllegalArgumentException("Invalid application signing key metadata.");
        }
        try {
            byte[] der;
            if (this == RS256) {
                if (key.publicKey != null) throw new IllegalArgumentException("Unexpected RSA JWK member.");
                var n = unsignedInteger(key.modulus);
                var e = unsignedInteger(key.exponent);
                if (!validRsaParameters(n, e)) {
                    throw new IllegalArgumentException("Invalid application RSA public parameters.");
                }
                der = KeyFactory.getInstance("RSA").generatePublic(new RSAPublicKeySpec(n, e)).getEncoded();
            } else {
                if (key.modulus != null || key.exponent != null) throw new IllegalArgumentException("Unexpected AKP JWK member.");
                var raw = decodeBase64Url(key.publicKey);
                if (raw.length != ML_DSA_44_KEY_SIZE) throw new IllegalArgumentException("Invalid ML-DSA-44 public key length.");
                der = new SubjectPublicKeyInfo(new AlgorithmIdentifier(NISTObjectIdentifiers.id_ml_dsa_44), raw).getEncoded();
            }
            var body = Base64.getMimeEncoder(64, "\n".getBytes(StandardCharsets.US_ASCII)).encodeToString(der);
            return PEM_HEADER + "\n" + body + "\n" + PEM_FOOTER + "\n";
        } catch (GeneralSecurityException | java.io.IOException e) {
            throw new IllegalArgumentException("Unable to import application public key.", e);
        }
    }

    boolean verify(String pem, byte[] input, byte[] signature) {
        try {
            String text = pem.strip();
            if (!text.startsWith(PEM_HEADER) || !text.endsWith(PEM_FOOTER)) return false;
            String body = text.substring(PEM_HEADER.length(), text.length() - PEM_FOOTER.length()).replaceAll("\\s+", "");
            byte[] der = Base64.getDecoder().decode(body);
            var spec = new X509EncodedKeySpec(der);
            PublicKey key;
            Signature verifier;
            if (this == RS256) {
                key = KeyFactory.getInstance("RSA").generatePublic(spec);
                if (!(key instanceof RSAPublicKey rsa) || !validRsaParameters(rsa.getModulus(), rsa.getPublicExponent())) return false;
                verifier = Signature.getInstance("SHA256withRSA");
            } else {
                if (signature.length != ML_DSA_44_SIGNATURE_SIZE) return false;
                var spki = SubjectPublicKeyInfo.getInstance(der);
                if (!NISTObjectIdentifiers.id_ml_dsa_44.equals(spki.getAlgorithm().getAlgorithm())
                        || spki.getAlgorithm().getParameters() != null
                        || spki.getPublicKeyData().getPadBits() != 0
                        || spki.getPublicKeyData().getOctets().length != ML_DSA_44_KEY_SIZE) return false;
                key = KeyFactory.getInstance(joseName, MlDsaProvider.INSTANCE).generatePublic(spec);
                verifier = Signature.getInstance(joseName, MlDsaProvider.INSTANCE);
            }
            verifier.initVerify(key);
            verifier.update(input);
            return verifier.verify(signature);
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            return false;
        }
    }

    private static boolean validRsaParameters(BigInteger n, BigInteger e) {
        return n.bitLength() >= 2048 && n.testBit(0) && e.compareTo(BigInteger.valueOf(3)) >= 0
                && e.testBit(0) && e.compareTo(n) < 0;
    }

    private static BigInteger unsignedInteger(String value) {
        var bytes = decodeBase64Url(value);
        if (bytes[0] == 0) throw new IllegalArgumentException("RSA parameters must have no leading zero.");
        return new BigInteger(1, bytes);
    }

    private static byte[] decodeBase64Url(String value) {
        if (value == null || value.isEmpty()) throw new IllegalArgumentException("Missing application public key material.");
        var bytes = Base64.getUrlDecoder().decode(value);
        if (!Base64.getUrlEncoder().withoutPadding().encodeToString(bytes).equals(value)) {
            throw new IllegalArgumentException("Application public keys require canonical unpadded base64url.");
        }
        return bytes;
    }
}
