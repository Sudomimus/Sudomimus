# sudomimus-django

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

Call `integration.current(request)` from a server view to obtain the current
sector subject and access token. It does not create a Django `User`; map the
pairwise subject to your own user record if needed. Use a server-side Django
session backend (database or cache), not signed-cookie sessions. For production,
implement `DjangoCredentialStore` with a shared database or Redis. Its `update`
method must serialize the callback across all workers for each session ID, so
concurrent refreshes cannot overwrite the rotated token. Keep Django's CSRF
middleware enabled for the POST start/logout views. The callback URL must be
permitted by the application's CALLBACK ReturnRule.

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
