# @sudomimus/device

Application anchors use lowercase kebab case and contain 3 to 64 characters. Unknown polling error codes stop the poll with DeviceApiError. Only declared codes produce DeviceTokenApiError.

TypeScript SDK for the Sudomimus Device API: public-client device authorization
via `/device-authorize` and `/device-token`.

The Device API does not refresh tokens itself. A successful `/device-token`
returns a normal Sudomimus access/refresh pair; use `@sudomimus/session` for
later `/refresh`, `/logout`, `/introspect`, and `/revoke-all`.

`deviceAuthorize` may reject admission with a bodyless `429` when creation
budgets are exhausted or a bodyless `503` when admission counters are
unavailable. Both surface as `DeviceApiError` with an undefined `reason` and
`body`; back off before retrying.

`deviceToken` requires a nonblank application anchor, both nonblank tokens,
and a valid requirement and consent state for all five claims. Invalid
success data throws `TypeError` before the authenticator saves a pair.
The authenticator also rejects blank tokens passed to `seed`.

## Public client runtime

Device uses Fetch and AbortSignal. For an in-memory store without the Node.js
session client, import `InMemoryTokenStore` from
`@sudomimus/session/public-client`. The storage and response checks do not
verify signatures. The rotation example below uses the Node.js Session API.

## Browser approval

The client validates both verification URLs before returning authorization
details to display or open. Use HTTPS or loopback HTTP for local development
on `localhost`, `127.0.0.1`, or `[::1]`. If the server ends polling with
`access_denied`, a new browser authorization is required to try again. This
includes approval recorded before the account accepted the current Basic
Terms.

## Manual polling and manual storage

```ts
import { DeviceClient, DeviceTokenApiError } from "@sudomimus/device";

const client = new DeviceClient();
const auth = await client.deviceAuthorize({ applicationAnchor: "my-app" });

console.log(auth.userCode, auth.verificationUriComplete);

let interval = auth.interval;
while (true) {
    await new Promise((resolve) => setTimeout(resolve, interval * 1000));
    try {
        const tokens = await client.deviceToken({ deviceCode: auth.deviceCode });
        // Persist tokens.accessToken / tokens.refreshToken yourself.
        break;
    } catch (error) {
        if (!(error instanceof DeviceTokenApiError)) throw error;
        if (error.error === "authorization_pending") continue;
        if (error.error !== "slow_down") throw error;
        interval = error.interval ?? interval + 5;
    }
}
```

## Automatic polling with Connect-compatible storage

Automatic polling waits for the returned interval before the first exchange.
A missing or blank device code fails before the approval hooks run.
Restored authorizations also require a device code and positive integer
polling and expiry intervals. A finite `pollTimeoutSeconds` can shorten
the authorization lifetime but cannot extend it.

The authorization lifetime starts when the client receives the authorization
response. It counts the time spent displaying the code or opening the browser.
For split polling, pass the original client response to `pollForToken`.
The SDK tracks elapsed time locally, even when the authenticator uses a
different clock origin. For a restored response, pass
`receivedAt` in milliseconds on the same clock as `now`. A non-finite receipt
time raises a `RangeError` before polling.
A request that is already in flight can still finish when the polling deadline
passes. Cancel with the option `signal` to abort the request. A result that
arrives after cancellation is discarded.

```ts
import { InMemoryTokenStore, RotatingSessionClient, SessionClient } from "@sudomimus/session";
import { DeviceAuthenticator, DeviceClient } from "@sudomimus/device";

const store = new InMemoryTokenStore();
const device = new DeviceClient();
const auth = new DeviceAuthenticator(device, {
    store,
    openUrl: (url) => console.log("Open:", url),
});

const result = await auth.authorizeAndPoll({ applicationAnchor: "my-app" });
console.log("Sign-in completed.");

const session = new SessionClient();
const rotating = new RotatingSessionClient(session, store);
const accessToken = await rotating.refresh();
```

[Package release history](.changeset/history/)
