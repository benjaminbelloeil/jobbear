"""The signed-in user's forwarding address (6.8e). Logic lives in services/forwarding.py."""

from fastapi import APIRouter, HTTPException, status

from app.api.deps import CurrentUser, DbSession
from app.config import settings
from app.models import User
from app.schemas.forwarding import ForwardingConfirmation, ForwardingRead
from app.services.forwarding import inbound_address, last_email_at, rotate_address

router = APIRouter(prefix="/forwarding", tags=["forwarding"])


def _read(db: DbSession, user: User) -> ForwardingRead:
    confirmation = None
    if user.forwarding_link and user.forwarding_requested_at:
        confirmation = ForwardingConfirmation(
            code=user.forwarding_code,
            link=user.forwarding_link,
            received_at=user.forwarding_requested_at,
        )
    address = inbound_address(user, settings)
    return ForwardingRead(
        enabled=address is not None,
        address=address,
        confirmation=confirmation,
        last_email_at=last_email_at(db, user.id),
    )


@router.get("", response_model=ForwardingRead)
def get_forwarding(db: DbSession, user: CurrentUser) -> ForwardingRead:
    """Your address, Gmail's pending confirmation if one arrived, and your newest email.

    The setup page polls this until `last_email_at` is set: that is the "it works" check.
    """
    return _read(db, user)


@router.post(
    "/rotate",
    response_model=ForwardingRead,
    responses={409: {"description": "Per-user addresses are off on this server."}},
)
def rotate_forwarding_address(db: DbSession, user: CurrentUser) -> ForwardingRead:
    """Replace your address with a new one. The old one is refused from now on.

    For when the address leaked and spam arrives. Your forwarding rule must be updated too.
    """
    if not settings.inbound_email_domain:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This server has no per-user forwarding addresses.",
        )
    return _read(db, rotate_address(db, user))
