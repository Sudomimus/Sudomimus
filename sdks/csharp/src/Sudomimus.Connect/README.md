# Sudomimus.Connect

Establishment rejects empty narrowing lists and mismatched constraint payloads before signing. Omit unused lists. Realized polls require a nonblank confirmation key and redemption requires both tokens.

.NET SDK for the Sudomimus Connect API. Connect owns the initial browser
inquiry lifecycle:

- `EstablishAsync`
- `StatusPollAsync`
- `RedeemAsync`
- `InfoAsync`

Use [`Sudomimus.Session`](../Sudomimus.Session) after `RedeemAsync` for
`RefreshAsync`, `IntrospectAsync`, `LogoutAsync`, and `RevokeAllAsync`.

```csharp
using Sudomimus.Connect;

var client = new ConnectClient(new ConnectClientOptions
{
    ClientAuth = new ConnectClientAuthWithKey
    {
        ApplicationAnchor = "anchor-xxx",
        PrivateKeyPem = File.ReadAllText("client-auth.pem"),
    },
});

var inquiry = await client.EstablishAsync(new EstablishRequest
{
    ApplicationAnchor = "anchor-xxx",
});
```

`/establish` requires a client-auth JWT with audience `sudomimus-connect`.
Pass `ConnectClientOptions.ClientAuth` to let the SDK sign it, or provide a
BYO signer through `ConnectClientAuthWithSigner`.

`ConnectClient` also exposes `VerifyAccessTokenAsync` and
`VerifyRefreshTokenAsync`, which delegate to the Session JWKS-backed verifier.
JWKS responses are cached per client instance and selected using the JWT
`kid`. If you only need JWT verification, depend on `Sudomimus.Token` directly.
