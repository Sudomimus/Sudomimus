# @sudomimus/session

Configure exactly one of signer and privateKeyPem for client authentication. Introspection checks the status and integer recheck guidance. Revoke-all requires a positive acknowledgement. A logout can still return false.

TypeScript SDK for the Sudomimus Session API. Use it after Connect, Device, or
Native has issued an ordinary application access/refresh token pair.

Use `@sudomimus/session/public-client` for token storage, token pair checks,
`hasCompleteClaims` and `validateHealth` in a Fetch-based public client.
This entry does not load signing or verification code. Use the package root
for the Node.js session client.

Use `hasTokenPair(value)` to narrow an unknown response to a `TokenPair`.
It checks for two nonblank strings without verifying either token.
`copyTokenPair(pair)` applies the same check and returns only those two fields,
throwing `TypeError` for an incomplete pair.

`RotatingSessionClient.seed` and `InMemoryTokenStore` reject a missing or
blank token with `TypeError` before changing the saved pair. The memory
store copies pairs on input and output. When you pass a stored pair to
`introspect`, the client sends only the access token.

A successful refresh must include both an access token and a refresh token.
If the 2xx response is unreadable or either token is missing, null or blank,
`SessionClient.refresh` throws `SessionRefreshResponseError` (a `TypeError`).
The rotating client keeps the previous pair for logout. Require a new sign-in
because the server may already have consumed the old refresh token.

The Session `/refresh` endpoint accepts only `APPLICATION` refresh-token
families. OIDC refresh tokens must use the OIDC `/token` endpoint; passing one
here fails with `401 RefreshTokenInvalidType`.

`SessionApiError` preserves the HTTP status even if the response body is
empty, invalid JSON or a JSON value other than an object. In these cases
`body` and `reason` are undefined.

```ts
import {
    InMemoryTokenStore,
    RotatingSessionClient,
    SessionClient,
} from "@sudomimus/session";

const session = new RotatingSessionClient(
    new SessionClient(),
    new InMemoryTokenStore(),
);

await session.seed({
    accessToken: redeemed.accessToken,
    refreshToken: redeemed.refreshToken,
});

const accessToken = await session.refresh();
await session.logout();
```

`revokeAll` requires client-auth JWT signing with audience
`sudomimus-session`. The claims builder rejects invalid dates and requires
a finite, positive lifetime no greater than the service limit.

```ts
const client = new SessionClient({
    clientAuth: {
        applicationAnchor: "app_anchor",
        privateKeyPem,
    },
});

await client.revokeAll({ subject: "sector-subject" });
```

Current consent-gated identity data is resolved live instead of being copied
into access tokens:

```ts
const user = await client.userinfo(accessToken);
const claimState = await client.claimState(accessToken);
```

For a `SessionApiError` with a body, check `"error" in body` before reading
`body.error`. UserInfo can return `temporarily_unavailable` (503). Retry
with the same access token. A 401 `invalid_token` requires a new credential.

The client can also verify issued tokens through the Session JWKS endpoint:

```ts
const verified = await client.verifyAccessToken(redeemed.accessToken);
console.log(verified.body.sub, verified.header.kid);
```

For Agent/Automation tokens use `verifyWorkloadAccessToken`; the pairwise
actor is `verified.body.act.sub`.

The verifier accepts RS256 and ML-DSA-44 application keys in the same JWKS
during rotation. It checks the protected algorithm against the key selected
by each token's `kid`. The JWKS can contain up to 32 keys with unique IDs.
The client rejects malformed sets before caching them and honors
`Cache-Control: max-age` with a 5-minute fallback. An unknown `kid`
triggers one refresh before the client returns `UNKNOWN_KEY_ID`.

`resolveApplicationSigningJwk(applicationAnchor, keyId)` exposes the selected
JWK. `resolveApplicationPublicKey(applicationAnchor, keyId)` returns its
public SPKI PEM.

Generated request and response types come from
[`specs/session.yaml`](../../../../specs/session.yaml).

A successful refresh must contain two nonblank tokens and a valid requirement
and state for each of the five claims. An unreadable or incomplete success
response raises `SessionRefreshResponseError` before the client returns credentials.

On one `RotatingSessionClient`, logout waits for an active rotation to finish
saving, then revokes the stored refresh token and clears the pair. If rotation
fails, logout still attempts to revoke the previous pair. Coordinate independent
instances that share storage in your application.

[Package release history](.changeset/history/)
