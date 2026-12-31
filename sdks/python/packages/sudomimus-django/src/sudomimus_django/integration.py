"""Django views and session helpers for Connect callbacks."""

from __future__ import annotations

import math
import time
import uuid
from dataclasses import dataclass
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from django.conf import settings  # type: ignore[import-untyped]
from django.http import (  # type: ignore[import-untyped]
    HttpRequest,
    HttpResponse,
    HttpResponseBadRequest,
    HttpResponseNotAllowed,
    HttpResponseRedirect,
)
from sudomimus_connect import (  # type: ignore[import-untyped]
    ConnectApiError,
    ConnectClient,
    EstablishRequest,
    Payload,
    RedeemRequest,
    ReturnMethodCallback,
    ReturnMethodDeclaration,
)
from sudomimus_session import (  # type: ignore[import-untyped]
    LogoutRequest,
    RefreshRequest,
    SessionApiError,
    SessionClient,
    SessionRefreshResponseError,
    TokenPair,
)
from sudomimus_token import TokenError  # type: ignore[import-untyped]

from .store import Credential, DjangoCredentialStore, PendingVerification

_PENDING = "_sudomimus_pending"
_SESSION = "_sudomimus_session"


def _requires_basic_terms(error: ConnectApiError | SessionApiError) -> bool:
    return error.status == 403 and error.reason == "LegalAgreementRequired"


def _requires_new_inquiry(error: ConnectApiError) -> bool:
    return (
        _requires_basic_terms(error)
        or (error.status == 403 and error.reason == "ClaimConsentRequired")
        or (error.status == 409 and error.reason == "AuthorizationArtifactStale")
    )


@dataclass(frozen=True)
class DjangoLoginConfig:
    application_anchor: str
    callback_url: str
    after_login_url: str
    after_logout_url: str
    via_url: str = "https://via.sudomimus.com/"
    pending_ttl_seconds: int = 600
    session_ttl_seconds: int = 2592000
    reauthentication_url: str | None = None

    def __post_init__(self) -> None:
        callback = urlsplit(self.callback_url)
        query = dict(parse_qsl(callback.query, keep_blank_values=True))
        if "exposure-key" in query or "confirmation-key" in query:
            raise ValueError("callback_url must not contain Inquiry keys")
        if self.pending_ttl_seconds <= 0 or self.session_ttl_seconds <= 0:
            raise ValueError("session TTLs must be positive")


