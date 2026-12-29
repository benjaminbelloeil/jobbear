from datetime import UTC, date, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import selectinload

from app.api.deps import CurrentUser, DbSession
from app.api.postings import check_lookup_limit
from app.models.application import Application
from app.models.company import Company
from app.models.email import Email
from app.models.enums import ApplicationStatus, EventSource
from app.models.resume import Resume
from app.models.status_event import StatusEvent
from app.schemas.application import (
    ApplicationCreate,
    ApplicationDetail,
    ApplicationPage,
    ApplicationRead,
    ApplicationSort,
    ApplicationUpdate,
    ContactRead,
    ContactUpdate,
    LinkCreate,
    StatusChangeRequest,
)
from app.schemas.email import ApplicationEmailRead, LinkRead
from app.services import application_links, mailbox, status_rules
from app.services.contact import find_contact, save_contact, search_website
from app.services.follow_ups import WAITING_STEPS, needs_the_user
from app.services.ownership import get_owned
from app.services.postings import find_and_save, forget_posting
from app.services.rate_limit import RateLimiter
from app.services.resumes import default_resume_id
from app.services.status_rules import InvalidTransitionError, default_next_action

router = APIRouter(prefix="/applications", tags=["applications"])

# More than anyone needs; keeps one account from using JobBear to crawl websites.
CONTACT_SEARCHES_PER_HOUR = 60
_contact_searches = RateLimiter(timedelta(hours=1))


def _check_resume(db: DbSession, resume_id: int | None, user_id: int) -> None:
    """404 unless the resume version is this user's (or none was given)."""
    if resume_id is not None and get_owned(db, Resume, resume_id, user_id) is None:
        raise HTTPException(status_code=404, detail=f"Resume with id '{resume_id}' not found.")


