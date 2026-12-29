from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.api.deps import CurrentUser, DbSession
from app.models.company import Company
from app.schemas.company import CompanyCreate, CompanyRead, CompanyUpdate
from app.services.ownership import get_owned

router = APIRouter(prefix="/companies", tags=["companies"])

SITE = ("website", "domain")


@router.get("", response_model=list[CompanyRead])
def list_companies(db: DbSession, user: CurrentUser) -> list[CompanyRead]:
    """Return all companies ordered by name."""
    db_companies = db.scalars(
        select(Company).where(Company.user_id == user.id).order_by(Company.name)
    ).all()
    return [CompanyRead.model_validate(db_company) for db_company in db_companies]


@router.post("", response_model=CompanyRead, status_code=status.HTTP_201_CREATED)
def create_company(payload: CompanyCreate, db: DbSession, user: CurrentUser) -> CompanyRead:
    """Create a company. Return 409 if the name already exists."""
    db_company = Company(**payload.model_dump(), user_id=user.id)
    db.add(db_company)
    try:
        db.commit()
    except IntegrityError as e:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"Company with name '{payload.name}' already exists.",
        ) from e
    db.refresh(db_company)
    return CompanyRead.model_validate(db_company)


@router.get("/{company_id}", response_model=CompanyRead)
def get_company(company_id: int, db: DbSession, user: CurrentUser) -> CompanyRead:
    """Return one company or 404."""
    db_company = get_owned(db, Company, company_id, user.id)
    if db_company is None:
        raise HTTPException(
            status_code=404,
            detail=f"Company with id '{company_id}' not found.",
        )
    return CompanyRead.model_validate(db_company)


@router.patch("/{company_id}", response_model=CompanyRead)
def update_company(
    company_id: int, payload: CompanyUpdate, db: DbSession, user: CurrentUser
) -> CompanyRead:
    """Apply only the fields that were sent (`payload.model_dump(exclude_unset=True)`)."""
    db_company = get_owned(db, Company, company_id, user.id)
    if db_company is None:
        raise HTTPException(
            status_code=404,
            detail=f"Company with id '{company_id}' not found.",
        )
    # Locked and read again: an address the user is saving right now must not be cleared below.
    db.refresh(db_company, with_for_update=True)
    changes = payload.model_dump(exclude_unset=True)
    if "name" in changes and changes["name"] is None:
        raise HTTPException(
            status_code=422,
            detail="Company name cannot be null.",
        )

    if any(changes.get(at, getattr(db_company, at)) != getattr(db_company, at) for at in SITE):
        # Another website: an address found on the old one is no longer the company's.
        db_company.contact_searched_at = None
        if db_company.contact_page is not None:
            db_company.contact_email = db_company.contact_page = None

    for field, value in changes.items():
        setattr(db_company, field, value)

    try:
        db.commit()
    except IntegrityError as e:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"Company with name '{payload.name}' already exists.",
        ) from e
    db.refresh(db_company)
    return CompanyRead.model_validate(db_company)


@router.delete("/{company_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_company(company_id: int, db: DbSession, user: CurrentUser) -> None:
    """Delete a company. Decide: block (409) if it still has applications, or cascade?"""
    db_company = get_owned(db, Company, company_id, user.id)
    if db_company is None:
        raise HTTPException(
            status_code=404,
            detail=f"Company with id '{company_id}' not found.",
        )
    if db_company.applications:
        raise HTTPException(
            status_code=409,
            detail=f"Company with id '{company_id}' cannot be deleted because it has applications.",
        )
    db.delete(db_company)
    db.commit()