class ConnectDjango:
    """Use a server-side Django session and an atomic credential store."""

    def __init__(
        self,
        config: DjangoLoginConfig,
        connect: ConnectClient,
        session: SessionClient,
        store: DjangoCredentialStore,
    ) -> None:
        if settings.SESSION_ENGINE == "django.contrib.sessions.backends.signed_cookies":
            raise ValueError("Sudomimus requires a server-side Django session backend")
        self.config = config
        self.connect = connect
        self.session = session
        self.store = store

    def start(self, request: HttpRequest) -> HttpResponse:
        if request.method != "POST":
            return HttpResponseNotAllowed(["POST"])
        inquiry = self.connect.establish(
            EstablishRequest(
                applicationAnchor=self.config.application_anchor,
                authenticationConstraints=None,
                realizeConstraints=None,
                returnMethods=[
                    ReturnMethodDeclaration(
                        root=ReturnMethodCallback(
                            type="CALLBACK", payload=Payload(callbackUrl=self.config.callback_url)
                        )
                    )
                ],
            )
        )
        request.session[_PENDING] = {
            "exposure": inquiry.exposureKey,
            "hidden": inquiry.hiddenKey,
            "expires": time.time() + self.config.pending_ttl_seconds,
        }
        via = urlsplit(self.config.via_url)
        query = dict(parse_qsl(via.query))
        query["exposure-key"] = inquiry.exposureKey
        return HttpResponseRedirect(
            urlunsplit((via.scheme, via.netloc, via.path, urlencode(query), via.fragment))
        )

    def callback(self, request: HttpRequest) -> HttpResponse:
        if request.method != "GET":
            return HttpResponseNotAllowed(["GET"])
        pending = request.session.get(_PENDING)
        exposure = request.GET.get("exposure-key")
        confirmation = request.GET.get("confirmation-key")
        if (
            not isinstance(pending, dict)
            or not exposure
            or not confirmation
            or exposure != pending.get("exposure")
            or not isinstance(hidden := pending.get("hidden"), str)
            or not hidden.strip()
            or not isinstance(expires := pending.get("expires"), (int, float))
            or not time.time() < expires < math.inf
        ):
            return HttpResponseBadRequest("Invalid or expired login callback")
        del request.session[_PENDING]
        try:
            issued = self.connect.redeem(
                RedeemRequest(
                    exposureKey=exposure,
                    hiddenKey=hidden,
                    confirmationKey=confirmation,
                )
            )
        except ConnectApiError as error:
            if _requires_new_inquiry(error):
                return HttpResponseRedirect(
                    self.config.reauthentication_url or self.config.after_logout_url
                )
            raise
        pair = TokenPair(issued.accessToken, issued.refreshToken)
        verified = self.session.verify_access_token(pair.access_token)
        request.session.cycle_key()
        session_id = uuid.uuid4().hex
        self.store.put(session_id, {
            "state": "authenticated",
            "subject": verified.body.sub,
            "access": pair.access_token,
            "refresh": pair.refresh_token,
            "expires": verified.body.exp,
        }, self.config.session_ttl_seconds)
        request.session[_SESSION] = session_id
        return HttpResponseRedirect(self.config.after_login_url)

    def current(self, request: HttpRequest) -> dict[str, str] | None:
        """Return current identity and access token, rotating credentials when needed."""
        session_id = request.session.get(_SESSION)
        if not isinstance(session_id, str):
            return None

        def access(
            value: Credential | None,
        ) -> tuple[Credential | None, dict[str, str] | Exception | None]:
            if value is None or value["state"] == "reauthentication-required":
                return value, None
            pending: PendingVerification
            if value["state"] == "pending-verification":
                pending = value
            else:
                if value["expires"] > time.time() + 30:
                    return value, {"subject": value["subject"], "access_token": value["access"]}
                try:
                    rotated = self.session.refresh(RefreshRequest(refreshToken=value["refresh"]))
                except (SessionApiError, SessionRefreshResponseError) as error:
                    if isinstance(error, SessionApiError):
                        if error.status == 401:
                            return None, None
                        if not _requires_basic_terms(error):
                            raise
                    return {
                        "state": "reauthentication-required",
                        "refresh": value["refresh"],
                    }, None
                pending = {
                    "state": "pending-verification",
                    "subject": value["subject"],
                    "pending_access": rotated.accessToken,
                    "refresh": rotated.refreshToken,
                }

            try:
                verified = self.session.verify_access_token(pending["pending_access"])
            except TokenError as error:
                return None, error
            except Exception as error:
                # Commit the replacement before propagating a key lookup failure.
                return pending, error
            if verified.body.sub != pending["subject"]:
                return None, None
            return {
                "state": "authenticated",
                "subject": pending["subject"],
                "access": pending["pending_access"],
                "refresh": pending["refresh"],
                "expires": verified.body.exp,
            }, {"subject": pending["subject"], "access_token": pending["pending_access"]}

        result = self.store.update(session_id, access)
        if isinstance(result, Exception):
            raise result
        return result

    def logout(self, request: HttpRequest) -> HttpResponse:
        if request.method != "POST":
            return HttpResponseNotAllowed(["POST"])
        session_id = request.session.get(_SESSION)
        if isinstance(session_id, str):

            def revoke(value: Credential | None) -> tuple[None, None]:
                if value is not None:
                    self.session.logout(LogoutRequest(refreshToken=value["refresh"]))
                return None, None

            self.store.update(session_id, revoke)
        request.session.flush()
        return HttpResponseRedirect(self.config.after_logout_url)
