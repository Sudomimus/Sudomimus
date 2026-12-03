"""Verify the same Core-issued application tokens as the other language SDKs."""

import asyncio
import json
from dataclasses import replace
from datetime import datetime
from pathlib import Path

import httpx
import pytest
from pydantic import ValidationError
from sudomimus_session import ApplicationJwksResponse, AsyncSessionClient, SessionClient
from sudomimus_token import (
    AsyncTokenVerifier,
    TokenError,
    TokenErrorCode,
    TokenVerifier,
    decode_base64url,
    encode_base64url,
)

VECTORS = json.loads(
    (Path(__file__).resolve().parents[4] / "fixtures/application-token-signatures.json").read_text()
)
NOW = datetime.fromisoformat(VECTORS["verificationTime"])


def test_mixed_application_signatures() -> None:
    hits = []

    def serve(request: httpx.Request) -> httpx.Response:
        hits.append(request.url.path)
        return httpx.Response(200, json=VECTORS["jwks"], headers={"Cache-Control": "max-age=60"})

    with httpx.Client(transport=httpx.MockTransport(serve)) as http:
        session = SessionClient(http_client=http)
        verifier = TokenVerifier(session.resolve_application_signing_key, clock=lambda: NOW)
        for case in VECTORS["cases"]:
            for verify, kind in (
                (verifier.verify_access_token, "accessToken"),
                (verifier.verify_refresh_token, "refreshToken"),
                (verifier.verify_workload_access_token, "workloadAccessToken"),
            ):
                token = verify(case[kind])
                assert (token.header.alg, token.header.kid) == (case["algorithm"], case["kid"])
        assert hits == [f"/applications/{VECTORS['audience']}/jwks.json"]
        rsa, ml = VECTORS["cases"]
        assert not verifier.verify_access_token(ml["accessToken"]).verify_signature(
            session.resolve_application_public_key(VECTORS["audience"], rsa["kid"])
        )
        parsed = verifier.verify_access_token(ml["accessToken"])
        ml_key = session.resolve_application_signing_key(VECTORS["audience"], ml["kid"])
        assert not parsed.verify_signature(replace(ml_key, kid=rsa["kid"]))
        parsed.header.kid = rsa["kid"]
        assert not parsed.verify_signature(ml_key.public_key_pem())
        signed, signature = ml["accessToken"].rsplit(".", 1)
        changed = bytearray(decode_base64url(signature))
        changed[0] ^= 1
        with pytest.raises(TokenError) as invalid:
            verifier.verify_access_token(f"{signed}.{encode_base64url(changed)}")
        assert invalid.value.code == TokenErrorCode.INVALID_SIGNATURE

        with pytest.raises(TokenError) as exc:
            session.resolve_application_public_key(VECTORS["audience"], "unknown-key")
        assert exc.value.code == TokenErrorCode.UNKNOWN_KEY_ID
        assert len(hits) == 2

    async def verify_async() -> None:
        async with httpx.AsyncClient(transport=httpx.MockTransport(serve)) as http:
            session = AsyncSessionClient(http_client=http)
            verifier = AsyncTokenVerifier(
                session.resolve_application_signing_key, clock=lambda: NOW
            )
            for case in VECTORS["cases"]:
                assert (await verifier.verify_access_token(case["accessToken"])).header.kid == case[
                    "kid"
                ]

    asyncio.run(verify_async())


def test_jwks_rejects_ambiguous_or_invalid_keys() -> None:
    rsa, ml = VECTORS["jwks"]["keys"]
    for keys in (
        [rsa, {**ml, "kid": rsa["kid"]}],
        [{**rsa, "alg": "ML-DSA-44"}],
        [{**ml, "use": "enc"}],
        [{**ml, "pub": ml["pub"][:-1]}],
        [{**rsa, "e": "Ag"}],
        [{**ml, "priv": "AA"}],
    ):
        with pytest.raises(ValidationError):
            ApplicationJwksResponse.model_validate({"keys": keys})
