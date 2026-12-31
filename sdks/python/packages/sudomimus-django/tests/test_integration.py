from __future__ import annotations

import json
import time
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
from unittest.mock import Mock

import django
import httpx
import pytest
from django.conf import settings

pytestmark = pytest.mark.integration

if not settings.configured:
    settings.configure(
        SECRET_KEY="test-secret",
        SESSION_ENGINE="django.contrib.sessions.backends.cache",
        CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
        ALLOWED_HOSTS=["example.test"],
    )
    django.setup()

from django.contrib.sessions.middleware import SessionMiddleware  # noqa: E402
from django.test import RequestFactory  # noqa: E402
from sudomimus_connect import ConnectApiError  # noqa: E402
from sudomimus_django import (  # noqa: E402
    ConnectDjango,
    DjangoLoginConfig,
    MemoryDjangoCredentialStore,
)
from sudomimus_session import SessionApiError, SessionClient  # noqa: E402


def _request(method: str, path: str, session=None):
    request = getattr(RequestFactory(), method.lower())(path)
    SessionMiddleware(lambda _: None).process_request(request)
    if session is not None:
        request.session = session
    return request


@pytest.mark.parametrize("query", ["exposure-key=", "confirmation-key", "x=&exposure-key"])
def test_reserved_callback_names_include_blanks(query: str) -> None:
    with pytest.raises(ValueError, match="Inquiry keys"):
        DjangoLoginConfig("my-app", "https://example.test/auth?" + query, "/", "/")


@pytest.mark.parametrize(
    "damage", [{"hidden": " "}, {"expires": "later"}, {"expires": float("inf")}, {}]
)
def test_invalid_pending_callback_is_not_consumed(damage: dict) -> None:
    connect = Mock()
    integration = ConnectDjango(
        DjangoLoginConfig("my-app", "https://example.test/auth?x=", "/", "/"),
        connect, Mock(), Mock(),
    )
    request = _request("GET", "/auth?exposure-key=exp&confirmation-key=cnf")
    pending = {"exposure": "exp", "hidden": "hid", "expires": time.time() + 60}
    if not damage:
        del pending["hidden"]
    pending.update(damage)
    request.session["_sudomimus_pending"] = pending
    assert integration.callback(request).status_code == 400
    assert request.session["_sudomimus_pending"] is pending
    connect.redeem.assert_not_called()


def test_incomplete_redemption_does_not_create_session() -> None:
    connect = Mock()
    connect.establish.return_value = SimpleNamespace(exposureKey="exp_one", hiddenKey="hid_secret")
    connect.redeem.return_value = SimpleNamespace(accessToken="access-1", refreshToken=" ")
    store = Mock()
    integration = ConnectDjango(
        DjangoLoginConfig("my-app", "https://example.test/auth/callback", "/home", "/"),
        connect,
        Mock(),
        store,
    )
    start = _request("POST", "/auth/start")
    integration.start(start)
    callback = _request(
        "GET", "/auth/callback?exposure-key=exp_one&confirmation-key=cnf_one", start.session
    )
    with pytest.raises(ValueError, match="nonblank"):
        integration.callback(callback)
    store.put.assert_not_called()


def test_login_refresh_and_logout() -> None:
    connect = Mock()
    connect.establish.return_value = SimpleNamespace(exposureKey="exp_one", hiddenKey="hid_secret")
    connect.redeem.return_value = SimpleNamespace(accessToken="access-1", refreshToken="refresh-1")
    session = Mock()
    session.verify_access_token.side_effect = [
        SimpleNamespace(body=SimpleNamespace(sub="subject", exp=int(time.time()) + 1)),
        SimpleNamespace(body=SimpleNamespace(sub="subject", exp=int(time.time()) + 3600)),
    ]
    session.refresh.return_value = SimpleNamespace(accessToken="access-2", refreshToken="refresh-2")
    integration = ConnectDjango(
        DjangoLoginConfig("my-app", "https://example.test/auth/callback", "/home", "/"),
        connect,
        session,
        MemoryDjangoCredentialStore(),
    )

    start = _request("POST", "/auth/start")
    response = integration.start(start)
    assert response.status_code == 302
    assert "exposure-key=exp_one" in response["Location"]
    assert "hid_secret" not in response["Location"]

    callback = _request(
        "GET", "/auth/callback?exposure-key=exp_one&confirmation-key=cnf_one", start.session
    )
    assert integration.callback(callback).status_code == 302
    assert integration.callback(callback).status_code == 400
    connect.redeem.assert_called_once()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(integration.current, [callback, callback]))
    assert results == [
        {"subject": "subject", "access_token": "access-2"},
        {"subject": "subject", "access_token": "access-2"},
    ]
    assert session.refresh.call_count == 1
    logout = _request("POST", "/auth/logout", callback.session)
    assert integration.logout(logout).status_code == 302
    session.logout.assert_called_once()
    assert integration.current(logout) is None


