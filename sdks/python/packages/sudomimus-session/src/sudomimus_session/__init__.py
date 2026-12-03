"""Sudomimus Session SDK."""

from ._generated.models import (
    BearerError,
    ClaimRequirementStateView,
    ClaimsStateView,
    ClaimStateResponse,
    HealthResponse,
    IntrospectRequest,
    IntrospectResponse,
    LogoutRequest,
    LogoutResponse,
    MlDsa44ApplicationJsonWebKey,
    RefreshRequest,
    RefreshResponse,
    RevokeAllRequest,
    RevokeAllResponse,
    RsaApplicationJsonWebKey,
    UserInfoClaimStateView,
    UserInfoResponse,
)
from ._generated.models import (
    Error1 as SessionError,
)
from .async_client import AsyncSessionClient
from .client import SessionClient
from .client_auth import (
    ClientAuthSigner,
    SessionClientAuth,
    SessionClientAuthWithKey,
    SessionClientAuthWithSigner,
    build_session_client_jwt_claims,
    sha256_base64,
    sign_session_client_jwt,
)
from .constants import (
    CLIENT_JWT_AUDIENCE,
    CLIENT_JWT_AUTH_SCHEME,
    CLIENT_JWT_DEFAULT_LIFETIME_SECONDS,
    CLIENT_JWT_MAX_LIFETIME_SECONDS,
    PRODUCTION_BASE_URL,
)
from .errors import SessionApiError, SessionConfigError
from .jwks import ApplicationJwksResponse
from .rotating_client import AsyncRotatingSessionClient, RotatingSessionClient
from .token_store import (
    AsyncInMemoryTokenStore,
    AsyncTokenStore,
    InMemoryTokenStore,
    TokenPair,
    TokenStore,
)

# Backwards-compatible constructor for RSA JWKs.
ApplicationJsonWebKey = RsaApplicationJsonWebKey

__all__ = [
    "ApplicationJsonWebKey",
    "ApplicationJwksResponse",
    "BearerError",
    "AsyncInMemoryTokenStore",
    "AsyncRotatingSessionClient",
    "AsyncSessionClient",
    "AsyncTokenStore",
    "CLIENT_JWT_AUDIENCE",
    "CLIENT_JWT_AUTH_SCHEME",
    "CLIENT_JWT_DEFAULT_LIFETIME_SECONDS",
    "CLIENT_JWT_MAX_LIFETIME_SECONDS",
    "ClaimRequirementStateView",
    "ClaimStateResponse",
    "ClaimsStateView",
    "ClientAuthSigner",
    "HealthResponse",
    "InMemoryTokenStore",
    "IntrospectRequest",
    "IntrospectResponse",
    "LogoutRequest",
    "LogoutResponse",
    "MlDsa44ApplicationJsonWebKey",
    "PRODUCTION_BASE_URL",
    "RefreshRequest",
    "RefreshResponse",
    "RevokeAllRequest",
    "RevokeAllResponse",
    "RotatingSessionClient",
    "RsaApplicationJsonWebKey",
    "SessionApiError",
    "SessionClient",
    "SessionClientAuth",
    "SessionClientAuthWithKey",
    "SessionClientAuthWithSigner",
    "SessionConfigError",
    "SessionError",
    "TokenPair",
    "TokenStore",
    "UserInfoClaimStateView",
    "UserInfoResponse",
    "build_session_client_jwt_claims",
    "sha256_base64",
    "sign_session_client_jwt",
]
