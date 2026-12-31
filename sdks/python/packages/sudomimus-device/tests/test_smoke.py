"""Tests for sudomimus_device."""

from __future__ import annotations

import asyncio
import json
from collections.abc import Callable
from pathlib import Path

import httpx
import pytest
from pydantic import ValidationError
from sudomimus_device import (
    PRODUCTION_BASE_URL,
    AsyncDeviceAuthenticator,
    AsyncDeviceClient,
    DeviceApiError,
    DeviceAuthenticator,
    DeviceAuthorizeRequest,
    DeviceAuthorizeResponse,
    DeviceClient,
    DevicePollProgress,
    DevicePollTimeoutError,
    DeviceTokenApiError,
    DeviceTokenRequest,
)
from sudomimus_session import AsyncInMemoryTokenStore, InMemoryTokenStore, TokenPair

Handler = Callable[[httpx.Request], httpx.Response]
DEVICE_CODE = "dvc_" + "a" * 64
URL_FIXTURES = json.loads(
    (Path(__file__).resolve().parents[4] / "fixtures/device-verification-urls.json").read_text()
)


def _sync_client(handler: Handler) -> DeviceClient:
    return DeviceClient(http_client=httpx.Client(transport=httpx.MockTransport(handler)))


def _async_client(handler: Handler) -> AsyncDeviceClient:
    return AsyncDeviceClient(http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler)))


def _auth_json() -> dict:
    return {
        "applicationAnchor": "my-app",
        "deviceCode": DEVICE_CODE,
        "userCode": "ABCD-1234",
        "verificationUri": "https://sudomimus.com/device",
        "verificationUriComplete": "https://sudomimus.com/device?user_code=ABCD-1234",
        "expiresIn": 600,
        "interval": 5,
    }


def _token_json() -> dict:
    return {
        "applicationAnchor": "my-app",
        "accessToken": "access.jwt",
        "refreshToken": "refresh.jwt",
        "claims": {
            "email": {"requirement": "OFF", "state": "UNKNOWN"},
            "firstName": {"requirement": "OPTIONAL", "state": "GRANTED"},
            "lastName": {"requirement": "OPTIONAL", "state": "DENIED"},
            "avatar": {"requirement": "OFF", "state": "UNKNOWN"},
            "avatarAnimation": {"requirement": "OFF", "state": "UNKNOWN"},
        },
    }


def test_base_url_normalized_and_default() -> None:
    assert DeviceClient(base_url="https://device.example.com/").base_url == (
        "https://device.example.com"
    )
    assert DeviceClient().base_url == PRODUCTION_BASE_URL


def test_health() -> None:
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        return httpx.Response(200, json={"status": "ok", "service": "device", "version": "1.0.0"})

    with _sync_client(handler) as client:
        result = client.health()

    assert captured["url"].endswith("/health")
    assert result.status == "ok"


def test_device_authorize() -> None:
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        captured["body"] = json.loads(request.content)
        return httpx.Response(200, json=_auth_json())

    with _sync_client(handler) as client:
        result = client.device_authorize(DeviceAuthorizeRequest(applicationAnchor="my-app"))

    assert captured["url"].endswith("/device-authorize")
    assert captured["body"] == {"applicationAnchor": "my-app"}
    assert result.userCode.root == "ABCD-1234"


@pytest.mark.parametrize("field", ["verificationUri", "verificationUriComplete"])
@pytest.mark.parametrize("url", URL_FIXTURES["rejected"])
def test_device_authorize_rejects_invalid_urls_before_normalization(field: str, url: str) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={**_auth_json(), field: url})

    with _sync_client(handler) as client, pytest.raises(ValidationError) as error:
        client.device_authorize(DeviceAuthorizeRequest(applicationAnchor="my-app"))
    assert error.value.errors()[0]["loc"] == (field,)


@pytest.mark.parametrize("url", URL_FIXTURES["accepted"])
def test_device_authorize_accepts_allowed_verification_urls(url: str) -> None:
    response = {**_auth_json(), "verificationUri": url, "verificationUriComplete": url}
    with _sync_client(lambda _: httpx.Response(200, json=response)) as client:
        result = client.device_authorize(DeviceAuthorizeRequest(applicationAnchor="my-app"))
    assert str(result.verificationUri) == url


