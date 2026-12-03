package com.sudomimus.token;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.JsonNode;

/** A public RSA or AKP signing key returned by the Session JWKS endpoint. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public final class ApplicationJsonWebKey {

    @JsonProperty("kty") public String keyType;
    @JsonProperty("use") public String use;
    @JsonProperty("alg") public String algorithm;
    @JsonProperty("kid") public String keyId;
    @JsonProperty("n") public String modulus;
    @JsonProperty("e") public String exponent;
    @JsonProperty("pub") public String publicKey;

    @JsonCreator(mode = JsonCreator.Mode.DELEGATING)
    static ApplicationJsonWebKey fromJson(JsonNode node) {
        if (!node.isObject()) throw new IllegalArgumentException("Expected an application JWK object.");
        var key = new ApplicationJsonWebKey();
        node.fields().forEachRemaining(field -> {
            String value = field.getValue().textValue();
            if (value == null) throw new IllegalArgumentException("Application JWK members must be strings.");
            switch (field.getKey()) {
                case "alg" -> key.algorithm = value;
                case "kty" -> key.keyType = value;
                case "use" -> key.use = value;
                case "kid" -> key.keyId = value;
                case "n" -> key.modulus = value;
                case "e" -> key.exponent = value;
                case "pub" -> key.publicKey = value;
                default -> throw new IllegalArgumentException("Unexpected application JWK member.");
            }
        });
        key.toPublicKeyPem();
        return key;
    }

    /** Converts this signing key into a SubjectPublicKeyInfo PEM accepted by the verifier. */
    public String toPublicKeyPem() {
        var signer = ApplicationSigningAlgorithm.find(algorithm);
        if (signer == null) throw new IllegalArgumentException("Unsupported application signing algorithm.");
        return signer.publicKeyPem(this);
    }
}
