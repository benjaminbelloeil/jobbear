"""Matching an email to its application (JOB-50, 4.4)."""

from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy.orm import Session

from app.integrations.matching import (
    candidate_domains,
    is_ats,
    match_application,
    match_email,
    sender_domain,
)
from app.models import (
    Application,
    ApplicationStatus,
    Company,
    Email,
    EventSource,
    StatusEvent,
    User,
)
from tests.conftest import default_user

# --- Pure string functions (no database) ---


@pytest.mark.parametrize(
    ("sender", "expected"),
    [
        ("Stripe <jobs@mail.stripe.com>", "mail.stripe.com"),
        ("JOBS@Stripe.COM", "stripe.com"),
        ('"Doe, Jane" <jane@acme.com.>', "acme.com"),
        ("not an email", None),
        ("", None),
        ("Stripe <jobs@>", None),
        ("jobs@localhost", None),
        ("jobs@.com", None),
        ("jobs@stripe.com <jobs@stripe.com>", "stripe.com"),
    ],
)
def test_sender_domain(sender: str, expected: str | None) -> None:
    assert sender_domain(sender) == expected


def test_candidate_domains_most_specific_first() -> None:
    assert candidate_domains("mail.careers.stripe.com") == [
        "mail.careers.stripe.com",
        "careers.stripe.com",
        "stripe.com",
    ]
    assert candidate_domains("stripe.com") == ["stripe.com"]


@pytest.mark.parametrize(
    ("domain", "expected"),
    [
        ("greenhouse.io", True),
        ("us.greenhouse-mail.io", True),
        ("hire.lever.co", True),
        ("ashbyhq.com", True),
        ("stripe.myworkday.com", True),
        ("stripe.com", False),
        # A lookalike must not count: "notlever.co" is not a subdomain of "lever.co".
        ("notlever.co", False),
    ],
)
def test_is_ats(domain: str, expected: bool) -> None:
    assert is_ats(domain) is expected


# --- match_application (database) ---


def match(db: Session, *args: Any, **kwargs: Any) -> Application | None:
    """match_application for the standard test account."""
    return match_application(db, default_user(db).id, *args, **kwargs)


def _company(db: Session, name: str, domain: str | None) -> Company:
    company = Company(name=name, domain=domain, user_id=default_user(db).id)
    db.add(company)
    db.flush()
    return company


def _application(
    db: Session,
    company: Company,
    position: str = "Backend Engineer",
    status: ApplicationStatus = ApplicationStatus.APPLIED,
    applied_at: date = date(2026, 10, 1),
) -> Application:
    application = Application(
        user_id=company.user_id,
        company=company,
        position=position,
        status=status,
        applied_at=applied_at,
    )
    db.add(application)
    db.flush()
    return application


@pytest.fixture
def stripe(db_session: Session) -> Company:
    return _company(db_session, "Stripe", "stripe.com")


@pytest.fixture
def box(db_session: Session) -> Company:
    return _company(db_session, "Box", "box.com")


def test_plain_company_domain(db_session: Session, stripe: Company) -> None:
    app = _application(db_session, stripe)
    assert match(db_session, "Stripe <jobs@stripe.com>", "Your application") == app


def test_subdomain_matches_parent_domain(db_session: Session, stripe: Company) -> None:
    app = _application(db_session, stripe)
    assert match(db_session, "jobs@mail.stripe.com", "Your application") == app


def test_stored_domain_with_www_and_capitals(db_session: Session) -> None:
    company = _company(db_session, "Klarna", "WWW.Klarna.com")
    app = _application(db_session, company)
    assert match(db_session, "talent@klarna.com", "Update") == app


def test_most_specific_company_domain_wins(db_session: Session, stripe: Company) -> None:
    atlas = _company(db_session, "Stripe Atlas", "atlas.stripe.com")
    _application(db_session, stripe)
    atlas_app = _application(db_session, atlas)
    assert match(db_session, "hi@mail.atlas.stripe.com", "Hello") == atlas_app


