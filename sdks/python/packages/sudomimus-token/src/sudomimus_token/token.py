"""Parsed-token container with signature and expiration checks."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Generic, TypeVar

from ._codec import decode_base64url, verify_application_signature
from .jwks import ApplicationVerificationKey
from .models import (
    AccessTokenBody,
    AccessTokenHeader,
    RefreshTokenBody,
    RefreshTokenHeader,
    WorkloadAccessTokenBody,
    WorkloadAccessTokenHeader,
)

HeaderT = TypeVar("HeaderT", AccessTokenHeader, RefreshTokenHeader, WorkloadAccessTokenHeader)
BodyT = TypeVar("BodyT", AccessTokenBody, RefreshTokenBody, WorkloadAccessTokenBody)


@dataclass(frozen=True, slots=True)
class JwtToken(Generic[HeaderT, BodyT]):
    """A parsed Sudomimus JWT.

    Exposes the header (envelope claims), the typed body, and the verbatim
    ``signing_input`` so callers can re-verify the signature against their
    own public key without re-encoding the deserialized claims.
    """

    raw: str
    signing_input: bytes
    signature: bytes
    header: HeaderT
    body: BodyT

    def verify_signature(self, public_key_pem: str | ApplicationVerificationKey) -> bool:
        """Return ``True`` when the signature matches the algorithm and application public key."""
        segment, separator, payload = self.signing_input.partition(b".")
        if not separator or not payload or b"." in payload:
            return False
        try:
            protected = type(self.header).model_validate_json(
                decode_base64url(segment.decode("ascii"))
            )
        except ValueError:
            return False
        if protected != self.header:
            return False
        if isinstance(public_key_pem, ApplicationVerificationKey) and (
            protected.kid != public_key_pem.kid or protected.alg != public_key_pem.algorithm
        ):
            return False
        key = (
            public_key_pem.public_key
            if isinstance(public_key_pem, ApplicationVerificationKey)
            else public_key_pem
        )
        return verify_application_signature(protected.alg, key, self.signing_input, self.signature)

    def verify_expiration(self, now: datetime) -> bool:
        """Return ``True`` when the token's ``exp`` claim is still in the future."""
        expires_at = datetime.fromtimestamp(self.body.exp, tz=UTC)
        return now < expires_at


AccessToken = JwtToken[AccessTokenHeader, AccessTokenBody]
RefreshToken = JwtToken[RefreshTokenHeader, RefreshTokenBody]
WorkloadAccessToken = JwtToken[WorkloadAccessTokenHeader, WorkloadAccessTokenBody]
