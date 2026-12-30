# Changelog

## 0.3.0 (2026-12-30)

- Distinguish unusable refresh responses from transport failures. Require a new web sign-in and keep the previous refresh token only for logout.
  Change intent: `b965bf11-16d0-403e-8da8-278aaf88ce04` (patch).

- Use a state field in StoredWebSession. Custom stores must replace each record with the authenticated, pending-verification, or reauthentication-required value returned by withSession.
  Change intent: `b97f8db8-b2e4-4e05-a068-c149fde32eaa` (minor).

- Update published dependency `@sudomimus/connect` from `5.2.0` to `5.2.1`.

- Update published dependency `@sudomimus/session` from `5.1.1` to `5.1.2`.

## 0.2.3 (2026-12-14)

- Update published dependency `@sudomimus/connect` from `5.1.1` to `5.2.0`.

## 0.2.2 (2026-12-13)

- Retry verification without replaying a consumed refresh token. Custom server-side stores should preserve the optional pendingAccessToken field.
  Change intent: `b70084c3-4c98-4bd5-b6b1-93169fafc711` (patch).

- Update published dependency `@sudomimus/connect` from `5.1.0` to `5.1.1`.

- Update published dependency `@sudomimus/session` from `5.1.0` to `5.1.1`.

## 0.2.1 (2026-12-03)

- Update published dependency `@sudomimus/connect` from `5.0.0` to `5.1.0`.

- Update published dependency `@sudomimus/session` from `5.0.0` to `5.1.0`.

Release tracking starts at manifest version `0.2.0`.
