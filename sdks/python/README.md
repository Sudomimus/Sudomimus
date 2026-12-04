# Sudomimus Python SDKs

The Python SDKs require Python 3.11 or newer and use a uv workspace.

## Packages

| Package | Spec | Purpose |
| --- | --- | --- |
| [`sudomimus-connect`](packages/sudomimus-connect) | [`specs/connect.yaml`](../../specs/connect.yaml) | Inquiry lifecycle (Establish / StatusPoll / Redeem / Info) |
| [`sudomimus-device`](packages/sudomimus-device) | [`specs/device.yaml`](../../specs/device.yaml) | Device authorization for public clients (DeviceAuthorize / DeviceToken) |
| [`sudomimus-token`](packages/sudomimus-token) | — (hand-written) | Parse and verify Sudomimus access / refresh JWTs |
| [`sudomimus-native`](packages/sudomimus-native) | [`specs/native.yaml`](../../specs/native.yaml) | Direct issue with a Steam ticket, access key or public-key assertion |
| [`sudomimus-session`](packages/sudomimus-session) | [`specs/session.yaml`](../../specs/session.yaml) | Session lifecycle (Refresh / Introspect / Logout / RevokeAll) |

## Framework integrations

| Package | Purpose |
| --- | --- |
| [`sudomimus-django`](packages/sudomimus-django) | Django session integration for ordinary Connect login |

## Develop

```bash
cd sdks/python
uv sync
uv run python tasks.py generate
uv run ruff check
uv run pytest
```

From the repository root, run `make typecheck-py` for type checks or `make coverage-py` for coverage.

The [Python CI workflow](../../.github/workflows/ci-python.yml) verifies the generated output.
