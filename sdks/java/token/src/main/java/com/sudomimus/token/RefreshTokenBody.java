package com.sudomimus.token;

import com.fasterxml.jackson.annotation.JsonProperty;

/** Identifies a session and its refresh version without including a user identifier. */
public final class RefreshTokenBody {

    @JsonProperty("iss") public String issuer;
    @JsonProperty("aud") public String audience;
    @JsonProperty("sid") public String sessionId;
    @JsonProperty("jti") public String jwtId;
    @JsonProperty("iat") public Long issuedAt;
    @JsonProperty("exp") public Long expiresAt;
    @JsonProperty("rotationVersion") public Long rotationVersion;
}
