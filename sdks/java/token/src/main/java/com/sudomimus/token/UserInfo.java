package com.sudomimus.token;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * Decoded response of the OIDC {@code /userinfo} endpoint. {@code sub} is the
 * same sector subject carried by the id_token; the other claims are scope-gated
 * by the access token presented to {@code /userinfo}. Match this subject to the
 * verified ID token before attaching the profile.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public final class UserInfo {

    public final String subject;

    @com.fasterxml.jackson.annotation.JsonCreator
    public UserInfo(@JsonProperty(value = "sub", required = true) String subject) {
        if (subject == null || subject.isBlank()) {
            throw new IllegalArgumentException("UserInfo requires a subject.");
        }
        this.subject = subject;
    }

    @JsonProperty("email") public String email;
    @JsonProperty("email_verified") public Boolean emailVerified;
    @JsonProperty("name") public String name;
    @JsonProperty("given_name") public String givenName;
    @JsonProperty("family_name") public String familyName;
    @JsonProperty("picture") public String picture;
    @JsonProperty("picture_animated") public String pictureAnimated;
}
