"""Finding a posting when the email gives no link and no place, as most hiring tools' don't."""

from datetime import timedelta
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.integrations.company_boards import find_posting
from app.integrations.job_postings import (
    Posting,
    PostingNotFoundError,
    PostingUnavailableError,
    fetch_posting,
)
from app.integrations.posting_clues import NO_CLUES, Clues, read_clues
from app.models import Application
from app.services import postings as service
from app.services.postings import MAX_TRIES, find_missing
from tests.test_email_applications import applications, run, says, store

ASHBY = "https://api.ashbyhq.com/posting-api/job-board/"
GREENHOUSE = "https://boards-api.greenhouse.io/v1/boards/"
SMART = "https://api.smartrecruiters.com/v1/companies/"
UUID = "6ed76ce8-4156-4b60-b120-403538bd66cd"
JOB = {"id": UUID, "title": "Backend Engineer", "location": "Zurich", "descriptionPlain": "Build"}
FOUND = (Posting("Ashby", "Nimbus", "Backend Engineer", "Zurich", False, "Build"), "https://a.b/1")


def sites(boards: dict[str, Any], asked: list[str] | None = None) -> httpx.Client:
    def answer(request: httpx.Request) -> httpx.Response:
        url = str(request.url).partition("?")[0]
        if asked is not None:
            asked.append(url)
        body = boards.get(url)
        return httpx.Response(404) if body is None else httpx.Response(200, json=body)

    return httpx.Client(transport=httpx.MockTransport(answer))


# --- What an email says about where the job is posted -------------------------------------------


@pytest.mark.parametrize(
    ("link", "board"),
    [
        ("https://jobs.ashbyhq.com/globex", ("Ashby", "globex")),
        ("https://you.ashbyhq.com/initech/survey/6ed7", ("Ashby", "initech")),
        (
            "https://job-boards.greenhouse.io/umbrella?utm_medium=email",
            ("Greenhouse", "umbrella"),
        ),
        ("https://jobs.lever.co/hooli/", ("Lever", "hooli")),
        (
            "https://t.lever-analytics.com/email-link?dest=https%3A%2F%2Fjobs.lever.co%2Fvandelay%2Fm%2F4",
            ("Lever", "vandelay"),
        ),
        ("https://wonka.workable.com/jobs/1234567/candidates/abc", ("Workable", "wonka")),
        ("https://apply.workable.com/surlabs/", ("Workable", "surlabs")),
        (
            "https://jobs.smartrecruiters.com/my-applications/AcmeInc/6ed",
            ("SmartRecruiters", "AcmeInc"),
        ),
        ("https://jobs.workable.com/?utm_campaign=x", None),
        ("https://www.ashbyhq.com/resources/report-abuse", None),
        ("https://jobs.lever.co/undefined/m/6ed7", None),
        ("https://job-boards.greenhouse.io/embed/job_app", None),
        ("https://jobs.ashbyhq.com/..%2F..%2Fadmin", None),
        ("https://jobs.ashbyhq.com.evil.example/acme", None),
        ("https://[", None),
    ],
)
def test_links_that_name_the_board(link: str, board: tuple[str, str] | None) -> None:
    assert read_clues("Acme", [], [link]).boards == ((board,) if board else ())


def test_the_sender_names_the_site() -> None:
    clues = read_clues("Nimbus", ["Nimbus <no-reply@ashbyhq.com>"], ["https://www.nimbus.com/x"])
    assert clues == Clues(sites=frozenset({"Ashby"}), names=("nimbus.com",))
    assert read_clues("Acme", ["Acme <no-reply@us.greenhouse-mail.io>"], []).sites == {"Greenhouse"}
    assert read_clues("Acme", ["LinkedIn <jobs-noreply@linkedin.com>"], []) == NO_CLUES


def test_only_the_site_that_sent_the_email_is_asked() -> None:
    asked: list[str] = []
    client = sites({f"{ASHBY}nimbus.com": {"jobs": [JOB]}}, asked)
    clues = Clues(sites=frozenset({"Ashby"}), names=("nimbus.com",))
    found = find_posting("Nimbus", "Backend Engineer", None, client, any_place=True, clues=clues)
    assert found and found[1] == f"https://jobs.ashbyhq.com/nimbus.com/{UUID}"
    assert all(url.startswith(ASHBY) for url in asked)


def test_a_named_board_is_the_only_one_asked() -> None:
    asked: list[str] = []
    client = sites({f"{ASHBY}globex-group": {"jobs": [JOB]}}, asked)
    clues = Clues(boards=(("Ashby", "globex-group"),))
    assert find_posting("Globex", "Backend Engineer", "Zurich", client, clues=clues)
    assert set(asked) == {f"{ASHBY}globex-group"}


@pytest.mark.parametrize(
    ("wanted", "place"),
    [
        ("United States (Remote)", "Remote - US"),
        ("US", "Austin, United States"),
        ("UK", "London, United Kingdom"),
    ],
)
def test_countries_written_short(wanted: str, place: str) -> None:
    client = sites({f"{ASHBY}acme": {"jobs": [JOB | {"location": place}]}})
    assert find_posting("Acme", "Backend Engineer", wanted, client)


# --- SmartRecruiters ----------------------------------------------------------------------------

SMART_JOB = {
    "id": "744000100000001",
    "name": "Backend Engineer",
    "company": {"name": "Acme, Inc.", "identifier": "AcmeInc"},
    "location": {"city": "Pune", "country": "in", "remote": False, "fullLocation": "Pune, India"},
}


