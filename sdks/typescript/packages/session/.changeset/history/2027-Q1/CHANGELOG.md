# Changelog

## 6.0.0 (2027-01-01)

- Reject incomplete token pairs before saving. Isolate stored credentials from caller edits and send only the access token for introspection.
  Change intent: `049a5814-7663-4de3-a53f-eae21fa49ffc` (patch).

- Export hasTokenPair and copyTokenPair for consistent token checks in Connect, Device, Session and Web.
  Change intent: `5ab9956f-1c13-4fbb-9bf0-e8aa63e65e4a` (minor).

- Include temporary UserInfo failures in the error union and reject invalid client JWT clocks and lifetimes.
  Change intent: `a075496c-3efd-49bc-a159-0606b86a6b5e` (major).

- Expose response checks and token storage through @sudomimus/session/public-client without loading Node signing or verification modules.
  Change intent: `b73b5693-0891-478d-9336-d8f235bc8cdd` (minor).

- Choose one signing provider. Validate health, introspection, revocation and error responses.
  Change intent: `da5cc149-af9f-4252-abdb-c92116c4839e` (major).

- Update published dependency `@sudomimus/token` from `4.3.0` to `4.3.1`.
