"""Resume versions: upload, rename, replace, download, and how each one does.

Limits: PDF only, 5 MB each, MAX_PER_USER versions. The files live in Postgres, so these
keep one account from filling the disk and the nightly backup.
"""

from pathlib import PurePath
from typing import BinaryIO

from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Resume, User
from app.schemas.resume import ResumeRead
from app.services.stats import count_by_resume

MAX_RESUME_BYTES = 5 * 1024 * 1024
MAX_PER_USER = 10
NAME_LENGTH = 80
FILE_NAME_LENGTH = 200


class ResumeRejectedError(Exception):
    """The upload can't be stored. `too_large` separates 413 from 422 for the router."""

    def __init__(self, message: str, *, too_large: bool = False) -> None:
        super().__init__(message)
        self.too_large = too_large


class ResumeNameTakenError(Exception):
    """The user already has a version with this name."""


def _read_pdf(stream: BinaryIO) -> bytes:
    # Read one byte past the limit: enough to tell "too big" without reading it all.
    data = stream.read(MAX_RESUME_BYTES + 1)
    if len(data) > MAX_RESUME_BYTES:
        raise ResumeRejectedError("The file is larger than 5 MB.", too_large=True)
    # The content, not the name or the browser's Content-Type: both can say anything.
    if not data.startswith(b"%PDF-"):
        raise ResumeRejectedError("That isn't a PDF. Export your resume as PDF and upload that.")
    return data


def _clean_file_name(raw: str | None) -> str:
    """The last part of the path, without control characters, always ending in .pdf."""
    name = PurePath((raw or "").replace("\\", "/")).name
    name = "".join(ch for ch in name if ch.isprintable()).strip()
    stem = name[:-4] if name.lower().endswith(".pdf") else name
    return f"{stem[: FILE_NAME_LENGTH - 4].strip() or 'resume'}.pdf"


def _clean_name(raw: str) -> str:
    name = " ".join(raw.split())
    if not name:
        raise ResumeRejectedError("Give this version a name.")
    if len(name) > NAME_LENGTH:
        raise ResumeRejectedError(f"Keep the name under {NAME_LENGTH} characters.")
    return name


def _free_name(db: Session, user_id: int, wanted: str) -> str:
    """`wanted`, or "wanted 2", "wanted 3"... when it's taken.

    Only for names made from the file: everyone's file is called resume.pdf, and asking the
    user to rename it first would be in the way. A name they typed is never changed.
    """
    taken = set(db.scalars(select(Resume.name).where(Resume.user_id == user_id)))
    name, number = wanted, 2
    while name in taken:
        suffix = f" {number}"
        name, number = wanted[: NAME_LENGTH - len(suffix)] + suffix, number + 1
    return name


def _save(db: Session, name: str) -> None:
    try:
        db.commit()
    except IntegrityError as e:
        db.rollback()
        raise ResumeNameTakenError(f"You already have a version called '{name}'.") from e


def add_resume(
    db: Session, user_id: int, file_name: str | None, stream: BinaryIO, name: str | None = None
) -> Resume:
    data = _read_pdf(stream)
    _lock_versions(db, user_id)
    count = db.scalar(select(func.count()).select_from(Resume).where(Resume.user_id == user_id))
    if (count or 0) >= MAX_PER_USER:
        raise ResumeRejectedError(
            f"You can keep {MAX_PER_USER} versions. Delete one you no longer use first."
        )
    clean_file = _clean_file_name(file_name)
    if name and name.strip():
        final = _clean_name(name)
    else:
        final = _free_name(db, user_id, " ".join(clean_file[:-4].split())[:NAME_LENGTH].strip())
    resume = Resume(
        user_id=user_id,
        name=final,
        file_name=clean_file,
        size_bytes=len(data),
        data=data,
        is_default=not count,  # the first one: there is nothing else to send
    )
    db.add(resume)
    _save(db, final)
    db.refresh(resume)
    return resume


def update_resume(
    db: Session,
    resume: Resume,
    *,
    name: str | None = None,
    file_name: str | None = None,
    stream: BinaryIO | None = None,
    is_default: bool | None = None,
) -> Resume:
    """Rename a version, replace its PDF, or make it the default. What isn't given stays.

    Everything is checked before anything changes, so a bad file can't leave a new name.
    """
    new_name = _clean_name(name) if name is not None else resume.name
    if stream is not None:
        data = _read_pdf(stream)
        resume.data = data
        resume.size_bytes = len(data)
        resume.file_name = _clean_file_name(file_name)
    if is_default is not None:
        _set_default(db, resume, is_default)
    resume.name = new_name
    _save(db, new_name)
    db.refresh(resume)
    return resume


def _lock_versions(db: Session, user_id: int) -> None:
    """Make two requests that pick a default, or upload a first version, take turns."""
    db.execute(select(User.id).where(User.id == user_id).with_for_update())


def _set_default(db: Session, resume: Resume, is_default: bool) -> None:
    """Turn the default on (and off everywhere else) or off. No commit.

    `updated_at` is kept: it says when the resume changed, and this isn't a change to it.
    """
    _lock_versions(db, resume.user_id)
    keep_date = {"updated_at": Resume.updated_at}
    if is_default:
        # Before setting this one: the index allows a single default at any moment.
        db.execute(
            update(Resume)
            .where(Resume.user_id == resume.user_id, Resume.id != resume.id, Resume.is_default)
            .values(is_default=False, **keep_date)
        )
    db.execute(
        update(Resume).where(Resume.id == resume.id).values(is_default=is_default, **keep_date)
    )


def default_resume_id(db: Session, user_id: int) -> int | None:
    """The version a new application gets when nobody says which one was sent."""
    return db.scalar(select(Resume.id).where(Resume.user_id == user_id, Resume.is_default))


def list_resumes(db: Session, user_id: int) -> list[ResumeRead]:
    """Every version with its numbers, the most recently changed first."""
    rows = db.scalars(
        select(Resume)
        .where(Resume.user_id == user_id)
        .order_by(Resume.updated_at.desc(), Resume.id.desc())
    ).all()
    counts = count_by_resume(db, user_id)
    return [_read(row, counts.get(row.id, (0, 0, 0))) for row in rows]


def read_resume(db: Session, resume: Resume) -> ResumeRead:
    return _read(resume, count_by_resume(db, resume.user_id).get(resume.id, (0, 0, 0)))


def _read(resume: Resume, counts: tuple[int, int, int]) -> ResumeRead:
    sent, replies, interviews = counts
    return ResumeRead(
        id=resume.id,
        name=resume.name,
        file_name=resume.file_name,
        size_bytes=resume.size_bytes,
        is_default=resume.is_default,
        created_at=resume.created_at,
        updated_at=resume.updated_at,
        applications=sent,
        replies=replies,
        interviews=interviews,
        response_rate=replies / sent if sent else 0.0,
        interview_rate=interviews / sent if sent else 0.0,
    )
