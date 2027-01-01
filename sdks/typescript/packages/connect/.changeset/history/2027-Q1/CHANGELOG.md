# Changelog

## 6.0.0 (2027-01-01)

- Validate claim times and application anchors, sign only the four establish fields and reject realized polls without confirmation.
  Change intent: `76cc79af-4b03-4a93-b599-7dc4a6770826` (patch).

- Choose one signing provider. Establishment validates lists, provider anchors and Steam IDs before signing and redemption requires complete claims.
  Change intent: `c51e8a28-9cef-40e5-93ab-fdf677741b91` (major).

- Update published dependency `@sudomimus/session` from `5.1.2` to `6.0.0`.

- Update published dependency `@sudomimus/token` from `4.3.0` to `4.3.1`.
