"""Tests for TokenStore + RotatingSessionClient."""

from __future__ import annotations

import asyncio
import json
from collections.abc import Awaitable, Callable
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest.mock import patch

import httpx
import pytest
from sudomimus_session import (
    AsyncInMemoryTokenStore,
    AsyncRotatingSessionClient,
    AsyncSessionClient,
    InMemoryTokenStore,
    RotatingSessionClient,
    SessionApiError,
    SessionClient,
    SessionConfigError,
    TokenPair,
)

Handler = Callable[[httpx.Request], httpx.Response]


def _claims() -> dict[str, dict[str, str]]:
    return {
        "email": {"requirement": "OFF", "state": "UNKNOWN"},
        "firstName": {"requirement": "OFF", "state": "UNKNOWN"},
        "lastName": {"requirement": "OFF", "state": "UNKNOWN"},
        "avatar": {"requirement": "OFF", "state": "UNKNOWN"},
        "avatarAnimation": {"requirement": "OFF", "state": "UNKNOWN"},
    }


def _sync_client(handler: Handler) -> SessionClient:
    return SessionClient(http_client=httpx.Client(transport=httpx.MockTransport(handler)))


def _async_client(
    handler: Handler | Callable[[httpx.Request], Awaitable[httpx.Response]],
) -> AsyncSessionClient:
    return AsyncSessionClient(http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler)))


def test_in_memory_store_roundtrip() -> None:
    store = InMemoryTokenStore()
    assert store.load() is None
    store.save(TokenPair(access_token="a1", refresh_token="r1"))
    assert store.load() == TokenPair(access_token="a1", refresh_token="r1")
    store.clear()
    assert store.load() is None


@pytest.mark.parametrize(("access", "refresh"), [(" ", "new-refresh"), ("new-access", "")])
def test_invalid_seed_preserves_saved_pair(access: str, refresh: str) -> None:
    original = TokenPair("a1", "r1")
    store = InMemoryTokenStore(original)
    with _sync_client(lambda _: httpx.Response(404)) as client:
        rotating = RotatingSessionClient(client, store)
        with pytest.raises(ValueError, match="nonblank"):
            rotating.seed(TokenPair(access, refresh))
    assert store.load() == original


def test_refresh_rotates_and_persists() -> None:
    captured: dict[str, str] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["path"] = request.url.path
        captured["body"] = request.content.decode()
        return httpx.Response(
            200,
            json={"accessToken": "a2", "refreshToken": "r2", "claims": _claims()},
        )

    store = InMemoryTokenStore(TokenPair(access_token="a1", refresh_token="r1"))
    rotating = RotatingSessionClient(_sync_client(handler), store)

    assert rotating.refresh() == "a2"
    assert store.load() == TokenPair(access_token="a2", refresh_token="r2")
    assert captured["path"] == "/refresh"
    assert "r1" in captured["body"]


def test_refresh_requires_seed() -> None:
    rotating = RotatingSessionClient(
        _sync_client(lambda r: httpx.Response(404)), InMemoryTokenStore()
    )
    with pytest.raises(SessionConfigError):
        rotating.refresh()


@pytest.mark.parametrize(
    ("status", "reason"), [(401, "RefreshTokenExpired"), (503, "InternalServerError")]
)
def test_refresh_failure_does_not_persist(status: int, reason: str) -> None:
    store = InMemoryTokenStore(TokenPair(access_token="a1", refresh_token="r1"))
    rotating = RotatingSessionClient(
        _sync_client(lambda r: httpx.Response(status, json={"reason": reason})),
        store,
    )

    with pytest.raises(SessionApiError):
        rotating.refresh()
    assert store.load() == TokenPair(access_token="a1", refresh_token="r1")


@pytest.mark.parametrize(
    "pair",
    [
        {"accessToken": "a2"},
        {"accessToken": "a2", "refreshToken": None},
        {"accessToken": "a2", "refreshToken": ""},
        {"accessToken": "  ", "refreshToken": "r2"},
    ],
)
def test_invalid_refresh_preserves_pair_for_logout(pair: dict[str, str | None]) -> None:
    original = TokenPair("a1", "r1")
    requests = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append((request.url.path, json.loads(request.content)["refreshToken"]))
        if request.url.path == "/refresh":
            return httpx.Response(200, json={**pair, "claims": _claims()})
        return httpx.Response(200, json={"revoked": True})

    store = InMemoryTokenStore(original)
    rotating = RotatingSessionClient(_sync_client(handler), store)
    with pytest.raises(ValueError):
        rotating.refresh()
    assert store.load() == original
    rotating.logout()

    async def run() -> None:
        async_store = AsyncInMemoryTokenStore(original)
        client = AsyncRotatingSessionClient(_async_client(handler), async_store)
        with pytest.raises(ValueError):
            await client.refresh()
        assert await async_store.load() == original
        await client.logout()

    asyncio.run(run())
    assert requests == [("/refresh", "r1"), ("/logout", "r1")] * 2


def test_logout_clears_store() -> None:
    captured: dict[str, str] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["path"] = request.url.path
        return httpx.Response(200, json={"revoked": True})

    store = InMemoryTokenStore(TokenPair(access_token="a1", refresh_token="r1"))
    rotating = RotatingSessionClient(_sync_client(handler), store)

    rotating.logout()
    assert captured["path"] == "/logout"
    assert store.load() is None


def test_async_refresh_and_logout() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/refresh":
            return httpx.Response(
                200,
                json={"accessToken": "a2", "refreshToken": "r2", "claims": _claims()},
            )
        return httpx.Response(200, json={"revoked": True})

    async def run() -> TokenPair | None:
        async with _async_client(handler) as client:
            store = AsyncInMemoryTokenStore(TokenPair(access_token="a1", refresh_token="r1"))
            rotating = AsyncRotatingSessionClient(client, store)
            assert await rotating.refresh() == "a2"
            assert await store.load() == TokenPair(access_token="a2", refresh_token="r2")
            await rotating.logout()
            return await store.load()

    assert asyncio.run(run()) is None


