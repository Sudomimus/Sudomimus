# Changelog

## 5.1.2 (2026-12-30)

- Reject refresh responses with missing or invalid claim states before storing credentials.
  Change intent: `016a8383-b12b-450a-b98b-171fa624cacc` (patch).

- Reject incomplete refresh responses before saving credentials so logout can still revoke the prior session.
  Change intent: `1e90bce7-78d0-4331-93a9-d0f89a4d5a05` (patch).

- Preserve the HTTP status when the error body is unreadable or is not a JSON object so a 401 still clears the web session.
  Change intent: `5c04a2f6-003b-4498-848e-ae34464950a4` (patch).

- Distinguish unusable refresh responses from transport failures. Require a new web sign-in and keep the previous refresh token only for logout.
  Change intent: `b965bf11-16d0-403e-8da8-278aaf88ce04` (patch).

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
