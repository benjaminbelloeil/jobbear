"""Reading a job posting from its link (integrations.job_postings, services.postings)."""

from collections.abc import Callable
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api import postings as api
from app.integrations import job_postings
from app.integrations.job_postings import (
    Posting,
    PostingNotFoundError,
    PostingUnavailableError,
    UnsupportedLinkError,
    fetch_posting,
    parse_link,
)
from app.models import Company
from app.services import postings as service
from tests.test_email_applications import applications, run, says, store

JOB = "6ed76ce8-4156-4b60-b120-403538bd66cd"


def answers(body: Any, status: int = 200) -> httpx.Client:
    return httpx.Client(
        transport=httpx.MockTransport(lambda _request: httpx.Response(status, json=body))
    )


@pytest.mark.parametrize(
    ("link", "api_url"),
    [
        (
            "https://job-boards.greenhouse.io/acme/jobs/4412?gh_src=x",
            "https://boards-api.greenhouse.io/v1/boards/acme/jobs/4412",
        ),
        (
            "https://boards.greenhouse.io/embed/job_app?for=acme&token=4412",
            "https://boards-api.greenhouse.io/v1/boards/acme/jobs/4412",
        ),
        (
            "https://www.acme.com/careers?gh_jid=4412",
            "https://boards-api.greenhouse.io/v1/boards/acme/jobs/4412",
        ),
        (
            f"https://jobs.lever.co/acme/{JOB}/apply",
            f"https://api.lever.co/v0/postings/acme/{JOB}?mode=json",
        ),
        (
            f"https://jobs.eu.lever.co/acme/{JOB}",
            f"https://api.eu.lever.co/v0/postings/acme/{JOB}?mode=json",
        ),
        (
            f"https://jobs.ashbyhq.com/Acme%20Labs/{JOB}/application",
            "https://api.ashbyhq.com/posting-api/job-board/Acme%20Labs",
        ),
    ],
)
def test_links_lead_to_the_sites_public_api(link: str, api_url: str) -> None:
    assert parse_link(link).api_url == api_url


@pytest.mark.parametrize(
    "link",
    [
        "https://www.linkedin.com/jobs/view/123",
        "https://jobs.lever.co/acme",
        "https://job-boards.greenhouse.io/acme/jobs/abc",
        # Attempts to reach something else through the company or the id.
        "https://job-boards.greenhouse.io/..%2F..%2Fadmin/jobs/1",
        "https://job-boards.greenhouse.io/acme%3Fx=/jobs/1",
        "https://jobs.lever.co/acme/169.254.169.254",
        "http://localhost/?gh_jid=1",
        "https://jobs.lever.co.evil.example/acme/" + JOB,
        "https://[",
        "not a link",
    ],
)
def test_other_links_are_refused_without_a_request(link: str) -> None:
    with pytest.raises(UnsupportedLinkError):
        parse_link(link)


def test_reads_greenhouse() -> None:
    job = {
        "title": "Backend Engineer ",
        "company_name": "Acme",
        "location": {"name": "Remote, Mexico"},
        "content": "&lt;h3&gt;About&lt;/h3&gt;&lt;p&gt;R&amp;amp;D team&lt;/p&gt;",
    }
    posting = fetch_posting("https://job-boards.greenhouse.io/acme/jobs/1", answers(job))
    assert posting == Posting(
        "Greenhouse", "Acme", "Backend Engineer", "Remote, Mexico", True, "About\n\nR&D team"
    )


def test_keeps_the_bullets_of_a_list() -> None:
    items = "<ul>\n<li><p>Python</p></li>\n<li class='x'>SQL</li>\n</ul>"
    job = {"title": "Dev", "content": f"<p>You have:</p>\n{items}<p>Bye</p>"}
    posting = fetch_posting("https://job-boards.greenhouse.io/acme/jobs/1", answers(job))
    assert posting.text == "You have:\n\n- Python\n- SQL\n\nBye"


def test_reads_lever_when_only_the_formatted_text_is_there() -> None:
    job = {"text": "AI Engineer", "categories": {}, "descriptionPlain": "", "lists": []}
    job |= {"description": "<p>Build things</p>", "additional": "<p>Benefits</p>"}
    posting = fetch_posting(f"https://jobs.lever.co/acme-labs/{JOB}", answers(job))
    assert posting.text == "Build things\n\nBenefits"


