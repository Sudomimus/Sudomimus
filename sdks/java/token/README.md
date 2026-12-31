# sudomimus-token (Java)

Expiration checks retain the original parsed expiry even when callers edit the decoded body. UserInfo requires a nonblank subject. Match it to the verified ID token before attaching the profile.

Java SDK for parsing and verifying [Sudomimus](https://sudomimus.com) access, refresh, and workload access JWTs.

Mirrors [`@sudomimus/token`](../../typescript/packages/token) (TypeScript) and [`Sudomimus.Token`](../../csharp/src/Sudomimus.Token) (C#). Application tokens support RS256 and ML-DSA-44 on Java 17.

## Install (Gradle, Kotlin DSL)

```kotlin
dependencies {
    implementation("com.sudomimus:sudomimus-token:4.3.0")
}
```

`verifyWorkloadAccessToken` validates Agent/Automation tokens; the owner
Account is `body.subject` and the pairwise Workload actor is
`body.actor.subject`.

## Usage

```java
import com.sudomimus.token.*;

var verifier = new TokenVerifier((applicationAnchor, keyId) -> {
    // Fetch/cache Session JWKS and return the PEM key matching keyId.
    return myCache.get(applicationAnchor, keyId);
});

try {
    JwtToken<AccessTokenBody> token = verifier.verifyAccessToken(jwt);
    System.out.println(token.getBody().subject + " " + token.getBody().sessionId);
} catch (TokenException e) {
    // Also includes MISSING_KEY_ID / UNKNOWN_KEY_ID for JWKS selection.
}
```

The verifier checks the token type, audience, key ID, expiration, and signature.
Deserialize the trusted application's Session JWKS as `ApplicationJwks`, select
the key matching `kid`, and return `ApplicationJsonWebKey.toPublicKeyPem()`.
An RSA key verifies RS256 and an AKP key verifies ML-DSA-44. Both can appear
in one set during rotation. The resolver owns caching. Platform OIDC ID tokens
use RS256.
