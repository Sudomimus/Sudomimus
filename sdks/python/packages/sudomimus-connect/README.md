# sudomimus-connect

Both clients check callback transport and the 2048-byte limit before signing. STATUS_POLL and REVEAL take empty payloads. Redemption rejects blank credentials before returning a pair.

A custom signer for `ConnectClient` must return a string synchronously.
`AsyncConnectClient` also accepts a signer that returns an awaitable string.

Python SDK for the Sudomimus Connect API. Connect owns the initial browser
inquiry lifecycle:

- `establish`
- `status_poll`
- `redeem`
- `info`

Use [`sudomimus-session`](../sudomimus-session) after `redeem` for `/refresh`,
`/introspect`, `/logout`, and `/revoke-all`.

```python
from sudomimus_connect import (
    ConnectClient,
    ConnectClientAuthWithKey,
    EstablishRequest,
    RedeemRequest,
    ReturnMethodDeclaration,
    ReturnMethodStatusPoll,
    StatusPollRequest,
)

with ConnectClient(
    client_auth=ConnectClientAuthWithKey(
        application_anchor="my-app",
        private_key_pem=private_key_pem,
    )
) as client:
    inquiry = client.establish(
        EstablishRequest(
            applicationAnchor="my-app",
            returnMethods=[
                ReturnMethodDeclaration(
                    root=ReturnMethodStatusPoll(type="STATUS_POLL", payload={})
                )
            ],
        )
    )
    status = client.status_poll(
        StatusPollRequest(exposureKey=inquiry.exposureKey, hiddenKey=inquiry.hiddenKey)
    )
    if status.root.status == "REALIZED":
        tokens = client.redeem(
            RedeemRequest(
                exposureKey=inquiry.exposureKey,
                hiddenKey=inquiry.hiddenKey,
                confirmationKey=status.root.confirmationKey,
            )
        )
```

`/establish` requires a client-auth JWT with audience `sudomimus-connect`.
Pass `client_auth` to let the SDK sign it, or provide a BYO signer.

`ConnectClient` also exposes `verify_access_token` and `verify_refresh_token`,
which delegate to the Session JWKS-backed verifier. JWKS responses are cached
per client instance and keys are selected using the JWT `kid`. If you only
need JWT verification, depend on
[`sudomimus-token`](../sudomimus-token) directly.

Pydantic v2 models are generated from
[`specs/connect.yaml`](../../../../specs/connect.yaml).
