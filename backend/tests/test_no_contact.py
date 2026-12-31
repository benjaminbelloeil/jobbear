"""A company without an address to write to: nobody to follow up with, so no reminders."""

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Application, ApplicationStatus, Company, NextAction, User


@pytest.fixture
def applications(db_session: Session, user: User) -> list[Application]:
    """Two at one company and one at another, all waiting long enough for a follow-up."""
    nimbus = Company(user_id=user.id, name="Nimbus")
    rows = [
        Application(
            user_id=user.id,
            company=company,
            position=position,
            applied_at=date.today() - timedelta(days=30),
        )
        for company, position in [
            (nimbus, "Engineer"),
            (nimbus, "Designer"),
            (Company(user_id=user.id, name="Acme"), "Engineer"),
        ]
    ]
    db_session.add_all(rows)
    db_session.commit()
    return rows


def reminded(client: TestClient) -> tuple[set[int], set[int], set[int]]:
    """The follow-ups on the follow-ups page, in "Needs you" and on the calendar."""
    due = {row["application"]["id"] for row in client.get("/follow-ups").json()}
    page = client.get("/applications", params={"needs_you": True}).json()
    events = client.get("/calendar").json()["events"]
    return (
        due,
        {row["id"] for row in page["items"]},
        {event["application_id"] for event in events if event["kind"] == "FOLLOW_UP"},
    )


def test_no_reminders_for_any_application_there_until_it_is_undone(
    client: TestClient, applications: list[Application]
) -> None:
    first, second, other = (row.id for row in applications)
    everything = {first, second, other}
    assert reminded(client) == (everything, everything, everything)

    said = client.post(f"/applications/{first}/contact/none")
    assert said.status_code == 200
    assert said.json()["none_exists"] is True
    assert reminded(client) == ({other}, {other}, {other})

    undone = client.delete(f"/applications/{second}/contact/none")
    assert undone.json()["none_exists"] is False
    assert reminded(client) == (everything, everything, everything)


def test_an_address_found_later_brings_the_reminders_back(
    client: TestClient, applications: list[Application]
) -> None:
    first = applications[0].id
    client.post(f"/applications/{first}/contact/none")
    saved = client.patch(f"/applications/{first}/contact", json={"address": "hr@nimbus.example"})
    assert saved.json()["none_exists"] is False
    assert first in reminded(client)[0]


def test_following_up_stops_being_the_next_step(
    client: TestClient, db_session: Session, applications: list[Application]
) -> None:
    first, second, other = applications
    first.next_action = other.next_action = NextAction.FOLLOW_UP
    second.next_action = NextAction.PREPARE_INTERVIEW
    db_session.commit()
    client.post(f"/applications/{first.id}/contact/none")
    db_session.expire_all()
    assert [row.next_action for row in applications] == [
        NextAction.WAITING,
        NextAction.PREPARE_INTERVIEW,
        NextAction.FOLLOW_UP,
    ]


def test_a_follow_up_picked_after_an_interview_comes_back(
    client: TestClient, db_session: Session, applications: list[Application]
) -> None:
    first = applications[0]
    first.status, first.next_action = ApplicationStatus.INTERVIEWING, NextAction.FOLLOW_UP
    db_session.commit()
    client.post(f"/applications/{first.id}/contact/none")
    assert first.id not in reminded(client)[0]
    client.delete(f"/applications/{first.id}/contact/none")
    assert first.id in reminded(client)[0]


def test_only_your_own(client: TestClient, db_session: Session, other_user: User) -> None:
    stranger = other_user
    row = Application(
        user_id=stranger.id,
        company=Company(user_id=stranger.id, name="Nimbus"),
        position="Engineer",
        applied_at=date.today(),
    )
    db_session.add(row)
    db_session.commit()
    assert client.post(f"/applications/{row.id}/contact/none").status_code == 404
    assert client.delete(f"/applications/{row.id}/contact/none").status_code == 404
    assert row.company.no_contact_email is False
