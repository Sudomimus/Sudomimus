# sudomimus-device

Python SDK for the Sudomimus Device API: public-client device authorization via
`/device-authorize` and `/device-token`.

The Device API does not refresh tokens itself. A successful `/device-token`
returns a normal Sudomimus access/refresh pair; use `sudomimus-session` for
later `/refresh`, `/logout`, `/introspect`, and `/revoke-all`.

`device_authorize` may reject admission with a bodyless `429` when creation
budgets are exhausted or a bodyless `503` when admission counters are
unavailable. Both raise `DeviceApiError` with `reason` and `body` set to
`None`; back off before retrying.

## Browser approval

The client validates both verification URLs before returning authorization
details to display or open. Use HTTPS or loopback HTTP for local development
on `localhost`, `127.0.0.1`, or `[::1]`. If the server ends polling with
`access_denied`, a new browser authorization is required to try again. This
includes approval recorded before the account accepted the current Basic
Terms.

## Manual polling and manual storage

```python
import time

from sudomimus_device import (
    DeviceAuthorizeRequest,
    DeviceClient,
    DeviceTokenApiError,
    DeviceTokenRequest,
)

client = DeviceClient()
auth = client.device_authorize(DeviceAuthorizeRequest(applicationAnchor="my-app"))
print(auth.userCode, auth.verificationUriComplete)

interval = auth.interval
while True:
    time.sleep(interval)
    try:
        tokens = client.device_token(DeviceTokenRequest(deviceCode=auth.deviceCode))
        # Persist tokens.accessToken / tokens.refreshToken yourself.
        break
    except DeviceTokenApiError as exc:
        if exc.error == "authorization_pending":
            continue
        if exc.error != "slow_down":
            raise
        interval = exc.interval or interval + 5
```

## Automatic polling with Connect-compatible storage

With a token store, both polling clients reject blank tokens with
`ValueError` before replacing the saved pair.

Automatic polling waits for the returned interval before the first exchange.
The authorization lifetime starts when the client receives the authorization
response. It counts the time spent displaying the code or opening the browser.
For split polling, pass the original client response to `poll_for_token`.
The SDK tracks elapsed time for each response instance, even when the
authenticator uses a different clock origin. If you copy or restore the
response, pass the original `received_at` in seconds on the same clock as
`now`. A non-finite receipt time raises a `ValueError` before polling.
A request that is already in flight can still finish when the polling deadline
passes.

```python
from sudomimus_session import InMemoryTokenStore, RotatingSessionClient, SessionClient
from sudomimus_device import DeviceAuthenticator, DeviceAuthorizeRequest, DeviceClient

store = InMemoryTokenStore()
device = DeviceAuthenticator(
    DeviceClient(),
    store=store,
    open_url=lambda url, auth: print("Open:", url),
)

result = device.authorize_and_poll(DeviceAuthorizeRequest(applicationAnchor="my-app"))
print("Sign-in completed.")

rotating = RotatingSessionClient(SessionClient(), store)
access_token = rotating.refresh()
```

Async variants are available as `AsyncDeviceClient` and
`AsyncDeviceAuthenticator`.
