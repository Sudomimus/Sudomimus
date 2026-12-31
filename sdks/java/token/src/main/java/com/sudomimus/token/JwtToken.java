package com.sudomimus.token;

import java.nio.charset.StandardCharsets;
import java.time.Instant;

/**
 * A parsed Sudomimus JWT. Keeps the raw on-wire signing input so signature
 * verification operates on the literal bytes that were signed — re-encoding
 * the deserialized header/body could introduce key-ordering or whitespace
 * drift.
 *
 * @param <TBody> the body claim shape, e.g. {@link AccessTokenBody}.
 */
public final class JwtToken<TBody> {

    private final String raw;
    private final byte[] signingInput;
    private final byte[] signature;
    private final JwtHeader header;
    private final ApplicationSigningAlgorithm signingAlgorithm;
    private final TBody body;
    private final Long epochSeconds;

    JwtToken(String raw, byte[] signingInput, byte[] signature, JwtHeader header,
            ApplicationSigningAlgorithm signingAlgorithm, TBody body) {
        this.raw = raw;
        this.signingInput = signingInput;
        this.signature = signature;
        this.header = header;
        this.signingAlgorithm = signingAlgorithm;
        this.body = body;
        this.epochSeconds = body instanceof AccessTokenBody access
                ? access.expiresAt
                : body instanceof RefreshTokenBody refresh
                        ? refresh.expiresAt
                        : body instanceof WorkloadAccessTokenBody workload ? workload.expiresAt : null;
    }

    public String getRaw() { return raw; }
    public byte[] getSigningInput() { return signingInput.clone(); }
    public byte[] getSignature() { return signature.clone(); }
    /** Returns a snapshot of the protected header as it appeared on the wire. */
    public JwtHeader getHeader() {
        var snapshot = new JwtHeader();
        snapshot.algorithm = header.algorithm;
        snapshot.keyId = header.keyId;
        snapshot.type = header.type;
        return snapshot;
    }
    /** Caller-owned decoded fields. Expiration checks use the original claim. */
    public TBody getBody() { return body; }

    /** Returns true when the token's {@code exp} claim is in the future relative to {@code now}. */
    public boolean verifyExpiration(Instant now) {
        if (epochSeconds == null) {
            return false;
        }
        Instant expiresAt = Instant.ofEpochSecond(epochSeconds);
        return now.isBefore(expiresAt);
    }

    /** Returns true when the application signature matches the given PEM public key. */
    public boolean verifySignature(String publicKeyPem) {
        return publicKeyPem != null && signingAlgorithm.verify(publicKeyPem, signingInput, signature);
    }

    static byte[] signingInputBytes(String headerSeg, String bodySeg) {
        return (headerSeg + "." + bodySeg).getBytes(StandardCharsets.UTF_8);
    }
}
