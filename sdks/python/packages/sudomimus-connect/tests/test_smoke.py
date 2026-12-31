"""Tests for sudomimus_connect."""

from __future__ import annotations

import asyncio
import inspect
import json
import time
from collections.abc import Callable

import httpx
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from sudomimus_connect import (
    PRODUCTION_BASE_URL,
    AsyncConnectClient,
    AuthenticationRuleDiscordOAuthPayload,
    AuthenticationRuleGoogleOAuthPayload,
    ConnectApiError,
    ConnectClient,
    ConnectClientAuthWithKey,
    ConnectClientAuthWithSigner,
    ConnectConfigError,
    EstablishRequest,
    InfoRequest,
    RedeemRequest,
    StatusPollRequest,
    sha256_base64,
)
from sudomimus_token import create_jwt, decode_base64url, encode_base64url

Handler = Callable[[httpx.Request], httpx.Response]


def _keypair() -> tuple[str, str]:
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    private_pem = key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("ascii")
    public_pem = key.public_key().public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    ).decode("ascii")
    return private_pem, public_pem


def _jwks(public_pem: str) -> dict[str, list[dict[str, str]]]:
    key = serialization.load_pem_public_key(public_pem.encode("ascii"))
    assert isinstance(key, rsa.RSAPublicKey)
    numbers = key.public_numbers()

    def encoded(value: int) -> str:
        return encode_base64url(value.to_bytes((value.bit_length() + 7) // 8, "big"))

    return {
        "keys": [{
            "kty": "RSA",
            "n": encoded(numbers.n),
            "e": encoded(numbers.e),
            "kid": "key-1",
            "use": "sig",
            "alg": "RS256",
        }]
    }


def _client(handler: Handler, **kwargs: object) -> ConnectClient:
    transport = httpx.MockTransport(handler)
    return ConnectClient(http_client=httpx.Client(transport=transport), **kwargs)  # type: ignore[arg-type]


def test_base_url_normalized() -> None:
    assert ConnectClient(base_url="https://connect.example.com/").base_url == (
        "https://connect.example.com"
    )


def test_default_base_url_is_production() -> None:
    assert ConnectClient().base_url == PRODUCTION_BASE_URL


def test_establish_requires_client_auth() -> None:
    with _client(lambda r: httpx.Response(200)) as client, pytest.raises(ConnectConfigError):
        client.establish(EstablishRequest(applicationAnchor="my-app"))


def test_oauth_constraint_payloads_expose_new_allowlists() -> None:
    google = AuthenticationRuleGoogleOAuthPayload(allowedHostedDomains=["example.com"])
    discord = AuthenticationRuleDiscordOAuthPayload(allowedDiscordGuilds=["123456789"])

    assert google.model_dump(mode="json") == {"allowedHostedDomains": ["example.com"]}
    assert discord.model_dump(mode="json") == {"allowedDiscordGuilds": ["123456789"]}


def test_establish_signs_request_with_matching_body_hash() -> None:
    private_pem, _ = _keypair()
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["auth"] = request.headers["Authorization"]
        captured["raw"] = request.content.decode("utf-8")
        return httpx.Response(
            200,
            json={
                "applicationAnchor": "my-app",
                "exposureKey": "ek",
                "hiddenKey": "hk",
            },
        )

    auth = ConnectClientAuthWithKey(application_anchor="my-app", private_key_pem=private_pem)
    with _client(handler, client_auth=auth) as client:
        result = client.establish(EstablishRequest(applicationAnchor="my-app"))

    assert result.exposureKey == "ek"
    scheme, _, jwt = captured["auth"].partition(" ")
    assert scheme == "SudomimusClientJWT"
    claims = json.loads(decode_base64url(jwt.split(".")[1]))
    assert claims["iss"] == "my-app"
    assert claims["aud"] == "sudomimus-connect"
    assert claims["exp"] - claims["iat"] == 30
    assert claims["body_sha256"] == sha256_base64(captured["raw"])


def test_establish_with_byo_signer() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["Authorization"] == "SudomimusClientJWT fixed.jwt.value"
        return httpx.Response(
            200,
            json={"applicationAnchor": "my-app", "exposureKey": "ek", "hiddenKey": "hk"},
        )

    auth = ConnectClientAuthWithSigner(
        application_anchor="my-app", signer=lambda _raw: "fixed.jwt.value"
    )
    with _client(handler, client_auth=auth) as client:
        client.establish(EstablishRequest(applicationAnchor="my-app"))


def test_status_poll_realized_variant() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"status": "REALIZED", "confirmationKey": "ck"})

    with _client(handler) as client:
        result = client.status_poll(StatusPollRequest(exposureKey="ek", hiddenKey="hk"))
    assert result.root.status == "REALIZED"
    assert result.root.confirmationKey == "ck"


