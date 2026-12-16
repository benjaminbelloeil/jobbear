from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import CurrentUser, DbSession
from app.config import settings
from app.schemas.stats import SourceStat, StatsSummary, WeeklyStats
from app.services.preferences import effective_weekly_goal
from app.services.stats import get_by_source, get_summary, get_weekly

router = APIRouter(prefix="/stats", tags=["stats"])


@router.get("/summary", response_model=StatsSummary)
def summary(db: DbSession, user: CurrentUser) -> StatsSummary:
    """Totals by status, response/OA/interview rates, avg days to first response."""
    return get_summary(db, user.id)


@router.get("/weekly", response_model=WeeklyStats)
def weekly(
    db: DbSession, user: CurrentUser, weeks: Annotated[int, Query(ge=1, le=52)] = 12
) -> WeeklyStats:
    """Applications per week for the last `weeks` weeks vs. the weekly goal (the user's
    choice from onboarding/settings, else WEEKLY_GOAL from .env)."""
    return get_weekly(db, user.id, weeks, effective_weekly_goal(db, settings, user.id))


@router.get("/sources", response_model=list[SourceStat])
def sources(db: DbSession, user: CurrentUser) -> list[SourceStat]:
    """Applications, response rate and interview rate for each source."""
    return get_by_source(db, user.id)
