"""Finding a LinkedIn job on the company's own job board (integrations.company_boards)."""

from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.integrations.company_boards import board_names, find_posting
from app.integrations.job_postings import Posting, fetch_posting
from app.integrations.posting_clues import NO_CLUES, Clues
from app.models import Application
from app.services import postings as service
from tests.test_email_applications import applications, run, says, store

WORKABLE = "https://apply.workable.com/api/v1/widget/accounts/surlabs"
GREENHOUSE = "https://boards-api.greenhouse.io/v1/boards/surlabs/jobs"
LEVER = "https://api.lever.co/v0/postings/surlabs"
LINK = "https://apply.workable.com/surlabs/j/A3745A7D9F/"
LINKEDIN = "https://www.linkedin.com/jobs/view/4504339670/"


def row(title: str = "Product Engineer", country: str = "Mexico", **more: Any) -> dict[str, Any]:
    job = {"title": title, "country": country, "city": "", "shortcode": "A3745A7D9F"}
    return job | {"telecommuting": True, "description": "<p>Build things</p>"} | more


def sites(boards: dict[str, Any]) -> httpx.Client:
    def answer(request: httpx.Request) -> httpx.Response:
        body = boards.get(str(request.url).partition("?")[0])
        return httpx.Response(404) if body is None else httpx.Response(200, json=body)

    return httpx.Client(transport=httpx.MockTransport(answer))


def find(
    *rows: dict[str, Any], place: str | None = "Mexico (Remote)", title: str = "Product Engineer"
) -> str | None:
    found = find_posting("Sur Labs", title, place, sites({WORKABLE: {"jobs": list(rows)}}))
    return found[1] if found else None


@pytest.mark.parametrize(
    ("company", "names"),
    [
        ("Sur Labs", ["surlabs", "sur-labs"]),
        ("Aircall", ["aircall"]),
        ("Nimbus, Inc.", ["nimbus"]),
        ("Selección Ágil S.A. de C.V.", ["seleccionagil", "seleccion-agil"]),
        ("../admin?x=1", ["adminx1", "admin-x-1"]),  # nothing but letters, digits and dashes
        ("Stealth Startup", []),
        ("X", []),
        ("株式会社", []),
    ],
)
def test_names_a_board_may_have(company: str, names: list[str]) -> None:
    assert board_names(company) == names


def test_finds_the_job_and_its_text() -> None:
    # One job open in two countries: two rows, one link.
    client = sites({WORKABLE: {"name": "Sur", "jobs": [row(), row(country="Peru")]}})
    found = find_posting("Sur Labs", "Product Engineer", "Mexico (Remote)", client)
    assert found == (
        Posting("Workable", "Sur", "Product Engineer", None, True, "Build things"),
        LINK,
    )


def test_reads_a_workable_link() -> None:
    client = sites({WORKABLE: {"name": "Sur", "jobs": [row(city="Monterrey")]}})
    assert fetch_posting(LINK, client).location == "Monterrey, Mexico"


@pytest.mark.parametrize("title", ["product engineer", "Product Engineer (Remote)"])
def test_the_same_title_written_differently(title: str) -> None:
    assert find(row(title)) == LINK


@pytest.mark.parametrize(
    ("title", "same"),
    [
        ("Product Engineer - México Only", True),
        ("Product Engineer (Mexico, Remote)", True),
        ("Product Engineer - Spain Only", False),  # not where this job is
        ("Product Engineer, Payments", False),
        ("Product Engineer II - México Only", False),
    ],
)
def test_the_title_may_add_the_place(title: str, same: bool) -> None:
    assert (find(row(title)) is not None) is same


def test_the_title_as_written_wins_over_one_with_the_place() -> None:
    assert find(row(), row("Product Engineer - México Only", shortcode="B111111111")) == LINK


def test_a_city_after_the_title_is_the_jobs_own_place() -> None:
    """Metaview lists one job twice: "... (San Francisco)" and "... (London)"."""
    here = row("Product Engineer (San Francisco)", "United States", city="San Francisco")
    there = row("Product Engineer (London)", "UK", city="London", shortcode="B111111111")
    assert find(here, there, place="San Francisco, CA") == LINK
    # "San" alone is no place: this title is for another city.
    assert find(here | {"title": "Product Engineer (San Diego)"}, place="San Francisco") is None


def test_the_city_decides_between_two_places_in_one_state() -> None:
    """Twitch had one title open in San Francisco, CA and in Irvine, CA."""
    here = row(country="CA", city="Irvine")
    there = row(country="CA", city="San Francisco", shortcode="B111111111")
    assert find(here, there, place="Irvine, CA") == LINK
    assert find(here, there, place="CA") is None


@pytest.mark.parametrize(
    "rows",
    [
        [row("Senior Product Engineer")],
        [row("Product Engineer II")],
        [row(country="Spain")],
        [row(), row(shortcode="B111111111")],  # two jobs fit: which one?
        [row(description="")],
        [],
    ],
)
def test_any_doubt_finds_nothing(rows: list[dict[str, Any]]) -> None:
    assert find(*rows) is None


