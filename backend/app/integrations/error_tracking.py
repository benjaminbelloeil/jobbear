"""Optional crash reporting with Sentry (6.10c).

Off unless SENTRY_DSN is set, so a self-hosted copy sends nothing anywhere by default. When it
is on, JobBear sends the error and its stack trace, and nothing that identifies a person or
holds their data:

- `data_collection` turns off every category of personal data the SDK can collect: user
  identity, cookies, URL query strings (sign-in tokens travel in one), request bodies (email
  intake posts whole emails) and the variables inside stack frames (they can hold an email's
  text or an API key).
- `scrub_event` and `scrub_breadcrumb` run on everything before it leaves the process, as a
  second layer in case an SDK default changes. Log breadcrumbs are dropped entirely: the log
  is where "Sign-in link for …" lines go when EMAIL_PROVIDER=log.
"""

from typing import TYPE_CHECKING, Any, cast

from app.config import Settings

if TYPE_CHECKING:  # type names only: the SDK itself is imported lazily below
    from sentry_sdk.types import Event, Hint

# Request headers that are fine to keep: they help debugging and say nothing about the user.
_SAFE_HEADERS = {"content-type", "content-length", "accept", "user-agent", "host"}


def scrub_event(event: dict[str, Any], _hint: dict[str, Any]) -> dict[str, Any]:
    """Remove personal data from an error event before it is sent."""
    event.pop("user", None)
    request = event.get("request")
    if isinstance(request, dict):
        for key in ("data", "cookies", "query_string", "env"):
            request.pop(key, None)
        if isinstance(request.get("url"), str):
            request["url"] = request["url"].split("?", 1)[0]
        headers = request.get("headers")
        if isinstance(headers, dict):
            request["headers"] = {k: v for k, v in headers.items() if k.lower() in _SAFE_HEADERS}
    for exception in (event.get("exception") or {}).get("values") or []:
        for frame in (exception.get("stacktrace") or {}).get("frames") or []:
            frame.pop("vars", None)
    return event


def scrub_breadcrumb(crumb: dict[str, Any], _hint: dict[str, Any]) -> dict[str, Any] | None:
    """Drop log lines; keep other breadcrumbs (HTTP calls, SQL) without their query strings."""
    if crumb.get("category") == "log" or crumb.get("type") == "log":
        return None
    data = crumb.get("data")
    if isinstance(data, dict) and isinstance(data.get("url"), str):
        data["url"] = data["url"].split("?", 1)[0]
    return crumb


def _before_send(event: "Event", hint: "Hint") -> "Event | None":
    """Sentry's hook types events as a TypedDict; the scrubber works on plain dicts."""
    return cast("Event", scrub_event(cast(dict[str, Any], event), hint))


def init_error_tracking(settings: Settings) -> bool:
    """Start Sentry if a DSN is configured. Returns whether it started."""
    if not settings.sentry_dsn:
        return False

    import sentry_sdk  # only imported when used: self-hosters never load it

    sentry_sdk.init(
        dsn=settings.sentry_dsn,
        environment=settings.sentry_environment,
        traces_sample_rate=0.0,  # errors only, no performance tracing
        max_request_body_size="never",
        data_collection={
            "user_info": False,
            "cookies": {"mode": "off"},
            "url_query_params": {"mode": "off"},
            "http_bodies": [],
            "database_query_data": False,
            "stack_frame_variables": False,
        },
        before_send=_before_send,
        before_breadcrumb=scrub_breadcrumb,
    )
    return True
