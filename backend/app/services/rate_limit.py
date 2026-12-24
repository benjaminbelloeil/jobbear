"""How often one visitor may call a public endpoint.

Kept in memory: JobBear runs one process, and losing the counts on a restart only means a
visitor starts fresh. Going multi-process would need a shared store (a table, or Redis).
"""

import ipaddress
import threading
from collections import defaultdict, deque
from datetime import datetime, timedelta
from ipaddress import IPv4Address, IPv6Address

from fastapi import Request

# Forget idle visitors past this many, so a flood of addresses can't fill the memory.
MAX_TRACKED = 10_000


def visitor_ip(request: Request) -> IPv4Address | IPv6Address | None:
    """The caller's IP address, or None if it can't be read.

    `X-Real-IP` is set by Railway's proxy, which every request to the hosted API passes
    through. Without that proxy a caller could invent the header, so never trust it for
    more than a limit or a hint.
    """
    raw = request.headers.get("x-real-ip") or (request.client.host if request.client else "")
    try:
        return ipaddress.ip_address(raw.strip())
    except ValueError:
        return None


def visitor_key(request: Request) -> str:
    """Who is calling: their IP address, or their /64 network for IPv6.

    The per-address and daily limits (services.magic_link) don't depend on it.

    One home IPv6 connection owns a whole /64 (2^64 addresses), so counting single IPv6
    addresses would limit nobody.
    """
    address = visitor_ip(request)
    if address is None:
        return "unknown"
    if address.version == 6:
        return str(ipaddress.ip_network((address, 64), strict=False))
    return str(address)


class RateLimiter:
    """Sliding window: at most `limit` calls per key within `window`."""

    def __init__(self, window: timedelta) -> None:
        self._window = window
        self._calls: defaultdict[str, deque[datetime]] = defaultdict(deque)
        self._lock = threading.Lock()  # endpoints run in worker threads

    def allow(self, key: str, limit: int, now: datetime) -> bool:
        with self._lock:
            if len(self._calls) > MAX_TRACKED:
                self._forget_idle(now)
            calls = self._calls[key]
            while calls and calls[0] <= now - self._window:
                calls.popleft()
            if len(calls) >= limit:
                return False
            calls.append(now)
            return True

    def _forget_idle(self, now: datetime) -> None:
        idle = [k for k, calls in self._calls.items() if calls[-1] <= now - self._window]
        for key in idle:
            del self._calls[key]
