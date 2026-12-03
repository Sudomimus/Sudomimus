"""Import public keys from the Session application JWKS."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import mldsa, rsa

from ._codec import decode_base64url, encode_base64url
from .models import ApplicationSigningAlgorithm


def _public_pem(key: rsa.RSAPublicKey | mldsa.MLDSA44PublicKey) -> str:
    return key.public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    ).decode("ascii")


def rsa_jwk_to_pem(*, modulus: str, exponent: str) -> str:
    """Convert base64url RSA JWK parameters into an SPKI PEM public key."""
    n = int.from_bytes(decode_base64url(modulus), "big")
    e = int.from_bytes(decode_base64url(exponent), "big")
    return _public_pem(rsa.RSAPublicNumbers(e=e, n=n).public_key())


def _parameter(value: object) -> bytes:
    if not isinstance(value, str) or not value:
        raise ValueError("Missing public key parameter.")
    raw = decode_base64url(value)
    if encode_base64url(raw) != value:
        raise ValueError("Public key parameters require canonical unpadded base64url.")
    return raw


@dataclass(frozen=True, slots=True)
class ApplicationVerificationKey:
    """An imported Session key and its trusted JOSE identifiers."""

    kid: str
    algorithm: ApplicationSigningAlgorithm
    public_key: rsa.RSAPublicKey | mldsa.MLDSA44PublicKey

    def public_key_pem(self) -> str:
        """Export an SPKI public key for a PEM-based resolver."""
        return _public_pem(self.public_key)

    @classmethod
    def from_jwk(cls, jwk: Mapping[str, object]) -> ApplicationVerificationKey:
        """Validate a public Session JWK and bind its algorithm to the imported key."""
        kid = jwk.get("kid")
        if not isinstance(kid, str) or not kid or jwk.get("use") != "sig":
            raise ValueError("An application signing key must have a kid and use=sig.")
        common = {"alg", "kty", "kid", "use"}
        identifiers = jwk.get("kty"), jwk.get("alg")
        if identifiers == ("RSA", "RS256") and jwk.keys() == common | {"n", "e"}:
            modulus = _parameter(jwk["n"])
            exponent = _parameter(jwk["e"])
            n, e = int.from_bytes(modulus, "big"), int.from_bytes(exponent, "big")
            if modulus[0] == 0 or exponent[0] == 0 or n.bit_length() < 2048 or n % 2 != 1:
                raise ValueError("Invalid application RSA public key parameters.")
            return cls(kid, "RS256", rsa.RSAPublicNumbers(e=e, n=n).public_key())
        if identifiers == ("AKP", "ML-DSA-44") and jwk.keys() == common | {"pub"}:
            key = mldsa.MLDSA44PublicKey.from_public_bytes(_parameter(jwk["pub"]))
            return cls(kid, "ML-DSA-44", key)
        raise ValueError("Unsupported application signing JWK.")
