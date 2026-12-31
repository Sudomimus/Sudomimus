# sudomimus-django

Callback URLs must omit reserved inquiry parameters, including blank values. Incomplete pending records return HTTP 400 without consuming the login or attempting redemption.

Django integration for the ordinary Sudomimus Connect callback flow.

```python
from django.urls import path
from sudomimus_connect import ConnectClient, ConnectClientAuthWithKey
from sudomimus_session import SessionClient
from sudomimus_django import ConnectDjango, DjangoLoginConfig, MemoryDjangoCredentialStore

integration = ConnectDjango(
    DjangoLoginConfig(
        application_anchor="my-app",
        callback_url="https://my-app.example/auth/callback",
        after_login_url="/dashboard",
        after_logout_url="/",
    ),
    ConnectClient(client_auth=ConnectClientAuthWithKey(
        application_anchor="my-app", private_key_pem=private_key_pem,
    )),
    SessionClient(),
    MemoryDjangoCredentialStore(),  # development only
)

urlpatterns = [
    path("auth/start", integration.start),
    path("auth/callback", integration.callback),
    path("auth/logout", integration.logout),
]
```

If redemption returns a blank token, the callback raises `ValueError`
before creating a session. Start a new login to obtain a fresh callback.

Call `integration.current(request)` from a server view to obtain the current
sector subject and access token. It does not create a Django `User`; map the
pairwise subject to your own user record if needed. Use a server-side Django
session backend (database or cache), not signed-cookie sessions. For production,
implement `DjangoCredentialStore` with a shared database or Redis. Its `update`
method must serialize the callback across all workers for each session ID, so
concurrent refreshes cannot overwrite the rotated token. Keep Django's CSRF
middleware enabled for the POST start/logout views. The callback URL must be
permitted by the application's CALLBACK ReturnRule.

## Django compatibility

Use Django 5.2.20 or later on the 5.2 LTS series, 6.0.11 or later on 6.0,
or 6.1.4 or later on 6.1. These are the first releases in each series
that fix [CVE-2026-132092](https://github.com/advisories/GHSA-c7wh-8726-4mmj).
Use the latest patch release for your series.

Python 3.11 applications can stay on Django 5.2 LTS. Django 6.0 and 6.1
require Python 3.12 or later. If your application pins an older Django
release, update its constraints and regenerate its lockfile before upgrading
this integration.

## Store rotated credentials

On successful refresh, the server consumes the previous refresh token.
If signing-key retrieval fails, `current` saves the new pair before raising
the verification error. The next call retries verification of the same
access token. It returns the identity only after verification succeeds and
the subject matches. A token rejection clears the record and raises
`TokenError`. A different subject clears the record and returns `None`.
During a verification outage, `logout` can revoke the new refresh token.

Replace the stored `Credential` with the complete record from the `update`
callback. Preserve the store entry's original lifetime.

| State | Other stored fields | Behavior on the next read |
| --- | --- | --- |
| `authenticated` | `subject`, `access`, `expires`, `refresh` | Use the verified token or refresh it near expiry. |
| `pending-verification` | `subject`, `pending_access`, `refresh` | Verify the replacement before returning the identity. |
| `reauthentication-required` | `refresh` | Return `None` until a new sign-in. Only logout can use this token. |

Commit the record or deletion before returning the callback result unchanged.
An exception returned as a result is for the caller. Do not serialize it or
raise it inside the transaction. Ensure a later view error cannot roll back
the credential update.

## Reauthentication

When redemption requires Basic Terms or current claim consent, or the
Inquiry's identity authority is stale, the callback consumes the pending login
and redirects to `reauthentication_url`. It defaults to `after_logout_url`.
Serve a sign-in page there with a CSRF-protected POST to `start`.

If a refresh request fails before a response arrives, another read can retry.
A Basic Terms refusal or an unusable successful response, including missing
claim states, requires a new sign-in. The previous token may have been consumed.
