# Changelog

## 5.0.5 (2027-01-01)

- Reject successful issuance responses with an incomplete token pair, application anchor, or claim state.
  Change intent: `3042c0af-a9f8-4819-a55c-8fa8cfffc067` (patch).

- Reject nonfinite polling timeouts and authorizations without a polling code before starting the poll loop.
  Change intent: `47535a42-f7e2-4758-a5fe-e9f28744b3fc` (patch).

- Check application anchors and treat unrecognized device errors as terminal.
  Change intent: `eb289d58-d2e2-4567-816e-176c2868b2e5` (patch).

- Use the public-client entry for Device authorization and token storage so Fetch clients bundle without Node built-ins.
  Change intent: `f474cef5-38f9-4d19-abc2-53cdee375507` (patch).

- Update published dependency `@sudomimus/session` from `5.1.2` to `6.0.0`.