def test_async_device_authorize_validates_urls_and_accepts_loopback_http() -> None:
    async def run() -> None:
        response = _auth_json()

        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(200, json=response)

        async with _async_client(handler) as client:
            request = DeviceAuthorizeRequest(applicationAnchor="my-app")
            response["verificationUriComplete"] = "https://example.test/device "
            with pytest.raises(ValidationError):
                await client.device_authorize(request)

            response["verificationUri"] = "http://[::1]:3000/device"
            response["verificationUriComplete"] = "http://[::1]:3000/device?user_code=ABCD-1234"
            authorization = await client.device_authorize(request)
            assert str(authorization.verificationUri) == "http://[::1]:3000/device"

    asyncio.run(run())


def test_device_token() -> None:
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        captured["body"] = json.loads(request.content)
        return httpx.Response(200, json=_token_json())

    with _sync_client(handler) as client:
        result = client.device_token(DeviceTokenRequest(deviceCode=DEVICE_CODE))

    assert captured["url"].endswith("/device-token")
    assert captured["body"] == {"deviceCode": DEVICE_CODE}
    assert result.accessToken == "access.jwt"


def test_device_token_error() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(400, json={"error": "slow_down", "interval": 8})

    with _sync_client(handler) as client, pytest.raises(DeviceTokenApiError) as exc:
        client.device_token(DeviceTokenRequest(deviceCode=DEVICE_CODE))

    assert exc.value.status == 400
    assert exc.value.error == "slow_down"
    assert exc.value.interval == 8


def test_generic_error() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(403, json={"reason": "Layer3Denied"})

    with _sync_client(handler) as client, pytest.raises(DeviceApiError) as exc:
        client.device_authorize(DeviceAuthorizeRequest(applicationAnchor="my-app"))

    assert exc.value.status == 403
    assert exc.value.reason == "Layer3Denied"


@pytest.mark.parametrize("status", [429, 503])
def test_bodyless_admission_error(status: int) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status, content=b"")

    with _sync_client(handler) as client, pytest.raises(DeviceApiError) as exc:
        client.device_authorize(DeviceAuthorizeRequest(applicationAnchor="my-app"))

    assert exc.value.status == status
    assert exc.value.reason is None
    assert exc.value.body is None


def test_authorize_and_poll_persists_tokens() -> None:
    responses = [
        httpx.Response(200, json=_auth_json()),
        httpx.Response(400, json={"error": "authorization_pending"}),
        httpx.Response(200, json=_token_json()),
    ]
    captured_paths: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured_paths.append(request.url.path)
        return responses.pop(0)

    opened: list[str] = []
    sleeps: list[float] = []
    progress: list[DevicePollProgress] = []
    store = InMemoryTokenStore()
    auth = DeviceAuthenticator(
        _sync_client(handler),
        store=store,
        open_url=lambda url, _auth: opened.append(url),
        sleep=lambda seconds: sleeps.append(seconds),
        now=lambda: 0,
    )

    result = auth.authorize_and_poll(
        DeviceAuthorizeRequest(applicationAnchor="my-app"),
        on_poll=progress.append,
    )

    assert result.tokens.refreshToken == "refresh.jwt"
    assert captured_paths == ["/device-authorize", "/device-token", "/device-token"]
    assert opened == ["https://sudomimus.com/device?user_code=ABCD-1234"]
    assert sleeps == [5, 5]
    assert progress[0].error == "authorization_pending"
    pair = store.load()
    assert pair is not None
    assert (pair.access_token, pair.refresh_token) == ("access.jwt", "refresh.jwt")


