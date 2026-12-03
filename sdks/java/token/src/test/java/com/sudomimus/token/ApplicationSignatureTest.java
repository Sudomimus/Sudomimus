package com.sudomimus.token;

import com.fasterxml.jackson.databind.JsonMappingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashSet;

import static org.junit.jupiter.api.Assertions.*;

class ApplicationSignatureTest {
    private static final ObjectMapper JSON = new ObjectMapper();

    private static JsonNode fixture() throws Exception {
        return JSON.readTree(SpecContractTest.repositoryFile("sdks/fixtures/application-token-signatures.json"));
    }

    @Test
    void verifiesCoreTokensWithAKeySetContainingBothAlgorithms() throws Exception {
        var fixture = fixture();
        var set = JSON.treeToValue(fixture.get("jwks"), ApplicationJwks.class);
        var clock = Clock.fixed(Instant.parse(fixture.get("verificationTime").textValue()), ZoneOffset.UTC);
        var audience = fixture.get("audience").textValue();
        var verifier = new TokenVerifier((aud, kid) -> {
            assertEquals(audience, aud);
            return set.keys.stream().filter(key -> key.keyId.equals(kid))
                    .findFirst().orElseThrow().toPublicKeyPem();
        }, clock);

        for (var sample : fixture.get("cases")) {
            var access = sample.get("accessToken").textValue();
            var kid = sample.get("kid").textValue();
            assertEquals(sample.get("algorithm").textValue(), verifier.verifyAccessToken(access).getHeader().algorithm);
            assertEquals(kid, verifier.verifyRefreshToken(sample.get("refreshToken").textValue()).getHeader().keyId);
            assertEquals(audience, verifier.verifyWorkloadAccessToken(sample.get("workloadAccessToken").textValue()).getBody().audience);
            var other = set.keys.stream().filter(key -> !kid.equals(key.keyId)).findFirst().orElseThrow().toPublicKeyPem();
            var wrongKey = new TokenVerifier((aud, ignored) -> other, clock);
            assertEquals(TokenErrorCode.INVALID_SIGNATURE, assertThrows(TokenException.class,
                    () -> wrongKey.verifyAccessToken(access)).getCode());
            int offset = access.lastIndexOf('.') + 1;
            String damaged = access.substring(0, offset) + (access.charAt(offset) == 'A' ? 'B' : 'A') + access.substring(offset + 1);
            assertEquals(TokenErrorCode.INVALID_SIGNATURE, assertThrows(TokenException.class,
                    () -> verifier.verifyAccessToken(damaged)).getCode());

            if ("ML-DSA-44".equals(sample.get("algorithm").textValue())) {
                byte[] signature = TokenParser.parseAccessToken(access).getSignature();
                for (int length : new int[] { signature.length - 1, signature.length + 1 }) {
                    String encoded = Base64.getUrlEncoder().withoutPadding().encodeToString(Arrays.copyOf(signature, length));
                    assertEquals(TokenErrorCode.INVALID_SIGNATURE, assertThrows(TokenException.class,
                            () -> verifier.verifyAccessToken(access.substring(0, offset) + encoded)).getCode());
                }
            }
        }
    }

    @Test
    void verifiesTheSignedHeaderEvenIfACallerEditsTheirCopy() throws Exception {
        var fixture = fixture();
        var keys = JSON.treeToValue(fixture.get("jwks"), ApplicationJwks.class).keys;
        for (var sample : fixture.get("cases")) {
            var token = TokenParser.parseAccessToken(sample.get("accessToken").textValue());
            var matchingKey = keys.stream().filter(key -> key.keyId.equals(token.getHeader().keyId)).findFirst().orElseThrow();
            var other = keys.stream().filter(key -> !key.keyId.equals(matchingKey.keyId)).findFirst().orElseThrow();
            var header = token.getHeader();
            header.algorithm = other.algorithm;
            header.keyId = other.keyId;
            assertEquals(matchingKey.algorithm, token.getHeader().algorithm);
            assertEquals(matchingKey.keyId, token.getHeader().keyId);
            assertTrue(token.verifySignature(matchingKey.toPublicKeyPem()));
            assertFalse(token.verifySignature(other.toPublicKeyPem()));
        }
    }

    @Test
    void serializesBothJwkShapesDefinedInTheSessionSpec() throws Exception {
        var original = fixture().get("jwks");
        var set = JSON.treeToValue(original, ApplicationJwks.class);
        assertEquals(original, JSON.valueToTree(set));
        var schemas = SpecContractTest.loadSchemas("session");
        for (var key : set.keys) {
            var schema = schemas.get(key.keyType.equals("RSA") ? "RsaApplicationJsonWebKey" : "MlDsa44ApplicationJsonWebKey");
            var required = new HashSet<String>();
            schema.get("required").forEach(name -> required.add(name.textValue()));
            var properties = new HashSet<String>();
            schema.get("properties").fieldNames().forEachRemaining(properties::add);
            var actual = new HashSet<String>();
            JSON.valueToTree(key).fieldNames().forEachRemaining(actual::add);
            assertEquals(required, actual);
            assertEquals(properties, actual);
            assertEquals(key.algorithm, schema.at("/properties/alg/enum/0").textValue());
        }
    }

    @Test
    void rejectsInvalidKeyMaterialAndAmbiguousSets() throws Exception {
        var original = fixture().get("jwks");
        var rsa = (ObjectNode) original.at("/keys/0");
        var akp = (ObjectNode) original.at("/keys/1");
        reject(rsa.deepCopy().put("kid", ""));
        reject(rsa.deepCopy().put("use", "enc"));
        reject(rsa.deepCopy().put("d", "AQ"));
        reject(rsa.deepCopy().put("n", "AQ"));
        reject(rsa.deepCopy().put("e", "Ag"));
        reject(rsa.deepCopy().putNull("pub"));
        reject(akp.deepCopy().put("alg", "RS256"));
        reject(akp.deepCopy().put("pub", akp.get("pub").textValue() + "="));
        reject(akp.deepCopy().put("pub", "AQ"));
        reject(akp.deepCopy().put("priv", "AQ"));
        var invalid = JSON.createObjectNode();
        invalid.putArray("keys").add(rsa).add(rsa);
        assertThrows(JsonMappingException.class, () -> JSON.treeToValue(invalid, ApplicationJwks.class));
        var keys = invalid.putArray("keys");
        for (int i = 0; i < 33; i++) keys.add(akp.deepCopy().put("kid", Integer.toString(i)));
        assertThrows(JsonMappingException.class, () -> JSON.treeToValue(invalid, ApplicationJwks.class));
    }

    private static void reject(JsonNode key) {
        assertThrows(JsonMappingException.class, () -> JSON.treeToValue(key, ApplicationJsonWebKey.class));
    }
}
