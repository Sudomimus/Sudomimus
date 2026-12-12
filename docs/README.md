# Sudomimus

Open-source SDKs for the [Sudomimus](https://sudomimus.com) authentication and authorization platform.

## SDK status

The table links to implementations in this checkout. Package READMEs describe
this source revision. Registry releases can differ, including the response
fields and session handling available in a given version. Use the README shipped
with the installed package and check the [publishing guide](sdk-publishing.md)
before relying on a workspace change.

| Capability | TypeScript | Python | C# / .NET | Go | Java |
| --- | --- | --- | --- | --- | --- |
| Browser login (Connect) | [Connect](../sdks/typescript/packages/connect) | [Connect](../sdks/python/packages/sudomimus-connect) | [Connect](../sdks/csharp/src/Sudomimus.Connect) | — | — |
| Public device authorization | [Device](../sdks/typescript/packages/device) | [Device](../sdks/python/packages/sudomimus-device) | — | — | — |
| Direct native login | [Native](../sdks/typescript/packages/native) | [Native](../sdks/python/packages/sudomimus-native) | [Native](../sdks/csharp/src/Sudomimus.Native) | — | — |
| Session management | [Session](../sdks/typescript/packages/session) | [Session](../sdks/python/packages/sudomimus-session) | [Session](../sdks/csharp/src/Sudomimus.Session) | — | — |
| Token parsing and verification | [Token](../sdks/typescript/packages/token) | [Token](../sdks/python/packages/sudomimus-token) | [Token](../sdks/csharp/src/Sudomimus.Token) | [v4/token](../sdks/go/README.md#install) | [sudomimus-token](../sdks/java/token) |

## Framework integrations

[Next.js App Router](../sdks/typescript/packages/nextjs), [React Router Framework Mode](../sdks/typescript/packages/react-router), [Nuxt Node/Nitro](../sdks/typescript/packages/nuxt) and [Django](../sdks/python/packages/sudomimus-django) provide stable integrations for the Connect callback and Session APIs. The TypeScript integrations share [`@sudomimus/web`](../sdks/typescript/packages/web) for session rotation and durable storage.

## Repository layout

See the development guides for [TypeScript](../sdks/typescript/README.md), [Python](../sdks/python/README.md), [Go](../sdks/go/README.md) and [Java](../sdks/java/README.md). C# packages are under [sdks/csharp/src](../sdks/csharp/src/). The [examples](../examples/README.md) cover end-to-end integrations, and the [publishing guide](sdk-publishing.md) covers registry releases.

## API schemas

Public API contracts live in [`specs/`](../specs) as hand-maintained OpenAPI 3.1 documents. The TypeScript and Python workspaces generate models for the APIs they cover. SDK client implementations and token-verification models are maintained in source.

C# and Java use hand-written models to keep native types and serialization
attributes in their public APIs. Their contract tests compare mapped field
names with OpenAPI. C# also checks required fields and selected enums.
Review variant payloads separately when changing a discriminated union.

`specs/` is a git submodule tracking [`sudomimus/sudomimus-spec`](https://github.com/sudomimus/sudomimus-spec), shared with the internal platform repository. Clone with submodules so the spec files are present:

```
git clone --recurse-submodules https://github.com/sudomimus/sudomimus.git
# or, in an existing checkout:
git submodule update --init --recursive
```

## Update to API contract 5.0 in this checkout

Connect, Session, Device, and Native use `claims.avatar` and
`claims.avatarAnimation` in token issuance responses. Update consumers that
read `staticAvatar` or `animatedAvatar`. The animation state describes a
subordinate disclosure preference and does not block admission. Use Session
`/userinfo` for profile values and `/claim-state` for live policy and consent.
Those endpoints use `picture` and `picture_animated`.

Handle `LegalAgreementRequired` by starting a new browser sign-in when
Connect redemption or Session refresh requires Basic Terms. Native Steam
clients present the complete versioned document inside the client. The Native
package guides describe the separate browser step for AccessKey and PublicKey.

## Application token signing

Session contract 5.2 supports RS256 (RSA) and ML-DSA-44 (AKP) in the same
application JWKS. The TypeScript, Python, C#, Go and Java token verifiers
support both algorithms. Use a release or source revision with mixed-key
support in every verifier before prepublishing an ML-DSA-44 key. Older clients
may reject the new public key as soon as it appears.

Select the key for each Account access, Workload access, and refresh token by
its own `kid` in the configured application's JWKS. Require the protected
`alg` to match that key. During rotation, one refresh response can contain an
access token signed by the new key and a refresh token signed by the previous
key. Persist the exact pair returned. HTTP 503 supplies no replacement pair.

## OpenID Connect token helpers

Use the Token SDK to verify an ID Token against the provider RSA public key.
Pass the expected issuer, audience, and nonce for the pending sign-in. For a
Hybrid authorization response, pass the returned code and access token when
present to check the signed `c_hash` and `at_hash`. The helper requires a match
for each supplied value. Use an OIDC relying-party library for discovery,
authorization response state, and signed UserInfo.

## Contributing

See [CONTRIBUTING.md](../CONTRIBUTING.md).

## License

[MIT](../LICENSE)