@pytest.mark.parametrize("seconds", [599, 601])
def test_split_poll_from_receipt(seconds: int, monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.path)
        return httpx.Response(200, json=_auth_json() if len(calls) == 1 else _token_json())

    def no_wait(_: float) -> None:
        pytest.fail("The first interval already elapsed.")

    async def no_async_wait(seconds: float) -> None:
        no_wait(seconds)

    request = DeviceAuthorizeRequest(applicationAnchor="my-app")
    with monkeypatch.context() as patch, _sync_client(handler) as client:
        patch.setattr("time.monotonic", lambda: 100.0)
        authorization = client.device_authorize(request)
        patch.setattr("time.monotonic", lambda: 100.0 + seconds)
        auth = DeviceAuthenticator(client, sleep=no_wait, now=lambda: float(seconds))
        if seconds < 600:
            assert auth.poll_for_token(authorization).accessToken == "access.jwt"
        else:
            with pytest.raises(DevicePollTimeoutError):
                auth.poll_for_token(authorization)

    expected = ["/device-authorize", "/device-token"] if seconds < 600 else ["/device-authorize"]
    assert calls == expected
    calls.clear()

    async def run() -> None:
        async with _async_client(handler) as client:
            with monkeypatch.context() as patch:
                patch.setattr("time.monotonic", lambda: 100.0)
                authorization = await client.device_authorize(request)
                patch.setattr("time.monotonic", lambda: 100.0 + seconds)
                auth = AsyncDeviceAuthenticator(
                    client, sleep=no_async_wait, now=lambda: float(seconds)
                )
                if seconds < 600:
                    assert (await auth.poll_for_token(authorization)).accessToken == "access.jwt"
                else:
                    with pytest.raises(DevicePollTimeoutError):
                        await auth.poll_for_token(authorization)

    asyncio.run(run())
    assert calls == expected


def test_equal_responses_keep_independent_poll_deadlines(monkeypatch: pytest.MonkeyPatch) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        body = _auth_json() if request.url.path == "/device-authorize" else _token_json()
        return httpx.Response(200, json=body)

    now = 0.0
    monkeypatch.setattr("time.monotonic", lambda: now)
    request = DeviceAuthorizeRequest(applicationAnchor="my-app")
    with _sync_client(handler) as client:
        first = client.device_authorize(request)
        now = 100.0
        second = client.device_authorize(request)
        restored = DeviceAuthorizeResponse.model_validate_json(first.model_dump_json())
        assert first == second == restored

        now = 601.0
        auth = DeviceAuthenticator(client, now=lambda: now)
        with pytest.raises(DevicePollTimeoutError):
            auth.poll_for_token(first)
        with pytest.raises(DevicePollTimeoutError):
            auth.poll_for_token(restored, received_at=0.0)
        assert auth.poll_for_token(second).accessToken == "access.jwt"


@pytest.mark.parametrize("received_at", [float("nan"), float("inf"), -float("inf")])
def test_rejects_nonfinite_receipt_before_polling(received_at: float) -> None:
    def unexpected_request(_: httpx.Request) -> httpx.Response:
        pytest.fail("Invalid receipt must not start polling")

    def unexpected_wait(_: float) -> None:
        pytest.fail("Invalid receipt must not schedule a wait")

    with _sync_client(unexpected_request) as client:
        auth = DeviceAuthenticator(client, sleep=unexpected_wait)
        with pytest.raises(ValueError, match="received_at"):
            auth.poll_for_token(
                DeviceAuthorizeResponse.model_validate(_auth_json()), received_at=received_at
            )


@pytest.mark.parametrize("field", ["accessToken", "refreshToken"])
def test_poll_preserves_saved_pair_on_blank_token(field: str) -> None:
    original = TokenPair("a1", "r1")
    authorization = DeviceAuthorizeResponse.model_validate(_auth_json())

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={**_token_json(), field: " "})

    with _sync_client(handler) as client:
        store = InMemoryTokenStore(original)
        auth = DeviceAuthenticator(client, store=store, sleep=lambda _: None)
        with pytest.raises(ValueError, match="nonblank"):
            auth.poll_for_token(authorization)
        assert store.load() == original

    async def run() -> None:
        async with _async_client(handler) as client:
            store = AsyncInMemoryTokenStore(original)
            auth = AsyncDeviceAuthenticator(client, store=store, sleep=lambda _: asyncio.sleep(0))
            with pytest.raises(ValueError, match="nonblank"):
                await auth.poll_for_token(authorization)
            assert await store.load() == original

    asyncio.run(run())


