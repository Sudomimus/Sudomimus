# Sudomimus.Session

Live claim states use the same requirement and grant checks as refresh. Revoke-all requires an affirmative acknowledgement. Logout can report either boolean value.

.NET SDK for the Sudomimus Session API. Use it after Connect, Device, or Native
has issued an ordinary access/refresh token pair.

Set `SessionClientOptions.BaseUrl` to the Session API base URL, including any
gateway path prefix. A trailing slash is optional. For example, the base URL
`https://example.com/team/session` sends refresh requests to
`https://example.com/team/session/refresh`.

`SeedAsync` and `InMemoryTokenStore` reject null or blank token values
with an `ArgumentException` before replacing saved credentials.

A successful refresh requires two nonblank tokens and a recognized requirement
and grant state for each of the five claims. A malformed success response throws
`JsonException`. An HTTP rejection throws `SessionApiException`. The rotating
client saves a pair only after validation. After an uncertain rotation, use the
previous pair only for logout and sign in again.

The Session `/refresh` endpoint accepts only `APPLICATION` refresh-token
families. OIDC refresh tokens must use the OIDC `/token` endpoint; passing one
here throws `SessionApiException` with status `401` and reason
`RefreshTokenInvalidType`.

```csharp
using Sudomimus.Session;

var session = new RotatingSessionClient(
    new SessionClient(),
    new InMemoryTokenStore());

await session.SeedAsync(new TokenPair
{
    AccessToken = accessToken,
    RefreshToken = refreshToken,
});

var newAccessToken = await session.RefreshAsync();
await session.LogoutAsync();
```

Share one `RotatingSessionClient` per session. Overlapping calls to
`RefreshAsync` share a single rotation that saves both tokens before returning.
Each caller can cancel its own wait. The shared operation has an independent
100-second cancellation deadline, and shorter HTTP timeouts still apply.

`LogoutAsync` waits for the pending rotation, uses the latest stored pair and
clears the local store even if rotation or revocation fails. Its cancellation
token applies to server revocation. Coordinate the entire sequence separately
if several instances or processes share a store.

`RevokeAllAsync` requires a client-auth JWT with audience
`sudomimus-session`; configure `SessionClientOptions.ClientAuth` to let the SDK
sign it.

`UserInfoAsync(accessToken)` and `ClaimStateAsync(accessToken)` resolve current
consent-gated identity and claim state with Bearer authentication.

The client also exposes `ApplicationJwksAsync`,
`ResolveApplicationPublicKeyAsync`, `VerifyAccessTokenAsync`, and
`VerifyRefreshTokenAsync`. `VerifyWorkloadAccessTokenAsync` validates the
dedicated Agent/Automation token type and exposes its pairwise actor.
The application JWKS can contain both RSA (`RS256`) and AKP (`ML-DSA-44`)
public keys during rotation. The client validates each key before caching the set.
JWKS responses honor `Cache-Control: max-age` with
a 5-minute fallback; an unknown `kid` triggers one forced refresh before
`UnknownKeyId` is returned.
