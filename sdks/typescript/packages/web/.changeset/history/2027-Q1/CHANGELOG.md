# Changelog

## 0.3.1 (2027-01-01)

- Reclaim expired in-memory inquiries and sessions incrementally. Preserve live
  inquiries on a mismatch and protect replacement sessions from stale updates.
  Change intent: `4f4417ed-0da7-4b42-b2d9-51f2dcc29bc1` (patch).

- Reject missing or blank tokens before creating a session or redirecting after login.
  Change intent: `bfb43368-4881-4b32-a010-dcc104b06e01` (patch).

- Validate callback transport and whole-second cookie lifetimes at construction. Treat malformed cookies as missing.
  Change intent: `e67033fb-84bb-42d8-9cdc-8efefc716ae5` (patch).

- Update published dependency `@sudomimus/connect` from `5.2.1` to `6.0.0`.

- Update published dependency `@sudomimus/session` from `5.1.2` to `6.0.0`.

- Update published dependency `@sudomimus/token` from `4.3.0` to `4.3.1`.
