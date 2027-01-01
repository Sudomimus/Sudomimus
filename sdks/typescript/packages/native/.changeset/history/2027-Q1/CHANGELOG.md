# Changelog

## 6.0.0 (2027-01-01)

- Reject successful issuance responses with an incomplete token pair, application anchor, or claim state.
  Change intent: `3042c0af-a9f8-4819-a55c-8fa8cfffc067` (patch).

- Expose generic, denial and conflict error bodies. Narrow the body before accessing an errand or agreement.
  Change intent: `3b8124ae-8d1e-4d55-93da-68c4a6cd3236` (major).

- Validate access key fields and withhold invalid or expired recovery actions.
  Change intent: `7d178816-4cae-45df-917e-6f1924576481` (patch).