def test_poll_for_token_without_store() -> None:
    responses = [
        httpx.Response(400, json={"error": "authorization_pending"}),
        httpx.Response(200, json=_token_json()),
    ]

    def handler(request: httpx.Request) -> httpx.Response:
        return responses.pop(0)

    auth = DeviceAuthenticator(_sync_client(handler), sleep=lambda _seconds: None)
    result = auth.poll_for_token(DeviceAuthorizeResponse.model_validate(_auth_json()))

    assert result.accessToken == "access.jwt"


def test_slow_down_updates_interval() -> None:
    responses = [
        httpx.Response(400, json={"error": "slow_down", "interval": 9}),
        httpx.Response(200, json=_token_json()),
    ]
    sleeps: list[float] = []

    def handler(request: httpx.Request) -> httpx.Response:
        return responses.pop(0)

    auth = DeviceAuthenticator(_sync_client(handler), sleep=sleeps.append, now=lambda: 0)
    auth.poll_for_token(DeviceAuthorizeResponse.model_validate({**_auth_json(), "interval": 2}))

    assert sleeps == [2, 9]


def test_terminal_token_error_surfaces() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(400, json={"error": "access_denied"})

    auth = DeviceAuthenticator(_sync_client(handler), sleep=lambda _seconds: None)

    with pytest.raises(DeviceTokenApiError):
        auth.poll_for_token(DeviceAuthorizeResponse.model_validate(_auth_json()))


def test_poll_timeout() -> None:
    now = {"value": 1000.0}

    def handler(request: httpx.Request) -> httpx.Response:
        pytest.fail("A poll must not start at or after the deadline.")

    def sleep(seconds: float) -> None:
        now["value"] += seconds

    auth = DeviceAuthenticator(
        _sync_client(handler),
        sleep=sleep,
        now=lambda: now["value"],
    )

    with pytest.raises(DevicePollTimeoutError):
        auth.poll_for_token(
            DeviceAuthorizeResponse.model_validate({**_auth_json(), "expiresIn": 1})
        )


def test_store_accessors() -> None:
    store = InMemoryTokenStore()
    auth = DeviceAuthenticator(_sync_client(lambda _r: httpx.Response(404)), store=store)

    assert auth.get_tokens() is None
    auth.seed(TokenPair(access_token="a1", refresh_token="r1"))
    assert auth.get_access_token() == "a1"
    pair = auth.get_tokens()
    assert pair is not None
    assert pair.refresh_token == "r1"


def test_async_client_and_authenticator() -> None:
    opened: list[str] = []
    responses = [
        httpx.Response(200, json=_auth_json()),
        httpx.Response(400, json={"error": "authorization_pending"}),
        httpx.Response(200, json=_token_json()),
    ]

    def handler(request: httpx.Request) -> httpx.Response:
        return responses.pop(0)

    async def run() -> tuple[str, str | None]:
        store = AsyncInMemoryTokenStore()
        sleeps: list[float] = []

        async def sleep(seconds: float) -> None:
            sleeps.append(seconds)

        async with _async_client(handler) as client:
            auth = AsyncDeviceAuthenticator(
                client,
                store=store,
                open_url=lambda url, _auth: opened.append(url),
                sleep=sleep,
                now=lambda: 0,
            )
            result = await auth.authorize_and_poll(
                DeviceAuthorizeRequest(applicationAnchor="my-app")
            )
            assert sleeps == [5, 5]
            pair = await store.load()
            return result.tokens.accessToken, pair.refresh_token if pair else None

    access_token, refresh_token = asyncio.run(run())
    assert opened == ["https://sudomimus.com/device?user_code=ABCD-1234"]
    assert access_token == "access.jwt"
    assert refresh_token == "refresh.jwt"


def test_async_default_base_url_and_aclose() -> None:
    async def run() -> bool:
        client = AsyncDeviceClient()
        await client.aclose()
        return client._client.is_closed

    assert AsyncDeviceClient().base_url == PRODUCTION_BASE_URL
    assert asyncio.run(run()) is True