@pytest.mark.parametrize(
    ("wanted", "job", "same"),
    [
        ("Monterrey, NL", row(country="Mexico", city="Monterrey"), True),
        ("México (Remote)", row(), True),
        ("Mexico City (Hybrid)", row(country="United States", city="Kansas City"), False),
        ("New York, United States", row(country="United Kingdom", city="New Romney"), False),
        ("Mexico (Remote)", row(country=""), True),  # open anywhere
        ("Zurich (On-site)", row(country=""), False),
        (None, row(), False),
    ],
)
def test_the_place_must_agree(wanted: str | None, job: dict[str, Any], same: bool) -> None:
    assert (find(job, place=wanted) is not None) is same


def test_reads_the_other_sites() -> None:
    job = {"id": 7, "title": "Data Engineer", "location": {"name": "Zurich"}}
    client = sites({GREENHOUSE: {"jobs": [job]}, f"{GREENHOUSE}/7": job | {"content": "Hi"}})
    found = find_posting("Sur Labs", "Data Engineer", "Zurich", client)
    assert found and found[1] == "https://job-boards.greenhouse.io/surlabs/jobs/7"

    uuid = "6ed76ce8-4156-4b60-b120-403538bd66cd"
    lever = {"id": uuid, "text": "Data Engineer", "categories": {"location": "Zurich"}}
    client = sites({LEVER: [lever], f"{LEVER}/{uuid}": lever | {"descriptionPlain": "Hi"}})
    found = find_posting("Sur Labs", "Data Engineer", "Zurich", client)
    assert found and found[1] == f"https://jobs.lever.co/surlabs/{uuid}"

    ashby = {"id": uuid, "title": "Data Engineer", "location": "Bern", "descriptionPlain": "Hi"}
    ashby["secondaryLocations"] = [{"location": "Zurich"}]  # type: ignore[assignment]
    board = "https://api.ashbyhq.com/posting-api/job-board/surlabs"
    found = find_posting("Sur Labs", "Data Engineer", "Zurich", sites({board: {"jobs": [ashby]}}))
    assert found and found[1] == f"https://jobs.ashbyhq.com/surlabs/{uuid}"


def test_a_board_named_without_the_ai_needs_the_email_to_say_which_site() -> None:
    """OpenArt AI's board is "openart". Without a clue that could be another company."""
    client = sites({WORKABLE.replace("surlabs", "nimbus"): {"jobs": [row()]}})

    def look(clues: Clues) -> bool:
        return (
            find_posting("Nimbus AI", "Product Engineer", "Mexico", client, clues=clues) is not None
        )

    assert look(Clues(sites=frozenset({"Workable"})))
    assert not look(Clues(sites=frozenset({"Ashby"})))
    assert not look(NO_CLUES)


def test_a_broken_site_does_not_hide_the_others() -> None:
    client = sites({GREENHOUSE: ["?"], LEVER: {"ok": False}, WORKABLE: {"jobs": [row()]}})
    assert find_posting("Sur Labs", "Product Engineer", "Mexico", client) is not None


# --- In the app --------------------------------------------------------------------------------

FOUND = (Posting("Workable", "Sur", "Backend Engineer", None, True, "Build things"), LINK)


def add(db: Session) -> Application:
    store(db, sender="LinkedIn <jobs-noreply@linkedin.com>", links=[LINKEDIN])
    run(db, says())
    return applications(db)[0]


def test_an_easy_apply_gets_its_description(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    asked: list[tuple[str | None, ...]] = []

    def look(*args: str | None, **_how: Any) -> tuple[Posting, str]:
        asked.append(args)
        return FOUND

    monkeypatch.setattr(service, "find_posting", look)
    application = add(db_session)
    assert asked == [("Nimbus Labs", "Backend Engineer", "Zurich")]
    assert (application.posting_text, application.posting_source_url) == ("Build things", LINK)
    assert application.posting_saved_at is not None
    assert application.job_url == LINKEDIN  # where they applied stays
    assert application.location == "Zurich"


def test_the_button_finds_it_later(
    client: TestClient, db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    application = add(db_session)
    url = f"/applications/{application.id}"
    missing = client.post(f"{url}/posting/find")
    assert (missing.status_code, "paste" in missing.json()["detail"]) == (404, True)

    monkeypatch.setattr(service, "find_posting", lambda *_args, **_how: FOUND)
    body = client.post(f"{url}/posting/find").json()
    assert (body["posting_text"], body["posting_source_url"]) == ("Build things", LINK)

    # The user's own text is theirs: no source, and never replaced.
    mine = client.patch(url, json={"posting_text": "Mine"}).json()
    assert mine["posting_source_url"] is None
    assert client.post(f"{url}/posting/find").json()["posting_text"] == "Mine"


def test_the_button_works_without_a_place_and_only_for_the_owner(
    client: TestClient, db_session: Session
) -> None:
    application = add(db_session)
    client.patch(f"/applications/{application.id}", json={"location": None})
    missing = client.post(f"/applications/{application.id}/posting/find")
    assert (missing.status_code, "location" in missing.json()["detail"]) == (404, True)
    assert client.post("/applications/999999/posting/find").status_code == 404


def test_any_place_still_needs_a_single_job() -> None:
    """For the extension's panel, where the user sees the result before saving it."""

    def link(*rows: dict[str, Any]) -> str | None:
        client = sites({WORKABLE: {"jobs": list(rows)}})
        found = find_posting("Sur Labs", "Product Engineer", None, client, any_place=True)
        return found[1] if found else None

    assert link(row()) == LINK
    assert link(row("Designer")) is None
    assert link(row(), row(shortcode="B111111111")) is None