@router.get("", response_model=ApplicationPage)
def list_applications(
    db: DbSession,
    user: CurrentUser,
    status_filter: Annotated[list[ApplicationStatus] | None, Query(alias="status")] = None,
    company_id: int | None = None,
    resume_id: int | None = None,
    needs_you: bool = False,
    q: Annotated[str, Query(max_length=100)] = "",
    applied_from: date | None = None,
    applied_to: date | None = None,
    sort: ApplicationSort = ApplicationSort.APPLIED_AT_DESC,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
) -> ApplicationPage:
    """List applications with filters, sorting, and pagination.

    - `status` may be repeated (`?status=APPLIED&status=OA`).
    - `needs_you=true`: only those whose next step is the user's, due follow-ups included.
    - `sort=own_steps`: follow-ups last, after steps only the user can take.
    - `q`: every word must be in the position or the company's name, in any order.
    - `applied_from` / `applied_to` are inclusive bounds on `applied_at`.
    - Return the total count *before* pagination so the UI can render page numbers.
    """
    db_query = select(Application).where(Application.user_id == user.id)
    if status_filter is not None:
        db_query = db_query.where(Application.status.in_(status_filter))
    if company_id is not None:
        db_query = db_query.where(Application.company_id == company_id)
    if resume_id is not None:
        db_query = db_query.where(Application.resume_id == resume_id)
    if needs_you:
        db_query = db_query.where(needs_the_user(db, user.id, datetime.now(UTC)))
    for word in q.split():
        # autoescape: a typed % or _ is looked for, not treated as "anything".
        # EXISTS instead of a JOIN: sorting by company below already joins that table.
        db_query = db_query.where(
            or_(
                Application.position.icontains(word, autoescape=True),
                Application.company.has(Company.name.icontains(word, autoescape=True)),
            )
        )
    if applied_from is not None:
        db_query = db_query.where(Application.applied_at >= applied_from)
    if applied_to is not None:
        db_query = db_query.where(Application.applied_at <= applied_to)
    total = db.scalar(select(func.count()).select_from(db_query.subquery())) or 0
    if sort == ApplicationSort.APPLIED_AT_DESC:
        db_query = db_query.order_by(Application.applied_at.desc())
    elif sort == ApplicationSort.APPLIED_AT_ASC:
        db_query = db_query.order_by(Application.applied_at)
    elif sort == ApplicationSort.LAST_ACTIVITY_DESC:
        db_query = db_query.order_by(Application.last_activity_at.desc())
    elif sort == ApplicationSort.COMPANY_ASC:
        db_query = db_query.join(Company).order_by(Company.name)
    elif sort == ApplicationSort.OWN_STEPS_FIRST:
        # Here and not in the frontend, which only gets one page: enough due follow-ups would
        # fill it and push out an older interview. False sorts before true.
        db_query = db_query.order_by(
            Application.next_action.in_(WAITING_STEPS), Application.last_activity_at.desc()
        )
    # applied_at is a day with no time, so ties are common: the one added last goes on top.
    # Oldest first is the exception, where it goes at the bottom.
    oldest_first = sort == ApplicationSort.APPLIED_AT_ASC
    db_query = db_query.order_by(Application.id if oldest_first else Application.id.desc())
    rows = db.scalars(
        db_query.offset((page - 1) * page_size)
        .options(selectinload(Application.company))
        .limit(page_size)
    ).all()
    return ApplicationPage(
        items=[ApplicationRead.model_validate(application) for application in rows],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.post("", response_model=ApplicationDetail, status_code=status.HTTP_201_CREATED)
def create_application(
    payload: ApplicationCreate, db: DbSession, user: CurrentUser
) -> ApplicationDetail:
    """Create an application in APPLIED with the default next action.

    Also write the initial status_events row (from_status=None → APPLIED, source=MANUAL)
    and set last_activity_at. 404 if company_id or resume_id doesn't exist.
    """
    if get_owned(db, Company, payload.company_id, user.id) is None:
        raise HTTPException(
            status_code=404,
            detail=f"Company with id '{payload.company_id}' not found.",
        )
    _check_resume(db, payload.resume_id, user.id)
    values = payload.model_dump()
    # Left out means "the usual one"; null means "I don't want to record it".
    if "resume_id" not in payload.model_fields_set:
        values["resume_id"] = default_resume_id(db, user.id)
    application = Application(
        **values,
        user_id=user.id,
        status=ApplicationStatus.APPLIED,
        next_action=default_next_action(ApplicationStatus.APPLIED),
        last_activity_at=datetime.now(UTC),
        posting_saved_at=datetime.now(UTC) if payload.posting_text else None,
    )
    status_event = StatusEvent(
        from_status=None,
        to_status=ApplicationStatus.APPLIED,
        source=EventSource.MANUAL,
    )
    application.status_events.append(status_event)
    db.add(application)
    db.commit()
    db.refresh(application)
    return ApplicationDetail.model_validate(application)


@router.get("/{application_id}", response_model=ApplicationDetail)
def get_application(application_id: int, db: DbSession, user: CurrentUser) -> ApplicationDetail:
    """Return one application (with its company) or 404."""
    db_application = get_owned(db, Application, application_id, user.id)
    if db_application is None:
        raise HTTPException(
            status_code=404,
            detail=f"Application with id '{application_id}' not found.",
        )
    return ApplicationDetail.model_validate(db_application)


@router.get("/{application_id}/links", response_model=list[LinkRead])
def list_links(application_id: int, db: DbSession, user: CurrentUser) -> list[LinkRead]:
    """The user's own links, and the useful ones in the emails."""
    db_application = get_owned(db, Application, application_id, user.id)
    if db_application is None:
        raise HTTPException(
            status_code=404,
            detail=f"Application with id '{application_id}' not found.",
        )
    return application_links.all_links(db, db_application)


@router.get("/{application_id}/contact", response_model=ContactRead)
def get_contact(application_id: int, db: DbSession, user: CurrentUser) -> ContactRead:
    """The address to write to about this application, if one is known already."""
    db_application = get_owned(db, Application, application_id, user.id)
    if db_application is None:
        raise HTTPException(
            status_code=404,
            detail=f"Application with id '{application_id}' not found.",
        )
    return find_contact(db_application)


@router.post(
    "/{application_id}/contact/search",
    response_model=ContactRead,
    responses={429: {"description": "Too many searches in the last hour."}},
)
def search_contact(application_id: int, db: DbSession, user: CurrentUser) -> ContactRead:
    """Look for an address on the company's website and keep it. Takes some seconds."""
    db_application = get_owned(db, Application, application_id, user.id)
    if db_application is None:
        raise HTTPException(
            status_code=404,
            detail=f"Application with id '{application_id}' not found.",
        )
    if not _contact_searches.allow(str(user.id), CONTACT_SEARCHES_PER_HOUR, datetime.now(UTC)):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "That's a lot of searches in one hour. Type the address, or try again later.",
        )
    return search_website(db, db_application)