@pytest.mark.parametrize(
    "url", ["", "http://example.org", "https://example.org/{key}", "https://x/" + "中" * 700]
)
def test_invalid_callback_stops_before_signing(url: str) -> None:
    request = EstablishRequest.model_validate({
        "applicationAnchor": "my-app",
        "returnMethods": [{"type": "CALLBACK", "payload": {"callbackUrl": url}}],
    })
    auth = ConnectClientAuthWithSigner(
        application_anchor="my-app", signer=lambda _: pytest.fail("signed")
    )
    with _client(lambda _: pytest.fail("sent"), client_auth=auth) as client:
        with pytest.raises(ConnectConfigError, match="callback"):
            client.establish(request)


@pytest.mark.parametrize("method", ["REVEAL", "STATUS_POLL"])
def test_empty_return_payloads(method: str) -> None:
    with pytest.raises(ValueError, match="payload"):
        EstablishRequest.model_validate({
            "applicationAnchor": "my-app",
            "returnMethods": [{"type": method, "payload": {"unexpected": True}}],
        })


@pytest.mark.parametrize("refresh", ["r.t", " "])
def test_redeem_requires_both_tokens(refresh: str) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "applicationAnchor": "my-app",
                "refreshToken": refresh,
                "accessToken": "a.t",
                "claims": {
                    "email": {"requirement": "OFF", "state": "UNKNOWN"},
                    "firstName": {"requirement": "OFF", "state": "UNKNOWN"},
                    "lastName": {"requirement": "OFF", "state": "UNKNOWN"},
                    "avatar": {"requirement": "OFF", "state": "UNKNOWN"},
                    "avatarAnimation": {"requirement": "OFF", "state": "UNKNOWN"},
                },
            },
        )

    with _client(handler) as client:
        inquiry = RedeemRequest(exposureKey="ek", hiddenKey="hk", confirmationKey="ck")
        if not refresh.strip():
            with pytest.raises(ValueError, match="nonblank"):
                client.redeem(inquiry)
            return
        result = client.redeem(inquiry)
    assert result.accessToken == "a.t"


def test_error_with_reason() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"reason": "ClientJwtInvalid"})

    auth = ConnectClientAuthWithSigner(application_anchor="my-app", signer=lambda _: "x.y.z")
    with _client(handler, client_auth=auth) as client, pytest.raises(ConnectApiError) as exc:
        client.establish(EstablishRequest(applicationAnchor="my-app"))
    assert exc.value.status == 401
    assert exc.value.reason == "ClientJwtInvalid"


def test_error_with_empty_body() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, content=b"")

    with _client(handler) as client, pytest.raises(ConnectApiError) as exc:
        client.health()
    assert exc.value.reason is None


def test_verify_access_token_end_to_end() -> None:
    private_pem, public_pem = _keypair()
    jwt = create_jwt(
        {
            "alg": "RS256",
            "typ": "vnd.sudomimus.application-access+jwt",
            "kid": "key-1",
        },
        {
            "iss": "https://connect-api.sudomimus.com",
            "aud": "my-app",
            "sub": "subject-1",
            "sid": "session-1",
            "jti": "access-1",
            "iat": int(time.time()),
            "exp": int(time.time()) + 60,
        },
        private_pem,
    )

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json=_jwks(public_pem),
            headers={"Cache-Control": "public, max-age=300"},
        )

    with _client(handler) as client:
        token = client.verify_access_token(jwt)
    assert token.body.sub == "subject-1"


def test_close_closes_owned_client() -> None:
    client = ConnectClient()
    client.close()
    assert client._client.is_closed


def test_health() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/health"
        return httpx.Response(200, json={"status": "ok", "service": "connect", "version": "1"})

    with _client(handler) as client:
        result = client.health()
    assert result.status == "ok"
    assert result.service == "connect"


def test_sync_signer_returning_awaitable_raises() -> None:
    async def async_signer(_raw: str) -> str:
        return "nope"

    pending = async_signer("")
    auth = ConnectClientAuthWithSigner(application_anchor="my-app", signer=lambda _: pending)
    with _client(lambda r: pytest.fail("unexpected dispatch"), client_auth=auth) as client:
        with pytest.raises(ConnectConfigError, match="awaitable"):
            client.establish(EstablishRequest(applicationAnchor="my-app"))
    assert inspect.getcoroutinestate(pending) == inspect.CORO_CLOSED


def test_error_with_unparseable_body() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, content=b"<html>internal error</html>")

    with _client(handler) as client, pytest.raises(ConnectApiError) as exc:
        client.health()
    assert exc.value.status == 500
    assert exc.value.reason is None


def test_verify_refresh_token_end_to_end() -> None:
    private_pem, public_pem = _keypair()
    jwt = create_jwt(
        {
            "alg": "RS256",
            "typ": "vnd.sudomimus.application-refresh+jwt",
            "kid": "key-1",
        },
        {
            "iss": "https://connect-api.sudomimus.com",
            "aud": "my-app",
            "sid": "session-1",
            "jti": "refresh-1",
            "iat": int(time.time()),
            "exp": int(time.time()) + 60,
            "rotationVersion": 1,
        },
        private_pem,
    )

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json=_jwks(public_pem),
        )

    with _client(handler) as client:
        token = client.verify_refresh_token(jwt)
    assert token.body.sid == "session-1"


