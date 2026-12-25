"""Every link of an application in one list: the posting, the user's own, and the emails'."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Application, ApplicationLink
from app.schemas.application import LinkCreate
from app.schemas.email import LinkRead
from app.services import email_links
from app.services.email_applications import tidy_link

MAX_ADDED = 30


class TooManyLinksError(Exception):
    """The application already has MAX_ADDED links of the user's own."""


def _added(db: Session, application_id: int) -> list[ApplicationLink]:
    rows = select(ApplicationLink).where(ApplicationLink.application_id == application_id)
    return list(db.scalars(rows.order_by(ApplicationLink.id.desc())))


def _read(link: ApplicationLink) -> LinkRead:
    return LinkRead(
        kind="ADDED", url=link.url, text=link.label, found_at=link.created_at, id=link.id
    )


def all_links(db: Session, application: Application) -> list[LinkRead]:
    """The posting first, then the user's own links, then the emails'. Each address once."""
    # The second is where the description was found, when that is another page.
    postings = [application.job_url, application.posting_source_url]
    links = [
        *(LinkRead(kind="POSTING", url=url) for url in postings if url),
        *map(_read, _added(db, application.id)),
        *email_links.application_links(db, application.id),
    ]
    once: dict[str, LinkRead] = {}
    for link in links:
        # The user's own always shows: they need to see it to remove it.
        key = f"added {link.id}" if link.id is not None else tidy_link(link.url)
        once.setdefault(key, link)
    return list(once.values())


def add_link(db: Session, application: Application, link: LinkCreate) -> LinkRead:
    """Keep a link. The same address again only changes its name."""
    added = _added(db, application.id)
    row = next((one for one in added if one.url == link.url), None)
    if row is None:
        if len(added) >= MAX_ADDED:
            raise TooManyLinksError
        row = ApplicationLink(application_id=application.id, url=link.url)
        db.add(row)
    row.label = link.label
    db.commit()
    return _read(row)


def remove_link(db: Session, application: Application, link_id: int) -> bool:
    row = db.get(ApplicationLink, link_id)
    if row is None or row.application_id != application.id:
        return False
    db.delete(row)
    db.commit()
    return True
