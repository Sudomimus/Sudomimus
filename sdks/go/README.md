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

```go
import (
    "context"

    "github.com/sudomimus/sudomimus-go/v4/token"
)

verifier := token.NewVerifier(func(ctx context.Context, applicationAnchor, keyID string) (string, error) {
    // Fetch/cache Session JWKS and return the PEM key matching keyID.
    return myCache.Get(applicationAnchor, keyID)
})

tok, err := verifier.VerifyAccessToken(ctx, jwt)
if err != nil {
    var terr *token.Error
    if errors.As(err, &terr) {
        // Also includes MISSING_KEY_ID / UNKNOWN_KEY_ID for JWKS selection.
    }
    return err
}
fmt.Println(tok.Body.Subject, tok.Body.SessionID, tok.Body.Audience)
```

`VerifyWorkloadAccessToken` validates Agent/Automation tokens and exposes the
pairwise actor at `tok.Body.Actor.Subject` while `tok.Body.Subject` identifies
the owner Account.

The verifier performs, in order: parse → `typ` matches the Sudomimus
access/refresh media type → payload `aud` and header `kid` are non-empty →
expiration in the future → RSA-SHA256 signature
against `resolver(aud, kid)`. `ApplicationJSONWebKey.PublicKeyPEM` converts
Session RSA JWKs for the resolver. The verifier does not cache results.

## Development

```bash
make compile-go
make test-go
make coverage-go
```
