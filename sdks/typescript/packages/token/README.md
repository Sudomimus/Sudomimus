# @sudomimus/token

ID token verification checks the identity, issuance time and types of the returned profile fields after signature verification. A malformed claim raises INVALID_JWT.

TypeScript SDK for parsing and verifying [Sudomimus](https://sudomimus.com) Account access, Workload access, and refresh JWTs.

This package is for the *consumer* of a token — typically an application backend validating a bearer token on each request. It contains the typed `AccessToken` / `RefreshToken` shapes, pure parsers, a signature/expiration verifier, JWK conversion, and a `TokenError` with stable error codes. It has no HTTP client; you provide a `PublicKeyResolver` that returns an application's public key by `applicationAnchor` and JWT `kid`.

If you also need to *issue* tokens, use [`@sudomimus/connect`](../connect) for establish/redeem and [`@sudomimus/session`](../session) for refresh, introspection, logout, and revocation of Account and Workload sessions for the account in this application.

## Install

```bash
npm install @sudomimus/token
# or
pnpm add @sudomimus/token
```

## Usage

### Parsing (no verification)

```typescript
import { parseAccessToken, parseRefreshToken } from "@sudomimus/token";

const token = parseAccessToken(jwt);
if (token !== null) {
    console.log(token.body.sub, token.body.sid);
    console.log(token.body.aud); // applicationAnchor
}
```

`parseAccessToken` / `parseRefreshToken` check the header and payload structure. They return a typed token or `null` on malformed input. Verify the signature and expiration before trusting any claims.

For Agent/Automation tokens, use `parseWorkloadAccessToken` or
`verifyWorkloadAccessToken`; the typed body exposes the pairwise actor as
`token.body.act.sub` while `token.body.sub` remains the owner Account subject.

### Verifying

```typescript
import { TokenVerifier, TokenError, type PublicKeyResolver } from "@sudomimus/token";

const resolver: PublicKeyResolver = async (applicationAnchor, keyId) => {
    // Fetch the application's JWKS and select the entry matching keyId.
    return await myCache.get(applicationAnchor, keyId);
};

const verifier = new TokenVerifier({ resolver });

try {
    const token = await verifier.verifyAccessToken(jwt);
    console.log(token.body.sub);
} catch (err) {
    if (err instanceof TokenError) {
        // Also includes MISSING_KEY_ID / UNKNOWN_KEY_ID for JWKS key selection.
    }
}
```

The verifier performs, in order:

1. JWT parse (`INVALID_JWT` on failure)
2. `typ` header matches the Sudomimus access/refresh media type (`WRONG_TOKEN_TYPE`)
3. `aud` payload claim is a non-empty string (`MISSING_AUDIENCE`)
4. `kid` identifies the signing JWK (`MISSING_KEY_ID`)
5. Header and claims match the application token schema (`INVALID_JWT`)
6. Expiration is in the future (`EXPIRED`)
7. Signature verifies against `resolver(aud, kid)` (`INVALID_SIGNATURE`)

Application tokens support RS256 and ML-DSA-44. Each token carries the
algorithm of the key that signed it. A resolver must use the token's audience
and `kid` to select a trusted application key. With a Session JWKS,
`indexApplicationJwks(jwks)` validates the complete set and returns its
public JWKs by `kid`. Return the selected JWK from the resolver to enforce
both its registered `alg` and `kid` during verification. Existing resolvers
that return a public PEM continue to work. The resolver controls its own cache.

`token.verifySignature(publicKey)` accepts either a trusted JWK or a public
PEM and works synchronously for both
algorithms. ML-DSA-44 verification uses Node.js 26's native crypto support.
OIDC ID tokens use the platform's RS256 key from its separate OIDC JWKS.

## Types

```typescript
import type {
    AccessToken,
    AccessTokenBody,
    AccessTokenHeader,
    RefreshToken,
    RefreshTokenBody,
    RefreshTokenHeader,
    PublicKeyResolver,
    TokenErrorCode,
} from "@sudomimus/token";
```

## License

[MIT](../../../../LICENSE)

[Package release history](.changeset/history/)