def test_ats_sender_matches_through_subject(
    db_session: Session, stripe: Company, box: Company
) -> None:
    app = _application(db_session, stripe)
    _application(db_session, box)
    assert match(db_session, "no-reply@greenhouse.io", "Stripe: next steps") == app


def test_ats_sender_matches_through_display_name(db_session: Session, stripe: Company) -> None:
    app = _application(db_session, stripe)
    sender = "Stripe Hiring Team <no-reply@us.greenhouse-mail.io>"
    assert match(db_session, sender, "Thanks for applying") == app


def test_ats_domain_is_never_used_as_company_domain(db_session: Session) -> None:
    # Even if someone stored greenhouse.io as a company's domain, an ATS sender
    # must not match through it.
    wrong = _company(db_session, "Greenhouse", "greenhouse.io")
    _application(db_session, wrong)
    assert match(db_session, "no-reply@greenhouse.io", "Your interview") is None


def test_company_name_must_be_a_whole_word(db_session: Session, box: Company) -> None:
    _application(db_session, box)
    subject = "Your weekly inbox digest"
    assert match(db_session, "no-reply@greenhouse.io", subject) is None


def test_unknown_sender(db_session: Session, stripe: Company) -> None:
    _application(db_session, stripe)
    assert match(db_session, "hello@random.dev", "Hi") is None


def test_junk_sender_still_matches_by_subject(db_session: Session, stripe: Company) -> None:
    app = _application(db_session, stripe)
    assert match(db_session, "not an email", "Stripe interview") == app


def test_longest_company_name_wins(db_session: Session) -> None:
    meta = _company(db_session, "Meta", "meta.com")
    labs = _company(db_session, "Meta Reality Labs", None)
    _application(db_session, meta)
    labs_app = _application(db_session, labs)
    subject = "Meta Reality Labs: interview"
    assert match(db_session, "no-reply@lever.co", subject) == labs_app


def test_two_unrelated_company_names_is_ambiguous(
    db_session: Session, stripe: Company, box: Company
) -> None:
    _application(db_session, stripe)
    _application(db_session, box)
    subject = "Stripe and Box are hiring"
    assert match(db_session, "no-reply@lever.co", subject) is None


def test_two_companies_with_the_same_domain_is_ambiguous(db_session: Session) -> None:
    _application(db_session, _company(db_session, "Alphabet", "google.com"))
    _application(db_session, _company(db_session, "Google", "google.com"))
    assert match(db_session, "jobs@google.com", "Hello") is None


def test_several_open_applications_without_position_is_ambiguous(
    db_session: Session, stripe: Company
) -> None:
    _application(db_session, stripe, position="Backend Engineer")
    _application(db_session, stripe, position="Data Engineer", applied_at=date(2026, 11, 1))
    assert match(db_session, "jobs@stripe.com", "Your application") is None


def test_several_open_applications_picked_by_position(db_session: Session, stripe: Company) -> None:
    _application(db_session, stripe, position="Backend Engineer")
    data = _application(db_session, stripe, position="Data Engineer")
    subject = "Your Data Engineer application"
    assert match(db_session, "jobs@stripe.com", subject) == data


def test_closed_applications_are_ignored(db_session: Session, stripe: Company) -> None:
    _application(db_session, stripe, position="Intern", status=ApplicationStatus.REJECTED)
    _application(db_session, stripe, position="Old role", status=ApplicationStatus.WITHDRAWN)
    current = _application(db_session, stripe, position="Backend Engineer")
    assert match(db_session, "jobs@stripe.com", "Next steps") == current


def test_ghosted_application_can_come_back(db_session: Session, stripe: Company) -> None:
    app = _application(db_session, stripe, status=ApplicationStatus.GHOSTED)
    assert match(db_session, "jobs@stripe.com", "Sorry for the delay") == app


def _close(db: Session, app: Application, at: datetime) -> Application:
    app.status_events.append(
        StatusEvent(
            from_status=ApplicationStatus.APPLIED,
            to_status=app.status,
            source=EventSource.MANUAL,
            occurred_at=at,
        )
    )
    db.flush()
    return app


