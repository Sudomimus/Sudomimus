# Changelog

## 5.1.1 (2026-12-13)

- Wait for any active refresh to finish before clearing a session on logout.
  Change intent: `02b3d3c8-ca7e-4012-aff8-5fedebba13fe` (patch).

- Align SessionPaths with the refresh contract. An identity authority change during rotation returns RefreshTokenRevoked instead of HTTP 409.
  Change intent: `3796d6f2-0817-4065-89b1-8226ed820d06` (patch).

## 5.1.0 (2026-12-03)

- Verify RS256 and ML-DSA-44 application tokens with mixed RSA and AKP key sets, including refresh responses that span a signing-key change.
  Change intent: `bdfbc60f-696f-4108-b5e0-3b05d818624b` (minor).

- Update published dependency `@sudomimus/token` from `4.2.0` to `4.3.0`.

Release tracking starts at manifest version `5.0.0`.
