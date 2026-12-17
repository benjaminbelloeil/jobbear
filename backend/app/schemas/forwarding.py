from datetime import datetime

from pydantic import BaseModel


class ForwardingConfirmation(BaseModel):
    """Gmail's forwarding confirmation, caught at intake (services/forwarding.py)."""

    code: str | None
    link: str
    received_at: datetime


class ForwardingRead(BaseModel):
    """What the forwarding setup page needs (GET /forwarding)."""

    # False on a server without INBOUND_EMAIL_DOMAIN: there are no per-user addresses there.
    enabled: bool
    address: str | None
    confirmation: ForwardingConfirmation | None
    # Newest email in this account, however it arrived: the "it works" check.
    last_email_at: datetime | None