def test_reads_smartrecruiters_from_a_link_and_a_board() -> None:
    sections = {
        "companyDescription": {"title": "Company Description", "text": "<p>We are Acme</p>"},
        "qualifications": {"title": "Qualifications", "text": "<ul><li>Python</li></ul>"},
        "videos": {"urls": []},
    }
    base = f"{SMART}AcmeInc/postings"
    client = sites(
        {
            base: {"content": [SMART_JOB]},
            f"{base}/744000100000001": SMART_JOB | {"jobAd": {"sections": sections}},
        }
    )
    posting = fetch_posting(
        "https://jobs.smartrecruiters.com/AcmeInc/744000100000001-backend-engineer", client
    )
    assert (posting.company, posting.location) == ("Acme, Inc.", "Pune, India")
    assert posting.text == "Company Description\nWe are Acme\n\nQualifications\n- Python"

    clues = Clues(boards=(("SmartRecruiters", "AcmeInc"),))
    found = find_posting("Acme", "Backend Engineer", None, client, any_place=True, clues=clues)
    assert found and found[1] == "https://jobs.smartrecruiters.com/AcmeInc/744000100000001"


# --- In the app ---------------------------------------------------------------------------------


def add(db: Session, links: list[str] | None = None) -> Application:
    store(db, sender="Nimbus Labs <no-reply@ashbyhq.com>", links=links)
    run(db, says(location=None))
    return applications(db)[0]


def finds(monkeypatch: pytest.MonkeyPatch, result: Any = FOUND) -> list[dict[str, Any]]:
    asked: list[dict[str, Any]] = []

    def look(*_args: Any, **how: Any) -> Any:
        asked.append(how)
        return result

    monkeypatch.setattr(service, "find_posting", look)
    return asked


def test_an_email_without_a_place_or_a_link_gets_both(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    asked = finds(monkeypatch)
    application = add(db_session)
    assert asked == [{"any_place": True, "clues": Clues(sites=frozenset({"Ashby"}))}]
    assert (application.posting_text, application.location) == ("Build", "Zurich")
    assert application.job_url == application.posting_source_url == "https://a.b/1"


@pytest.mark.parametrize(
    "dead",
    [
        "https://jobs.lever.co/undefined/m/6ed76ce8-4156-4b60-b120-403538bd66cd",
        "https://jobs.smartrecruiters.com/my-applications/AcmeInc/6ed76ce8-4156-4b60-b120",
    ],
)
def test_a_link_that_is_not_the_job_is_not_kept(db_session: Session, dead: str) -> None:
    assert add(db_session, [dead]).job_url is None


def test_a_careers_page_that_carries_the_job_id_is_kept(db_session: Session) -> None:
    link = "https://nimbus.example/careers?gh_jid=4412"
    assert add(db_session, [link]).job_url == link


def test_a_confirmation_completes_a_job_added_before(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    application = add(db_session)
    assert application.posting_text is None
    finds(monkeypatch)
    store(db_session, sender="Nimbus Labs <no-reply@ashbyhq.com>", message_id="<2@example.com>")
    run(db_session, says(location=None))
    assert applications(db_session) == [application]
    assert application.posting_text == "Build"


def test_what_was_missed_is_looked_for_again(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    application = add(db_session)
    asked = finds(monkeypatch, None)
    now = application.created_at
    assert [find_missing(db_session, now) for _ in range(MAX_TRIES + 1)] == [0] * (MAX_TRIES + 1)
    assert len(asked) == MAX_TRIES  # then it stops

    application.posting_tries = 0
    finds(monkeypatch)
    assert find_missing(db_session, now + timedelta(days=31)) == 0  # too old
    assert find_missing(db_session, now) == 1
    assert application.posting_text == "Build"


def test_one_failure_does_not_stop_the_others(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    first = add(db_session)
    store(db_session, body="Data Engineer role at Globex.", message_id="<2@example.com>")
    run(db_session, says(company="Globex", position="Data Engineer", location=None))

    def look(company: str, *_args: Any, **_how: Any) -> Any:
        if company == "Globex":
            raise RuntimeError
        return FOUND

    monkeypatch.setattr(service, "find_posting", look)
    assert find_missing(db_session, first.created_at) == 1
    assert [bool(a.posting_text) for a in applications(db_session)] == [True, False]


def test_a_removed_description_does_not_come_back(
    client: TestClient, db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    finds(monkeypatch)
    application = add(db_session)
    url = f"/applications/{application.id}"
    body = client.patch(url, json={"posting_text": None}).json()
    assert (body["posting_text"], body["job_url"]) == (None, None)  # the link was that job's too
    assert find_missing(db_session, application.created_at) == 0

    # Correcting the job is a reason to look again.
    client.patch(url, json={"location": "Bern"})
    assert find_missing(db_session, application.created_at) == 1


def test_a_posting_taken_down_is_looked_for_on_the_board(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    asked = finds(monkeypatch)

    def down(_url: str) -> Posting:
        raise PostingUnavailableError

    monkeypatch.setattr(service, "fetch_posting", down)
    application = add(db_session, [f"https://jobs.ashbyhq.com/nimbus/{UUID}"])
    assert (asked, application.posting_text) == ([], None)  # the site is down: try later

    def gone(_url: str) -> Posting:
        raise PostingNotFoundError

    monkeypatch.setattr(service, "fetch_posting", gone)
    assert find_missing(db_session, application.created_at) == 1
    assert application.job_url == f"https://jobs.ashbyhq.com/nimbus/{UUID}"
