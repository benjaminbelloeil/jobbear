"""FastAPI app factory, middleware, and router wiring."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import Depends, FastAPI, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.exc import DataError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.api import (
    account,
    applications,
    auth,
    billing,
    calendar,
    companies,
    emails,
    events,
    extension,
    forwarding,
    imports,
    mailbox,
    postings,
    preferences,
    resumes,
    stats,
    system,
)
from app.api.deps import get_current_user
from app.config import settings
from app.db import get_db
from app.integrations.error_tracking import init_error_tracking
from app.services.production_checks import production_problems


class HealthResponse(BaseModel):
    status: str
    database: str


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    if settings.environment == "production":
        problems = production_problems(settings)
        if problems:
            # Crash on purpose: Railway's health check then never passes, so the old version
            # keeps serving and the deploy log lists exactly what to fix.
            raise RuntimeError("Unsafe production settings:\n- " + "\n- ".join(problems))
    scheduler = None
    if settings.scheduler_enabled:
        from app.jobs import scheduler as jobs

        scheduler = jobs.create_scheduler()
        scheduler.start()
        jobs.active_scheduler = scheduler
    yield
    if scheduler is not None:
        jobs.active_scheduler = None
        scheduler.shutdown(wait=False)


def create_app() -> FastAPI:
    # Before the app exists, so Sentry's FastAPI integration can hook in. No-op without a DSN.
    init_error_tracking(settings)
    app = FastAPI(title="JobBear API", version="0.1.0", lifespan=lifespan)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        # The browser extension. Its id differs between a store install and a local one. Letting
        # any extension ask is safe: there are no cookies here, so without a key it gets a 401.
        allow_origin_regex=r"chrome-extension://[a-p]{32}",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(DataError)
    def refuse_unstorable_value(_request: Request, _error: DataError) -> JSONResponse:
        """A value the database can't hold (a NUL character, an id of 20 digits) is a bad
        request, not a crash. The error isn't echoed: it can quote the value."""
        return JSONResponse(
            {"detail": "Something in there can't be saved. Remove unusual characters."},
            status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    @app.get("/health", response_model=HealthResponse, tags=["health"])
    def health(response: Response, db: Annotated[Session, Depends(get_db)]) -> HealthResponse:
        """Liveness + database connectivity check."""
        try:
            db.execute(text("SELECT 1"))
        except SQLAlchemyError:
            response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
            return HealthResponse(status="degraded", database="unreachable")
        return HealthResponse(status="ok", database="ok")

    # Public routes. Each one is an explicit exception, and tests/test_auth.py lists the
    # same four (with /health above), so adding a fifth means changing that test too.
    # POST /auth/magic-link and /auth/magic-link/verify: you can't have a token before them.
    app.include_router(auth.router)
    app.include_router(emails.inbound_router)  # POST /emails/inbound: X-Inbound-Secret
    app.include_router(billing.webhook_router)  # POST /billing/webhooks/polar: signed by Polar

    # Not public: checks the extension's own key, on the router itself (api/extension.py).
    app.include_router(extension.router)

    # Everything else needs a valid JWT. The check sits here, on include_router, rather than
    # on each APIRouter: one place to read, and a new route added to any of these routers
    # is protected without anyone remembering to add it.
    protected = [Depends(get_current_user)]
    for router in (
        companies.router,
        applications.router,
        resumes.router,
        postings.router,
        events.router,
        stats.router,
        emails.router,
        calendar.router,
        system.router,
        imports.router,
        forwarding.router,
        extension.connections_router,
        preferences.router,
        account.router,
        auth.me_router,
        billing.router,
        mailbox.router,
    ):
        app.include_router(router, dependencies=protected)

    return app


app = create_app()
