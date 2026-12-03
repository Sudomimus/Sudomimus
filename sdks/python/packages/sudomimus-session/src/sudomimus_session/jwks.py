"""Application signing keys returned by the Session API."""

from typing import Self

from pydantic import PrivateAttr, model_validator
from sudomimus_token import ApplicationVerificationKey

from ._generated.models import ApplicationJwksResponse as GeneratedApplicationJwksResponse


class ApplicationJwksResponse(GeneratedApplicationJwksResponse):
    """A key set indexed by its unique signing-key identifiers."""

    _public_keys: dict[str, ApplicationVerificationKey] = PrivateAttr(default_factory=dict)

    @model_validator(mode="after")
    def _index_keys(self) -> Self:
        public_keys: dict[str, ApplicationVerificationKey] = {}
        for key in self.keys:
            if key.kid in public_keys:
                raise ValueError("Duplicate application signing key identifier.")
            public_keys[key.kid] = ApplicationVerificationKey.from_jwk(key.model_dump(mode="json"))
        self._public_keys = public_keys
        return self

    def signing_key(self, kid: str) -> ApplicationVerificationKey | None:
        """Look up the validated signing key for an application token."""
        return self._public_keys.get(kid)