def test_reads_lever_with_its_requirements() -> None:
    job = {
        "text": "Backend Engineer",
        "categories": {"location": "Zurich"},
        "workplaceType": "hybrid",
        "descriptionPlain": "The role",
        "lists": [{"text": "You have", "content": "<li>Python</li><li>SQL</li>"}],
        "additionalPlain": "Benefits",
    }
    posting = fetch_posting(f"https://jobs.lever.co/acme-labs/{JOB}", answers(job))
    assert (posting.company, posting.location, posting.remote) == ("Acme Labs", "Zurich", False)
    assert posting.text == "The role\n\nYou have\n- Python\n- SQL\n\nBenefits"


def test_reads_the_right_job_from_an_ashby_board() -> None:
    other = {"id": "x", "title": "Designer"}
    job = {"id": JOB, "title": "Dev", "location": "Berlin", "isRemote": True}
    link = f"https://jobs.ashbyhq.com/acme/{JOB}"
    posting = fetch_posting(link, answers({"jobs": [other, job]}))
    assert (posting.position, posting.remote, posting.text) == ("Dev", True, "")
    with pytest.raises(PostingNotFoundError):
        fetch_posting(link, answers({"jobs": [other]}))


@pytest.mark.parametrize(
    ("client", "error"),
    [
        (answers({}, 404), PostingNotFoundError),
        (answers({}, 500), PostingUnavailableError),
        (answers({}, 302), PostingUnavailableError),
        (answers({"unexpected": 1}), PostingUnavailableError),
        (answers([1]), PostingUnavailableError),
    ],
)
def test_bad_answers_become_clear_errors(client: httpx.Client, error: type[Exception]) -> None:
    with pytest.raises(error):
        fetch_posting("https://job-boards.greenhouse.io/acme/jobs/1", client)


def test_an_answer_that_is_too_large_is_dropped(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(job_postings, "MAX_BYTES", 10)
    with pytest.raises(PostingUnavailableError):
        fetch_posting("https://job-boards.greenhouse.io/a/jobs/1", answers({"title": "x" * 50}))


# --- The endpoint and the email sync ---

FOUND = Posting("Lever", "Nimbus Labs", "Backend Engineer", "Zurich", True, "x" * 30_100)


def finds(result: Posting | Exception) -> Callable[[str], Posting]:
    def fetch(_url: str) -> Posting:
        if isinstance(result, Exception):
            raise result
        return result

    return fetch


def test_lookup_reuses_the_users_company(
    client: TestClient, company: Company, monkeypatch: pytest.MonkeyPatch
) -> None:
    named = Posting("Lever", f"{company.name} Inc.", "Dev", None, False, "")
    monkeypatch.setattr(service, "fetch_posting", finds(named))
    body = client.post("/postings/lookup", json={"url": "https://x"}).json()
    assert (body["company_id"], body["company"]) == (company.id, company.name)
    assert body["posting_text"] is None

    monkeypatch.setattr(service, "fetch_posting", finds(FOUND))
    body = client.post("/postings/lookup", json={"url": "https://x"}).json()
    assert (body["company_id"], body["company"]) == (None, "Nimbus Labs")
    assert len(body["posting_text"]) == 30_000


@pytest.mark.parametrize(
    ("error", "status"),
    [
        (UnsupportedLinkError(), 422),
        (PostingNotFoundError("Lever"), 404),
        (PostingUnavailableError("Lever"), 502),
    ],
)
def test_lookup_errors_say_what_to_do(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, error: Exception, status: int
) -> None:
    monkeypatch.setattr(service, "fetch_posting", finds(error))
    response = client.post("/postings/lookup", json={"url": "https://x"})
    assert response.status_code == status
    assert "aste the description" in response.json()["detail"]


def test_lookups_are_limited(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(api, "LOOKUPS_PER_HOUR", 0)
    assert client.post("/postings/lookup", json={"url": "https://x"}).status_code == 429


def test_an_application_added_from_email_gets_its_posting(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(service, "fetch_posting", finds(FOUND))
    store(db_session, links=["https://job-boards.greenhouse.io/nimbus/jobs/4412"])
    run(db_session, says(location=None))

    (application,) = applications(db_session)
    assert application.posting_text == "x" * 30_000
    assert application.posting_saved_at is not None
    assert (application.location, application.remote) == ("Zurich", True)


def test_a_site_that_is_down_never_blocks_the_email(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(service, "fetch_posting", finds(PostingUnavailableError("Lever")))
    store(db_session, links=["https://job-boards.greenhouse.io/nimbus/jobs/4412"])
    assert run(db_session, says()).created == 1
    assert applications(db_session)[0].posting_text is None