@router.patch("/{application_id}/contact", response_model=ContactRead)
def update_contact(
    application_id: int, payload: ContactUpdate, db: DbSession, user: CurrentUser
) -> ContactRead:
    """Keep the address the user typed, so no application at this company asks again."""
    db_application = get_owned(db, Application, application_id, user.id)
    if db_application is None:
        raise HTTPException(
            status_code=404,
            detail=f"Application with id '{application_id}' not found.",
        )
    return save_contact(db, db_application, payload.address)


@router.post("/{application_id}/followed-up", response_model=ApplicationDetail)
def followed_up(application_id: int, db: DbSession, user: CurrentUser) -> ApplicationDetail:
    """The user wrote to the company today: the next follow-up is counted from now."""
    db_application = get_owned(db, Application, application_id, user.id)
    if db_application is None:
        raise HTTPException(
            status_code=404,
            detail=f"Application with id '{application_id}' not found.",
        )
    status_rules.set_followed_up(db_application, datetime.now(UTC))
    db.commit()
    db.refresh(db_application)
    return ApplicationDetail.model_validate(db_application)


@router.get("/{application_id}/emails", response_model=list[ApplicationEmailRead])
def list_emails(application_id: int, db: DbSession, user: CurrentUser) -> list[Email]:
    """The emails about this application, newest first. GET /emails/{id}/body has the text."""
    if get_owned(db, Application, application_id, user.id) is None:
        raise HTTPException(
            status_code=404,
            detail=f"Application with id '{application_id}' not found.",
        )
    return list(
        db.scalars(
            select(Email)
            .where(Email.application_id == application_id, Email.user_id == user.id)
            .order_by(Email.received_at.desc(), Email.id.desc())
        )
    )


@router.post(
    "/{application_id}/links", response_model=LinkRead, status_code=status.HTTP_201_CREATED
)
def add_link(
    application_id: int, payload: LinkCreate, db: DbSession, user: CurrentUser
) -> LinkRead:
    """Keep a link of the user's own with this application."""
    db_application = get_owned(db, Application, application_id, user.id)
    if db_application is None:
        raise HTTPException(
            status_code=404,
            detail=f"Application with id '{application_id}' not found.",
        )
    try:
        return application_links.add_link(db, db_application, payload)
    except application_links.TooManyLinksError:
        raise HTTPException(
            status_code=409,
            detail=f"You can add {application_links.MAX_ADDED} links. Remove one first.",
        ) from None


