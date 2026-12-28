# @sudomimus/web

Server-side Connect login and application-session lifecycle. `ConnectWeb` provides
`start`, `callback`, `current`, and `logout` methods using Web `Request`/`Response`.
The browser receives only opaque cookie IDs. `hiddenKey`, access tokens, and
refresh tokens stay in `WebAuthStore`.

```ts
import { ConnectClient } from "@sudomimus/connect";
import { SessionClient } from "@sudomimus/session";
import { ConnectWeb, MemoryWebAuthStore } from "@sudomimus/web";

const web = new ConnectWeb({
  applicationAnchor: "my-app",
  callbackUrl: "https://my-app.example/auth/callback",
  afterLoginUrl: "/dashboard",
  afterLogoutUrl: "/",
  connect: new ConnectClient({ clientAuth: { applicationAnchor: "my-app", privateKeyPem } }),
  session: new SessionClient(),
  store: new MemoryWebAuthStore(), // development only
});
```

The callback URL must be permitted by the application's CALLBACK ReturnRule.
`start` and `logout` require POST with an `Origin` equal to the callback origin.
Implement `WebAuthStore` on a shared database or Redis for production;
`takePending` must be atomic, and `withSession` must serialize refreshes for the
same session across all instances. Set its session TTL no longer than the
underlying Sudomimus refresh-session lifetime. `current` returns credentials for
server use only; never serialize its result into a client component or page.

When redemption requires Basic Terms or current claim consent, or the
Inquiry's identity authority is stale, the callback clears the pending cookie
and redirects to `reauthenticationUrl`. It defaults to `afterLogoutUrl`.
Serve a sign-in page there with a form that POSTs to `start`.

## Stored sessions

Store the complete `StoredWebSession` returned by `withSession`, including its
`state`. Replace the record on each transition and preserve its original expiry.
Only `authenticated` records are eligible for `current` to return as a `WebSession`.

| State | Other stored fields | Behavior on the next read |
| --- | --- | --- |
| `authenticated` | `subject`, `accessToken`, `accessExpiresAt`, `refreshToken` | Use the verified token or refresh it near expiry. |
| `pending-verification` | `subject`, `pendingAccessToken`, `refreshToken` | Verify the replacement and check its subject before returning credentials. |
| `reauthentication-required` | `refreshToken` | Return `undefined` until a new sign-in. Only logout can use this token. |

If a refresh request fails before a response arrives, another read can retry.
A Basic Terms refusal or an unusable successful response, including missing
claim states, requires a new sign-in. The previous token may have been consumed.

If signing keys cannot be fetched after rotation, persist the new pair before
propagating the error. The next read retries verification. Logout can revoke
the replacement during the outage. A rejected token or changed subject clears
the record.

[Package release history](.changeset/history/)
