# sudomimus-session

A custom signer for `SessionClient` must return a string synchronously.
`AsyncSessionClient` also accepts a signer that returns an awaitable string.

Python SDK for the Sudomimus Session API. Use it after Connect, Device, or
Native has issued an ordinary access/refresh token pair.

`TokenPair` requires two nonblank strings. Invalid input raises `ValueError`
before a client can replace saved credentials.

A successful refresh must include both an access token and a refresh token.
If the 2xx response fails validation or either token is blank, both Session
clients raise `SessionRefreshResponseError` (a `ValueError`). The rotating
clients keep the previous pair for logout. Require a new sign-in because
the server may already have consumed the old refresh token.

The Session `/refresh` endpoint accepts only `APPLICATION` refresh-token
families. OIDC refresh tokens must use the OIDC `/token` endpoint; passing one
here raises `SessionApiError` with status `401` and reason
`RefreshTokenInvalidType`.

```python
from sudomimus_session import InMemoryTokenStore, RotatingSessionClient, SessionClient, TokenPair

session = RotatingSessionClient(SessionClient(), InMemoryTokenStore())
session.seed(TokenPair(access_token=access_token, refresh_token=refresh_token))

new_access_token = session.refresh()
session.logout()
```

Share one `RotatingSessionClient` or `AsyncRotatingSessionClient` per session.
Concurrent refreshes on that instance share one request and save both tokens
before returning. Cancelling an async caller only stops its wait. Keep the
underlying async client open until the shared request finishes.

Logout waits for the pending refresh, uses the latest stored pair for revocation
and clears the local store even if refresh or revocation fails. Coordinate the
whole sequence separately if several instances or processes share a store.

`revoke_all` requires client-auth JWT signing with audience
`sudomimus-session`:

```python
from sudomimus_session import SessionClient, SessionClientAuthWithKey, RevokeAllRequest

client = SessionClient(
    client_auth=SessionClientAuthWithKey(
        application_anchor="app_anchor",
        private_key_pem=private_key_pem,
    )
)

client.revoke_all(RevokeAllRequest(subject="sector-subject"))
```

Resolve current identity and consent state live with
`client.userinfo(access_token)` and `client.claim_state(access_token)`.

The client can verify issued tokens using the application's Session JWKS:

```python
verified = client.verify_access_token(access_token)
print(verified.body.sub, verified.header.kid)
```

For Agent/Automation tokens use `verify_workload_access_token`; the pairwise
actor is `verified.body.act.sub`.

Account access, Workload access, and refresh tokens can use RS256 or ML-DSA-44.
The client imports both kinds of key from the same JWKS. Each token selects its
own key, including a refresh response spanning a signing-key change. Store both
returned tokens together. A 503 response supplies no replacement credentials.

`client.application_jwks(anchor).keys` contains `RsaApplicationJsonWebKey`
and `MlDsa44ApplicationJsonWebKey` models. Narrow on `key.kty` before reading
RSA's `n` and `e` or AKP's `pub`. For either algorithm,
`resolve_application_signing_key` returns the key with its trusted identifiers,
and `resolve_application_public_key` exports it as PEM.

JWKS responses honor `Cache-Control: max-age` (with a 5-minute fallback). An
unknown `kid` causes one forced refresh before `UNKNOWN_KEY_ID` is raised.

A successful refresh must contain two nonblank tokens and a valid requirement
and state for each of the five claims. An unreadable or incomplete success
response raises `SessionRefreshResponseError` before the client returns credentials.

Pydantic v2 models are generated from [`specs/session.yaml`](../../../../specs/session.yaml).