def test_async_redeem_and_info() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/info":
            return httpx.Response(
                200,
                json={
                    "applicationAnchor": "my-app",
                    "applicationName": "My App",
                },
            )
        return httpx.Response(
            200,
            json={
                "applicationAnchor": "my-app",
                "refreshToken": "r.t",
                "accessToken": "a.t",
                "claims": {
                    "email": {"requirement": "OFF", "state": "UNKNOWN"},
                    "firstName": {"requirement": "OFF", "state": "UNKNOWN"},
                    "lastName": {"requirement": "OFF", "state": "UNKNOWN"},
                    "avatar": {"requirement": "OFF", "state": "UNKNOWN"},
                    "avatarAnimation": {"requirement": "OFF", "state": "UNKNOWN"},
                },
            },
        )

    async def run() -> tuple[str, str]:
        async with AsyncConnectClient(
            http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler))
        ) as client:
            redeemed = await client.redeem(
                RedeemRequest(exposureKey="ek", hiddenKey="hk", confirmationKey="ck")
            )
            info = await client.info(InfoRequest(applicationAnchor="my-app", locale="en-US"))
            return redeemed.accessToken, info.applicationName

    access_token, application_name = asyncio.run(run())
    assert access_token == "a.t"
    assert application_name == "My App"


def test_async_establish_with_async_signer() -> None:
    async def signer(_raw: str) -> str:
        return "async.signed.jwt"

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["Authorization"] == "SudomimusClientJWT async.signed.jwt"
        return httpx.Response(
            200,
            json={"applicationAnchor": "my-app", "exposureKey": "ek", "hiddenKey": "hk"},
        )

    auth = ConnectClientAuthWithSigner(application_anchor="my-app", signer=signer)

    async def run() -> str:
        async with AsyncConnectClient(
            http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler)),
            client_auth=auth,
        ) as client:
            result = await client.establish(EstablishRequest(applicationAnchor="my-app"))
            return result.exposureKey

    assert asyncio.run(run()) == "ek"


def test_async_base_url_normalized_and_default() -> None:
    assert AsyncConnectClient(base_url="https://connect.example.com/").base_url == (
        "https://connect.example.com"
    )
    assert AsyncConnectClient().base_url == PRODUCTION_BASE_URL


def test_async_aclose_closes_owned_client() -> None:
    async def run() -> bool:
        client = AsyncConnectClient()
        await client.aclose()
        return client._client.is_closed

    assert asyncio.run(run()) is True


def test_async_health_status_poll() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/health":
            return httpx.Response(200, json={"status": "ok", "service": "connect", "version": "1"})
        if path == "/status-poll":
            return httpx.Response(200, json={"status": "PENDING"})
        return httpx.Response(404)

    async def run() -> tuple[str, str]:
        async with AsyncConnectClient(
            http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler))
        ) as client:
            health = await client.health()
            poll = await client.status_poll(StatusPollRequest(exposureKey="ek", hiddenKey="hk"))
            return health.status, poll.root.status

    health_status, status = asyncio.run(run())
    assert health_status == "ok"
    assert status == "PENDING"


def test_async_requires_client_auth_for_establish() -> None:
    transport = httpx.MockTransport(lambda r: httpx.Response(200))

    async def run() -> None:
        async with AsyncConnectClient(http_client=httpx.AsyncClient(transport=transport)) as client:
            await client.establish(EstablishRequest(applicationAnchor="my-app"))

    with pytest.raises(ConnectConfigError):
        asyncio.run(run())


def test_async_verify_access_and_refresh_token() -> None:
    private_pem, public_pem = _keypair()
    now = int(time.time())
    access_jwt = create_jwt(
        {"alg": "RS256", "typ": "vnd.sudomimus.application-access+jwt", "kid": "key-1"},
        {
            "iss": "https://connect-api.sudomimus.com",
            "aud": "my-app",
            "sub": "subject-1",
            "sid": "session-1",
            "jti": "access-1",
            "iat": now,
            "exp": now + 60,
        },
        private_pem,
    )
    refresh_jwt = create_jwt(
        {"alg": "RS256", "typ": "vnd.sudomimus.application-refresh+jwt", "kid": "key-1"},
        {
            "iss": "https://connect-api.sudomimus.com",
            "aud": "my-app",
            "sid": "session-1",
            "jti": "refresh-1",
            "iat": now,
            "exp": now + 60,
            "rotationVersion": 1,
        },
        private_pem,
    )

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json=_jwks(public_pem),
            headers={"Cache-Control": "public, max-age=300"},
        )

    async def run() -> tuple[str, str]:
        async with AsyncConnectClient(
            http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler))
        ) as client:
            access = await client.verify_access_token(access_jwt)
            refresh = await client.verify_refresh_token(refresh_jwt)
            return access.body.sub, refresh.body.sid

    access_subject, refresh_subject = asyncio.run(run())
    assert access_subject == "subject-1"
    assert refresh_subject == "session-1"