@router.delete("/{application_id}/links/{link_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_link(application_id: int, link_id: int, db: DbSession, user: CurrentUser) -> None:
    db_application = get_owned(db, Application, application_id, user.id)
    if db_application is None or not application_links.remove_link(db, db_application, link_id):
        raise HTTPException(status_code=404, detail="That link is already gone.")


@router.post(
    "/{application_id}/posting/find",
    response_model=ApplicationDetail,
    responses={
        404: {"description": "No such application, or the job wasn't found."},
        429: {"description": "Too many lookups in the last hour."},
    },
)
def find_posting(application_id: int, db: DbSession, user: CurrentUser) -> ApplicationDetail:
    """Look for the job description on the company's own job board and save it."""
    db_application = get_owned(db, Application, application_id, user.id)
    if db_application is None:
        raise HTTPException(
            status_code=404,
            detail=f"Application with id '{application_id}' not found.",
        )
    if not db_application.posting_text:  # never replace what the user already has
        check_lookup_limit(user.id)
        if not find_and_save(db_application, datetime.now(UTC)):
            hint = "" if db_application.location else "Add the job's location and try again, or c"
            raise HTTPException(
                status_code=404,
                detail="JobBear couldn't find this exact job on the company's own job board. "
                f"{hint or 'C'}opy the page and paste it here.",
            )
        db.commit()
        db.refresh(db_application)
    return ApplicationDetail.model_validate(db_application)


@router.patch("/{application_id}", response_model=ApplicationDetail)
def update_application(
    application_id: int, payload: ApplicationUpdate, db: DbSession, user: CurrentUser
) -> ApplicationDetail:
    """Partial update of non-status fields."""
    db_application = get_owned(db, Application, application_id, user.id)
    if db_application is None:
        raise HTTPException(
            status_code=404,
            detail=f"Application with id '{application_id}' not found.",
        )
    changes = payload.model_dump(exclude_unset=True)
    required_fields = ["company_id", "position", "source", "remote", "next_action", "applied_at"]
    for field in required_fields:
        if field in changes and changes[field] is None:
            raise HTTPException(
                status_code=422,
                detail=f"{field} cannot be null.",
            )

    if "company_id" in changes and get_owned(db, Company, changes["company_id"], user.id) is None:
        raise HTTPException(
            status_code=404,
            detail=f"Company with id '{changes['company_id']}' not found.",
        )

    _check_resume(db, changes.get("resume_id"), user.id)

    about_the_job = {"company_id", "position", "location", "job_url"} & changes.keys()
    if any(changes[field] != getattr(db_application, field) for field in about_the_job):
        db_application.posting_tries = 0  # corrected: worth looking for the posting again
    if "posting_text" in changes and changes["posting_text"] is None:
        if db_application.posting_text:
            forget_posting(db_application)
    elif "posting_text" in changes and changes["posting_text"] != db_application.posting_text:
        # "Saved on" is when this text was saved, not when the application was last edited.
        changes["posting_saved_at"] = datetime.now(UTC)
        changes["posting_source_url"] = None  # now it is the user's own text

    for field, value in changes.items():
        setattr(db_application, field, value)

    db.commit()
    db.refresh(db_application)
    return ApplicationDetail.model_validate(db_application)


@router.delete("/{application_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_application(application_id: int, db: DbSession, user: CurrentUser) -> None:
    """Delete an application; its status_events are removed by the FK cascade.

    Its emails stay, marked as handled: without that, each one would turn up in the Inbox
    again, asking about the application the user just deleted.
    """
    db_application = get_owned(db, Application, application_id, user.id)
    if db_application is None:
        raise HTTPException(
            status_code=404,
            detail=f"Application with id '{application_id}' not found.",
        )
    for email in db_application.emails:
        email.reviewed_at = email.reviewed_at or datetime.now(UTC)
    mailbox.forget_application(db, application_id)
    db.delete(db_application)
    db.commit()


@router.post("/{application_id}/status", response_model=ApplicationDetail)
def change_status(
    application_id: int, payload: StatusChangeRequest, db: DbSession, user: CurrentUser
) -> ApplicationDetail:
    """Change status and write a status_events row (source=MANUAL).

    Keep this thin: delegate to `services.status_rules.change_status`, which validates
    the transition (422 if not allowed), sets the default next_action, and logs the event.
    """
    db_application = get_owned(db, Application, application_id, user.id)
    if db_application is None:
        raise HTTPException(
            status_code=404,
            detail=f"Application with id '{application_id}' not found.",
        )
    try:
        status_rules.change_status(
            db=db,
            application=db_application,
            to_status=payload.to_status,
            source=EventSource.MANUAL,
            note=payload.note,
        )
    except InvalidTransitionError as e:
        raise HTTPException(
            status_code=422,
            detail=f"{e}",
        ) from e
    db.commit()
    db.refresh(db_application)
    return ApplicationDetail.model_validate(db_application)
