# sudomimus-token

Python SDK for parsing and verifying Sudomimus Account access, Workload access,
and refresh JWTs.

Sudomimus 4.1 application tokens use an exact JOSE header (`alg`, `kid`,
`typ`); registered claims live in the payload. Access payloads carry `sub`,
`sid`, and `jti`; refresh payloads carry `sid`, `jti`, and `rotationVersion`
without a user identifier. The verifier checks structure, token media type,
audience, expiration, and the signature against the public key selected from
Session JWKS by application anchor and `kid`. The application verifier accepts
RS256 with an RSA key or ML-DSA-44 with an AKP key.
A custom resolver can return `ApplicationVerificationKey.from_jwk(jwk)` to
bind `kid` and `alg` to the trusted key. Existing PEM resolvers also work.
The SDK requires `cryptography>=48`, the first series whose standard wheels
support ML-DSA. Custom OpenSSL builds need OpenSSL 3.5 or later.
[Upstream release notes](https://cryptography.io/en/48.0.0/changelog/).

## Install

```bash
pip install sudomimus-token
```

## Usage

```python
from sudomimus_token import ApplicationVerificationKey, TokenVerifier

def resolve_public_key(application_anchor: str, key_id: str) -> ApplicationVerificationKey:
    jwk = trusted_keys[application_anchor][key_id]
    return ApplicationVerificationKey.from_jwk(jwk)

verifier = TokenVerifier(resolve_public_key)
access = verifier.verify_access_token(jwt)
print(access.body.sub, access.body.sid, access.body.aud)
```

Use `verify_workload_access_token` for Agent/Automation tokens; `body.sub` is
the owner Account subject and `body.act.sub` is the pairwise Workload actor.

Async callers use `AsyncTokenVerifier` with an awaitable resolver:

```python
from sudomimus_token import AsyncTokenVerifier

verifier = AsyncTokenVerifier(resolve_public_key_async)
access = await verifier.verify_access_token(jwt)
```

Verification failures raise `TokenError` with a `code` drawn from
`TokenErrorCode` (`INVALID_JWT`, `WRONG_TOKEN_TYPE`, `MISSING_AUDIENCE`,
`MISSING_KEY_ID`, `UNKNOWN_KEY_ID`, `EXPIRED`, `INVALID_SIGNATURE`).

For read-only inspection without trust decisions, use `parse_access_token`,
`parse_refresh_token`, or `peek_header`.

## License

[MIT](../../../../LICENSE)
