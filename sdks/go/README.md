# Sudomimus Go SDK

The [`token` package](token) parses and verifies Sudomimus JWTs. Its module
path is `github.com/sudomimus/sudomimus-go/v4`. To use a local checkout, point
a Go `replace` directive at `sdks/go`.

The Connect, Session, and Native packages are planned.

## Install

```bash
go get github.com/sudomimus/sudomimus-go/v4/token
```

## Usage

Fetch the Session JWKS from the configured endpoint for your application and
decode it into `token.ApplicationJWKS`. Bind the resolver to that application
and select the trusted key by its exact `kid`.

```go
import (
    "context"
    "fmt"

    "github.com/sudomimus/sudomimus-go/v4/token"
)

func verifyAccess(ctx context.Context, jwt, expectedAnchor string, keys token.ApplicationJWKS) (*token.AccessToken, error) {
    verifier := token.NewVerifier(func(_ context.Context, anchor, kid string) (string, error) {
        if anchor != expectedAnchor {
            return "", fmt.Errorf("unexpected application %q", anchor)
        }
        return keys.PublicKeyPEM(kid)
    })
    return verifier.VerifyAccessToken(ctx, jwt)
}
```

`VerifyAccessToken`, `VerifyRefreshToken`, and `VerifyWorkloadAccessToken` check
token type, audience and key ID presence, expiry, and the signature over the
original JWT segments. Workload tokens carry the pairwise actor at
`tok.Body.Actor.Subject` and the owner account at `tok.Body.Subject`.

A Session JWKS can contain RSA keys for `RS256` and AKP keys for `ML-DSA-44`
during rotation. Both algorithms work through the same resolver. Decoding the
JWKS validates key metadata, public parameters, the 32-key limit, and unique
key IDs. The resolver owns caching and can refresh the trusted JWKS once on
`token.ErrUnknownKeyID`. Existing resolvers may return RSA SubjectPublicKeyInfo
or PKCS #1 PEM. Go's RSA implementation accepts public exponents up to
2³¹ − 1. ML-DSA-44 keys use RFC 9881 SubjectPublicKeyInfo PEM.

Use `token.VerifyIDToken` with the platform's OIDC signing key for ID tokens.
Platform ID tokens use `RS256`.

## Development

```bash
make compile-go
make test-go
make coverage-go
```