CLOSED_AT = datetime(2026, 11, 1, tzinfo=UTC)
BEFORE = CLOSED_AT - timedelta(days=20)
AFTER = CLOSED_AT + timedelta(days=20)


def test_old_email_links_the_closed_application(db_session: Session, stripe: Company) -> None:
    # History: an email from before the closing still belongs to that application.
    accepted = _close(
        db_session, _application(db_session, stripe, status=ApplicationStatus.ACCEPTED), CLOSED_AT
    )
    found = match(db_session, "jobs@stripe.com", "Welcome", received_at=BEFORE)
    assert found == accepted


def test_newer_email_is_not_swallowed_by_a_closed_application(
    db_session: Session, stripe: Company
) -> None:
    # After the rejection: maybe a re-application not added yet. Leave it for review.
    _close(
        db_session, _application(db_session, stripe, status=ApplicationStatus.REJECTED), CLOSED_AT
    )
    assert match(db_session, "jobs@stripe.com", "Thanks", received_at=AFTER) is None
    assert match(db_session, "jobs@stripe.com", "Thanks") is None  # no date: no guess


def test_an_open_application_wins_over_closed_ones(db_session: Session, stripe: Company) -> None:
    _application(db_session, stripe, position="Old role", status=ApplicationStatus.REJECTED)
    current = _application(db_session, stripe, position="New role")
    assert match(db_session, "jobs@stripe.com", "Update") == current


def test_several_closed_applications_need_the_position_in_the_subject(
    db_session: Session, stripe: Company
) -> None:
    for position in ("Backend", "Data"):
        _close(
            db_session,
            _application(db_session, stripe, position=position, status=ApplicationStatus.REJECTED),
            CLOSED_AT,
        )
    assert match(db_session, "jobs@stripe.com", "Update", received_at=BEFORE) is None
    data = match(db_session, "jobs@stripe.com", "Your Data application", received_at=BEFORE)
    assert data is not None and data.position == "Data"


def test_workday_local_part_names_the_company(db_session: Session) -> None:
    coke = _company(db_session, "Coca-Cola", None)
    app = _application(db_session, coke)
    sender = "coca-cola@myworkday.com <coca-cola@myworkday.com>"
    assert match(db_session, sender, "We received your application") == app


@pytest.mark.parametrize("sender", ["no-reply@myworkday.com", "careers@greenhouse.io"])
def test_generic_ats_local_parts_name_nobody(db_session: Session, sender: str) -> None:
    careers = _company(db_session, "Careers", None)  # a company literally named like a mailbox
    _application(db_session, careers)
    assert match(db_session, sender, "We received your application") is None


def test_match_email_uses_sender_and_subject(db_session: Session, stripe: Company) -> None:
    app = _application(db_session, stripe)
    email = Email(
        user_id=default_user(db_session).id,
        message_id="<abc@mail.stripe.com>",
        sender="Stripe <jobs@mail.stripe.com>",
        subject="Interview invitation",
        received_at=datetime(2026, 12, 1, tzinfo=UTC),
    )
    assert match_email(db_session, email) == app


def test_ats_sender_matches_through_reply_to_domain(db_session: Session, stripe: Company) -> None:
    app = _application(db_session, stripe)
    assert (
        match(
            db_session,
            "no-reply@greenhouse.io",
            "An update on your application",  # no company name to go on
            reply_to="Sam <sam@stripe.com>",
        )
        == app
    )


def test_ats_reply_to_is_ignored_like_an_ats_sender(db_session: Session, stripe: Company) -> None:
    _application(db_session, stripe)
    assert (
        match(db_session, "no-reply@greenhouse.io", "Update", reply_to="talent@greenhouse.io")
        is None
    )


def test_another_users_company_is_never_matched(db_session: Session, other_user: User) -> None:
    theirs = Company(name="Stripe", domain="stripe.com", user_id=other_user.id)
    db_session.add(
        Application(
            user_id=other_user.id, company=theirs, position="Engineer", applied_at=date(2026, 10, 1)
        )
    )
    db_session.flush()

    assert match(db_session, "jobs@stripe.com", "Interview at Stripe") is None
