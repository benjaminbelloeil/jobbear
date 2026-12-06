from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import DbSession
from app.config import settings
from app.schemas.stats import StatsSummary, WeeklyStats
from app.services.stats import get_summary, get_weekly

router = APIRouter(prefix="/stats", tags=["stats"])


@router.get("/summary", response_model=StatsSummary)
def summary(db: DbSession) -> StatsSummary:
    """Totals by status, response/OA/interview rates, avg days to first response."""
    return get_summary(db)


@router.get("/weekly", response_model=WeeklyStats)
def weekly(db: DbSession, weeks: Annotated[int, Query(ge=1, le=52)] = 12) -> WeeklyStats:
    """Applications per week for the last `weeks` weeks vs. settings.weekly_goal."""
    return get_weekly(db, weeks, settings.weekly_goal)
