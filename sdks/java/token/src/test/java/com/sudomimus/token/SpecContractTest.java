package com.sudomimus.token;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.dataformat.yaml.YAMLFactory;
import java.io.File;
import java.lang.reflect.Field;
import java.util.Iterator;
import java.util.Map;
import java.util.TreeSet;
import org.junit.jupiter.api.Test;

// Compare wire fields against the corresponding Connect and Session schemas.
// Nullable Java fields cannot distinguish required from optional properties.
final class SpecContractTest {

    static File repositoryFile(String path) {
        File dir = new File("").getAbsoluteFile();
        while (dir != null) {
            File candidate = new File(dir, path);
            if (candidate.isFile()) return candidate;
            dir = dir.getParentFile();
        }
        throw new IllegalStateException("Could not locate " + path);
    }

    static JsonNode loadSchemas(String service) throws Exception {
        JsonNode root = new ObjectMapper(new YAMLFactory()).readTree(repositoryFile("specs/" + service + ".yaml"));
        return root.path("components").path("schemas");
    }

    private static TreeSet<String> specProperties(JsonNode schemas, String schemaName) {
        JsonNode props = schemas.path(schemaName).path("properties");
        TreeSet<String> names = new TreeSet<>();
        for (Iterator<String> it = props.fieldNames(); it.hasNext(); ) {
            names.add(it.next());
        }
        return names;
    }

    private static TreeSet<String> wireFields(Class<?> type) {
        TreeSet<String> names = new TreeSet<>();
        for (Field f : type.getDeclaredFields()) {
            JsonProperty ann = f.getAnnotation(JsonProperty.class);
            names.add(ann != null ? ann.value() : f.getName());
        }
        return names;
    }

    @Test
    void modelsMatchSpec() throws Exception {
        assertModelsMatchSpec(
                "connect",
                Map.of(
                        "AccessTokenBody", AccessTokenBody.class,
                        "RefreshTokenBody", RefreshTokenBody.class,
                        "AccessTokenHeader", JwtHeader.class,
                        "RefreshTokenHeader", JwtHeader.class));
        assertModelsMatchSpec(
                "session",
                Map.of(
                        "ApplicationJwksResponse", ApplicationJwks.class));
    }

    private static void assertModelsMatchSpec(String service, Map<String, Class<?>> mapping)
            throws Exception {
        JsonNode schemas = loadSchemas(service);

        for (Map.Entry<String, Class<?>> entry : mapping.entrySet()) {
            assertEquals(
                    specProperties(schemas, entry.getKey()),
                    wireFields(entry.getValue()),
                    "Field set of " + entry.getValue().getName() + " drifted from spec schema '"
                            + entry.getKey() + "'");
        }
    }
}