def _response(ok: bool) -> httpx.Response:
    if not ok:
        return httpx.Response(503, json={"reason": "InternalServerError"})
    return httpx.Response(
        200, json={"accessToken": "a2", "refreshToken": "r2", "claims": _claims()}
    )


@pytest.mark.parametrize("ok", [True, False])
def test_logout_waits_for_pending_refresh(ok: bool) -> None:
    started, release, requested = Event(), Event(), Event()
    revoked = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/refresh":
            started.set()
            assert release.wait(5)
            return _response(ok)
        revoked.append(json.loads(request.content)["refreshToken"])
        return httpx.Response(200, json={"revoked": True})

    store = InMemoryTokenStore(TokenPair("a1", "r1"))
    rotating = RotatingSessionClient(_sync_client(handler), store)

    def logout() -> None:
        requested.set()
        rotating.logout()

    with ThreadPoolExecutor(max_workers=2) as pool:
        refresh = pool.submit(rotating.refresh)
        assert started.wait(5)
        pending = pool.submit(logout)
        assert requested.wait(5)
        release.set()
        pending.result(timeout=5)
        if ok:
            assert refresh.result(timeout=5) == "a2"
        else:
            with pytest.raises(SessionApiError):
                refresh.result(timeout=5)
    assert revoked == ["r2" if ok else "r1"]
    assert store.load() is None


@pytest.mark.parametrize("ok", [True, False])
def test_async_logout_waits_for_pending_refresh(ok: bool) -> None:
    async def run() -> None:
        started, release = asyncio.Event(), asyncio.Event()
        revoked = []

        async def handler(request: httpx.Request) -> httpx.Response:
            if request.url.path == "/refresh":
                started.set()
                await release.wait()
                return _response(ok)
            revoked.append(json.loads(request.content)["refreshToken"])
            return httpx.Response(200, json={"revoked": True})

        async with _async_client(handler) as client:
            store = AsyncInMemoryTokenStore(TokenPair("a1", "r1"))
            rotating = AsyncRotatingSessionClient(client, store)
            refresh = asyncio.create_task(rotating.refresh())
            await started.wait()
            logout = asyncio.create_task(rotating.logout())
            await asyncio.sleep(0)
            assert not revoked
            release.set()
            await logout
            if ok:
                assert await refresh == "a2"
            else:
                with pytest.raises(SessionApiError):
                    await refresh
            assert revoked == ["r2" if ok else "r1"]
            assert await store.load() is None

    asyncio.run(asyncio.wait_for(run(), timeout=5))


@pytest.mark.parametrize("cancel_first", [True, False])
def test_async_refresh_cancellation_only_affects_one_waiter(cancel_first: bool) -> None:
    async def run() -> None:
        started, release = asyncio.Event(), asyncio.Event()
        sent = []

        async def handler(request: httpx.Request) -> httpx.Response:
            sent.append(json.loads(request.content)["refreshToken"])
            started.set()
            await release.wait()
            return _response(True)

        async with _async_client(handler) as client:
            store = AsyncInMemoryTokenStore(TokenPair("a1", "r1"))
            rotating = AsyncRotatingSessionClient(client, store)
            with patch.object(store, "save", wraps=store.save) as save:
                first = asyncio.create_task(rotating.refresh())
                await started.wait()
                second = asyncio.create_task(rotating.refresh())
                await asyncio.sleep(0)
                leaving, staying = (first, second) if cancel_first else (second, first)
                leaving.cancel()
                with pytest.raises(asyncio.CancelledError):
                    await leaving
                late = asyncio.create_task(rotating.refresh())
                await asyncio.sleep(0)
                release.set()
                assert await asyncio.gather(staying, late) == ["a2", "a2"]
                assert sent == ["r1"]
                save.assert_awaited_once_with(TokenPair("a2", "r2"))
                assert await store.load() == TokenPair("a2", "r2")
            await rotating.refresh()
            assert sent == ["r1", "r2"]

    asyncio.run(asyncio.wait_for(run(), timeout=5))


@pytest.mark.parametrize("cancellations", [1, 2])
def test_cancelled_waiter_and_logout_still_clear_after_save(cancellations: int) -> None:
    async def run() -> None:
        started, release = asyncio.Event(), asyncio.Event()

        async def handler(request: httpx.Request) -> httpx.Response:
            assert request.url.path == "/refresh"
            started.set()
            await release.wait()
            return _response(True)

        async with _async_client(handler) as client:
            store = AsyncInMemoryTokenStore(TokenPair("a1", "r1"))
            rotating = AsyncRotatingSessionClient(client, store)
            with patch.object(store, "save", wraps=store.save) as save:
                waiter = asyncio.create_task(rotating.refresh())
                await started.wait()
                waiter.cancel()
                with pytest.raises(asyncio.CancelledError):
                    await waiter
                logout = asyncio.create_task(rotating.logout())
                await asyncio.sleep(0)
                for _ in range(cancellations):
                    logout.cancel()
                    await asyncio.sleep(0)
                queued = asyncio.create_task(rotating.refresh())
                await asyncio.sleep(0)
                release.set()
                with pytest.raises(asyncio.CancelledError):
                    await logout
                with pytest.raises(SessionConfigError):
                    await queued
                save.assert_awaited_once_with(TokenPair("a2", "r2"))
                assert await store.load() is None

    asyncio.run(asyncio.wait_for(run(), timeout=5))
