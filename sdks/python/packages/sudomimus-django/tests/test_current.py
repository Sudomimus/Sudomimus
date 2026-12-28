from __future__ import annotations

import json
import time
from types import SimpleNamespace
from unittest.mock import Mock, call, patch

import pytest
from sudomimus_django import ConnectDjango, DjangoLoginConfig, MemoryDjangoCredentialStore
from sudomimus_session import SessionApiError
from sudomimus_token import TokenError, TokenErrorCode


def _integration(session, store):
    settings = SimpleNamespace(SESSION_ENGINE="django.contrib.sessions.backends.db")
    with patch("sudomimus_django.integration.settings", settings):
        return ConnectDjango(
            DjangoLoginConfig("my-app", "https://example.test/callback", "/", "/"),
            Mock(),
            session,
            store,
        )


@pytest.fixture
def rotation():
    store = MemoryDjangoCredentialStore()
    store.put("id", {
        "state": "authenticated", "subject": "user",
        "access": "old", "refresh": "first", "expires": 1,
    }, 600)
    session = Mock()
    session.refresh.return_value = SimpleNamespace(accessToken="new", refreshToken="second")
    request = SimpleNamespace(session={"_sudomimus_session": "id"})
    return request, session, store


def test_key_lookup_failure_preserves_rotation_for_another_worker(rotation) -> None:
    request, session, store = rotation
    session.verify_access_token.side_effect = [
        SessionApiError(503),
        TimeoutError(),
        SimpleNamespace(body=SimpleNamespace(sub="user", exp=int(time.time()) + 3600)),
    ]

    with pytest.raises(SessionApiError):
        _integration(session, store).current(request)

    # Reconstruct another worker from the committed record only.
    record = store.update("id", lambda value: (value, json.dumps(value)))
    saved = json.loads(record)
    assert saved == {
        "state": "pending-verification", "subject": "user",
        "pending_access": "new", "refresh": "second",
    }
    recovered = MemoryDjangoCredentialStore()
    recovered.put("id", saved, 600)
    integration = _integration(session, recovered)
    with pytest.raises(TimeoutError):
        integration.current(request)

    expected = {"subject": "user", "access_token": "new"}
    assert integration.current(request) == expected
    assert integration.current(request) == expected
    session.refresh.assert_called_once()
    assert session.refresh.call_args.args[0].refreshToken == "first"
    assert session.verify_access_token.call_args_list == [call("new")] * 3


@pytest.mark.parametrize("wrong_subject", [False, True])
def test_rejected_replacement_clears_pending_credentials(rotation, wrong_subject: bool) -> None:
    request, session, store = rotation
    integration = _integration(session, store)
    session.verify_access_token.side_effect = [
        TimeoutError(),
        SimpleNamespace(body=SimpleNamespace(sub="other", exp=int(time.time()) + 3600))
        if wrong_subject
        else TokenError(TokenErrorCode.INVALID_SIGNATURE, "Invalid signature"),
    ]
    with pytest.raises(TimeoutError):
        integration.current(request)
    if wrong_subject:
        assert integration.current(request) is None
    else:
        with pytest.raises(TokenError):
            integration.current(request)
    assert integration.current(request) is None
    assert store.update("id", lambda value: (value, value)) is None
    session.refresh.assert_called_once()
