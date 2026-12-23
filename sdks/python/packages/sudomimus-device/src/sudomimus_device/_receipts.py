"""Local receipt times for split Device polling."""

import math
import time
import weakref
from collections.abc import Callable

from .models import DeviceAuthorizeResponse

# Mutable responses are unhashable. Track each instance only for its lifetime,
# even when two responses contain identical data.
_receipts: dict[int, float] = {}


def record_receipt(authorization: DeviceAuthorizeResponse) -> DeviceAuthorizeResponse:
    key = id(authorization)
    _receipts[key] = time.monotonic()
    weakref.finalize(authorization, _receipts.pop, key, None)
    return authorization


def poll_origin(
    authorization: DeviceAuthorizeResponse,
    now: Callable[[], float],
    received_at: float | None,
) -> float:
    if received_at is not None:
        if not math.isfinite(received_at):
            raise ValueError("received_at must be finite")
        return received_at
    receipt = _receipts.get(id(authorization))
    if receipt is None:
        return now()
    if now is time.monotonic:
        return receipt
    # Transfer the elapsed time when the authenticator uses a different clock.
    return now() - (time.monotonic() - receipt)
