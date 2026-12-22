from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, status

from app.api.deps import CurrentUser, DbSession
from app.config import settings
from app.schemas.system import StatusCheck, SystemStatus
from app.services.billing import is_operator
from app.services.system_status import get_system_status, run_ai_test

router = APIRouter(prefix="/system", tags=["system"])


@router.get("/status", response_model=SystemStatus)
def system_status(db: DbSession, user: CurrentUser) -> SystemStatus:
    """Every health check for the status page. Cheap: no AI call (see services.system_status)."""
    return get_system_status(db, settings, now=datetime.now(UTC), user_id=user.id)


@router.post(
    "/ai-test",
    response_model=StatusCheck,
    responses={403: {"description": "On a hosted server only its owner may spend the quota."}},
)
def system_ai_test(user: CurrentUser) -> StatusCheck:
    """One real AI call on a made-up email. A POST: it spends quota, so it's an action.

    A plain `def`: the call can take seconds, so FastAPI runs it in a worker thread.
    """
    if not is_operator(user, settings):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="The AI is run for you here; there's nothing to test.",
        )
    return run_ai_test(settings)
