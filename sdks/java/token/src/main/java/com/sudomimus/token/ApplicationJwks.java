package com.sudomimus.token;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.JsonNode;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;

/** Response returned by the Session JWKS endpoint. */
public final class ApplicationJwks {

    @JsonProperty("keys") public List<ApplicationJsonWebKey> keys;

    @JsonCreator(mode = JsonCreator.Mode.DELEGATING)
    static ApplicationJwks fromJson(JsonNode node) {
        JsonNode members = node.path("keys");
        if (!node.isObject() || node.size() != 1 || !members.isArray() || members.size() > 32) {
            throw new IllegalArgumentException("Expected an array with at most 32 application keys.");
        }
        var keys = new ArrayList<ApplicationJsonWebKey>();
        var ids = new HashSet<String>();
        for (var member : members) {
            var key = ApplicationJsonWebKey.fromJson(member);
            if (!ids.add(key.keyId)) throw new IllegalArgumentException("Application signing keys must have unique key IDs.");
            keys.add(key);
        }
        var result = new ApplicationJwks();
        result.keys = List.copyOf(keys);
        return result;
    }
}
