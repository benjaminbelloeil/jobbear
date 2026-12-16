from datetime import UTC, datetime

from fastapi import APIRouter

from app.api.deps import CurrentUser, DbSession
from app.config import settings
from app.schemas.preferences import OnboardingStatus, PreferencesRead, PreferencesUpdate
from app.services.preferences import onboarding_status, read_preferences, update_preferences

router = APIRouter(tags=["preferences"])


@router.get("/preferences", response_model=PreferencesRead)
def get_preferences(db: DbSession, user: CurrentUser) -> PreferencesRead:
    """The weekly goal in effect and whether onboarding is done."""
    result = read_preferences(db, settings, user.id)
    db.commit()  # the first read creates the row
    return result


@router.patch("/preferences", response_model=PreferencesRead)
def patch_preferences(
    payload: PreferencesUpdate, db: DbSession, user: CurrentUser
) -> PreferencesRead:
    """Change the weekly goal (1-200) and/or mark onboarding finished (true) or to redo (false)."""
    return update_preferences(db, settings, user.id, payload, now=datetime.now(UTC))


@router.get("/onboarding", response_model=OnboardingStatus)
def get_onboarding(db: DbSession, user: CurrentUser) -> OnboardingStatus:
    """The setup checklist, computed from real state (see services.preferences)."""
    result = onboarding_status(db, settings, user.id)
    db.commit()
    return result