@pytest.mark.parametrize(
    ("status", "reason"),
    [
        (403, "LegalAgreementRequired"),
        (403, "ClaimConsentRequired"),
        (409, "AuthorizationArtifactStale"),
    ],
)
def test_new_sign_in_preserves_logout_authority(status: int, reason: str) -> None:
    connect = Mock()
    connect.establish.side_effect = [
        SimpleNamespace(exposureKey="exp_one", hiddenKey="hid_one"),
        SimpleNamespace(exposureKey="exp_two", hiddenKey="hid_two"),
    ]
    connect.redeem.side_effect = [
        ConnectApiError(status, reason, None),
        SimpleNamespace(accessToken="access-1", refreshToken="refresh-1"),
    ]
    session = Mock()
    session.verify_access_token.return_value = SimpleNamespace(
        body=SimpleNamespace(sub="subject", exp=1)
    )
    session.refresh.side_effect = [
        SessionApiError(403, "Layer2Denied", None),
        SessionApiError(403, "LegalAgreementRequired", None),
    ]
    integration = ConnectDjango(
        DjangoLoginConfig(
            "my-app", "https://example.test/auth/callback", "/home", "/",
            reauthentication_url="/sign-in",
        ),
        connect,
        session,
        MemoryDjangoCredentialStore(),
    )

    start = _request("POST", "/auth/start")
    integration.start(start)
    first = _request(
        "GET", "/auth/callback?exposure-key=exp_one&confirmation-key=cnf_one", start.session
    )
    response = integration.callback(first)
    assert response.status_code == 302
    assert response["Location"] == "/sign-in"
    assert integration.callback(first).status_code == 400

    integration.start(start)
    second = _request(
        "GET", "/auth/callback?exposure-key=exp_two&confirmation-key=cnf_two", start.session
    )
    assert integration.callback(second)["Location"] == "/home"
    with pytest.raises(SessionApiError, match="Layer2Denied"):
        integration.current(second)
    assert integration.current(second) is None
    assert integration.current(second) is None
    assert session.refresh.call_count == 2

    logout = _request("POST", "/auth/logout", second.session)
    assert integration.logout(logout).status_code == 302
    session.logout.assert_called_once()
    assert session.logout.call_args.args[0].refreshToken == "refresh-1"
    assert integration.logout(logout).status_code == 302
    session.logout.assert_called_once()


@pytest.mark.parametrize("invalid", ["blank token", "invalid JSON", "missing claims"])
def test_invalid_rotation_requires_sign_in_and_keeps_logout_authority(invalid: str) -> None:
    store = MemoryDjangoCredentialStore()
    store.put("id", {
        "state": "authenticated", "subject": "user",
        "access": "old", "refresh": "first", "expires": 1,
    }, 600)
    calls = []

    def respond(request: httpx.Request) -> httpx.Response:
        calls.append((request.url.path, json.loads(request.content)))
        if request.url.path == "/logout":
            return httpx.Response(200, json={"revoked": True})
        if invalid == "missing claims":
            return httpx.Response(200, json={"accessToken": "a", "refreshToken": "second"})
        if invalid == "invalid JSON":
            return httpx.Response(200, content=b"{")
        claims = {
            name: {"requirement": "OFF", "state": "UNKNOWN"}
            for name in ("email", "firstName", "lastName", "avatar", "avatarAnimation")
        }
        return httpx.Response(200, json={"accessToken": "a", "refreshToken": " ", "claims": claims})

    with httpx.Client(transport=httpx.MockTransport(respond)) as client:
        integration = ConnectDjango(
            DjangoLoginConfig("my-app", "https://example.test/auth/callback", "/home", "/"),
            Mock(),
            SessionClient(http_client=client),
            store,
        )
        request = _request("GET", "/")
        request.session["_sudomimus_session"] = "id"

        assert integration.current(request) is None
        assert store.update("id", lambda value: (value, value)) == {
            "state": "reauthentication-required", "refresh": "first",
        }
        assert integration.current(request) is None
        assert calls == [("/refresh", {"refreshToken": "first"})]

        logout = _request("POST", "/auth/logout", request.session)
        assert integration.logout(logout).status_code == 302
        assert calls == [
            ("/refresh", {"refreshToken": "first"}),
            ("/logout", {"refreshToken": "first"}),
        ]
        assert store.update("id", lambda value: (value, value)) is None
