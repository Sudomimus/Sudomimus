# @sudomimus/connect

Configure exactly one signing provider, either signer or privateKeyPem. Both the constructor and TypeScript reject mixed configuration. Omit unused narrowing lists. The client checks supplied lists, Steam IDs and required connectors before signing. Redemption requires complete claims.

TypeScript SDK for the Sudomimus Connect API. Connect owns the initial browser
inquiry lifecycle:

- `establish`
- `statusPoll`
- `redeem`
- `info`

Use [`@sudomimus/session`](../session) after `redeem` for `/refresh`,
`/introspect`, `/logout`, and `/revoke-all`.

```typescript
import { ConnectClient, RETURN_METHOD } from "@sudomimus/connect";

const client = new ConnectClient({
    clientAuth: {
        applicationAnchor: "your-app-anchor",
        privateKeyPem,
    },
});

const inquiry = await client.establish({
    applicationAnchor: "your-app-anchor",
    returnMethods: [{ type: RETURN_METHOD.STATUS_POLL, payload: {} }],
});

const status = await client.statusPoll({
    exposureKey: inquiry.exposureKey,
    hiddenKey: inquiry.hiddenKey,
});

if (status.status === "REALIZED") {
    const tokens = await client.redeem({
        exposureKey: inquiry.exposureKey,
        hiddenKey: inquiry.hiddenKey,
        confirmationKey: status.confirmationKey,
    });
    console.log("Sign-in completed.");
}
```

`/establish` requires a client-auth JWT with audience `sudomimus-connect`.
The request's application anchor must match `clientAuth.applicationAnchor`.
The built-in and external signer paths use the same serialized request as
the HTTP client. Only the anchor, authentication constraints, realize
constraints and return methods are sent. Client JWTs require a valid clock
and a finite, positive lifetime within the configured limit.

A pending status has no confirmation key. `statusPoll` throws a `TypeError`
if a realized reply lacks a nonblank confirmation key.

`ConnectClient` also exposes `verifyAccessToken`, `verifyRefreshToken`, and
`verifyWorkloadAccessToken`. These use Session's
`/applications/{applicationAnchor}/jwks.json` endpoint and cache the JWKS
per client instance. During an RS256 or ML-DSA-44 rotation, verification
selects each token's key by `kid` and checks the protected algorithm.
If you only need JWT verification, depend on
[`@sudomimus/token`](../token) directly.

Generated request and response types come from
[`specs/connect.yaml`](../../../../specs/connect.yaml).

[Package release history](.changeset/history/)
