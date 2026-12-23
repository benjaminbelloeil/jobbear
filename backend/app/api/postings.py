from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, status

from app.api.deps import CurrentUser, DbSession
from app.integrations.job_postings import (
    PostingNotFoundError,
    PostingUnavailableError,
    UnsupportedLinkError,
)
from app.schemas.posting import PostingLookup, PostingRead
from app.services.postings import look_up
from app.services.rate_limit import RateLimiter

router = APIRouter(prefix="/postings", tags=["postings"])

# Far more than anyone applies in an hour; keeps one account from using JobBear as a scraper.
LOOKUPS_PER_HOUR = 60
_limiter = RateLimiter(timedelta(hours=1))


@router.post(
    "/lookup",
    response_model=PostingRead,
    responses={
        404: {"description": "The posting is no longer online."},
        422: {"description": "Not a link JobBear can read."},
        429: {"description": "Too many lookups in the last hour."},
        502: {"description": "The job site didn't answer."},
    },
)
def lookup_posting(payload: PostingLookup, db: DbSession, user: CurrentUser) -> PostingRead:
    """Read a Greenhouse, Lever or Ashby posting. Saves nothing: the form does that."""
    if not _limiter.allow(str(user.id), LOOKUPS_PER_HOUR, datetime.now(UTC)):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "That's a lot of links in one hour. Paste the description, or try again later.",
        )
    try:
        return look_up(db, user.id, payload.url)
    except UnsupportedLinkError as e:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "JobBear can read links from Greenhouse, Lever and Ashby. Paste the description.",
        ) from e
    except PostingNotFoundError as e:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND,
            f"{e} no longer has this posting. Paste the description if you still have it.",
        ) from e
    except PostingUnavailableError as e:
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY,
            f"{e} didn't answer. Try again, or paste the description.",
        ) from e
