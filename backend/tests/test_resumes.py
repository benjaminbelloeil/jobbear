"""Resume versions: upload, rename, replace, download, delete, and their numbers."""

from datetime import date

import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Application, ApplicationStatus, Company, EventSource, Resume, StatusEvent
from app.models import User as UserModel
from app.services import resumes as service

PDF = b"%PDF-1.7\n\xff\x00 resume"


def upload(
    client: TestClient, content: bytes = PDF, file_name: str = "backend-v3.pdf", **form: str
) -> httpx2.Response:
    return client.post(
        "/resumes", files={"file": (file_name, content, "application/pdf")}, data=form
    )


def test_upload_list_and_download(client: TestClient) -> None:
    created = upload(client)

    assert created.status_code == 201
    assert created.json()["name"] == "backend-v3"
    assert created.json()["size_bytes"] == len(PDF)
    (listed,) = client.get("/resumes").json()
    assert listed == created.json()
    assert "data" not in listed

    file = client.get(f"/resumes/{listed['id']}/file")
    assert file.content == PDF
    assert file.headers["content-type"] == "application/pdf"
    assert file.headers["content-disposition"].startswith("attachment;")


def test_same_file_name_twice_gets_a_number_but_a_typed_name_is_never_changed(
    client: TestClient,
) -> None:
    assert upload(client, file_name="resume.pdf").json()["name"] == "resume"
    assert upload(client, file_name="resume.pdf").json()["name"] == "resume 2"
    assert upload(client, name="  Data   roles ").json()["name"] == "Data roles"
    assert upload(client, name="Data roles").status_code == 409


@pytest.mark.parametrize(
    ("raw", "stored"),
    [
        ("C:\\Users\\me\\Currículum.PDF", "Currículum.pdf"),
        ("../../etc/passwd", "passwd.pdf"),
        ('a"\r\nSet-Cookie: x.pdf', 'a"Set-Cookie: x.pdf'),
        ("", "resume.pdf"),
    ],
)
def test_file_names_are_made_safe(raw: str, stored: str) -> None:
    assert service._clean_file_name(raw) == stored


def test_a_name_with_accents_downloads(client: TestClient) -> None:
    resume_id = upload(client, file_name="Currículum.pdf").json()["id"]
    header = client.get(f"/resumes/{resume_id}/file").headers["content-disposition"]
    assert "Curr%C3%ADculum.pdf" in header


def test_only_pdfs_up_to_the_limit(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    assert upload(client, b"PK\x03\x04 a word file").status_code == 422
    assert upload(client, b"").status_code == 422
    monkeypatch.setattr(service, "MAX_RESUME_BYTES", len(PDF) - 1)
    assert upload(client).status_code == 413
    assert client.get("/resumes").json() == []


def test_a_user_can_keep_a_limited_number(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(service, "MAX_PER_USER", 1)
    assert upload(client).status_code == 201
    response = upload(client)
    assert response.status_code == 422
    assert "Delete one" in response.json()["detail"]


def test_rename_and_replace(client: TestClient) -> None:
    resume_id = upload(client).json()["id"]
    url = f"/resumes/{resume_id}"

    renamed = client.patch(url, data={"name": "Backend"}).json()
    assert (renamed["name"], renamed["file_name"]) == ("Backend", "backend-v3.pdf")

    files = {"file": ("v4.pdf", PDF + b"!", "application/pdf")}
    replaced = client.patch(url, files=files).json()
    assert (replaced["name"], replaced["file_name"]) == ("Backend", "v4.pdf")
    assert client.get(f"{url}/file").content == PDF + b"!"


def test_a_bad_file_changes_nothing(client: TestClient) -> None:
    resume_id = upload(client).json()["id"]
    files = {"file": ("v4.pdf", b"nope", "application/pdf")}
    response = client.patch(f"/resumes/{resume_id}", data={"name": "New"}, files=files)

    assert response.status_code == 422
    assert client.get("/resumes").json()[0]["name"] == "backend-v3"


def test_rename_to_a_taken_or_blank_name(client: TestClient) -> None:
    upload(client, name="A")
    second = upload(client, name="B").json()["id"]
    assert client.patch(f"/resumes/{second}", data={"name": "A"}).status_code == 409
    assert client.patch(f"/resumes/{second}", data={"name": "   "}).status_code == 422


def test_record_change_and_clear_the_resume_of_an_application(
    client: TestClient, company: Company
) -> None:
    resume_id = upload(client).json()["id"]
    body = {
        "company_id": company.id,
        "position": "Engineer",
        "applied_at": "2026-12-01",
        "resume_id": resume_id,
    }
    created = client.post("/applications", json=body).json()
    assert created["resume_id"] == resume_id
    assert client.get("/applications", params={"resume_id": resume_id}).json()["total"] == 1

    url = f"/applications/{created['id']}"
    assert client.patch(url, json={"position": "Dev"}).json()["resume_id"] == resume_id
    assert client.patch(url, json={"resume_id": None}).json()["resume_id"] is None
    assert client.get("/applications", params={"resume_id": resume_id}).json()["total"] == 0


def test_someone_elses_resume_cannot_be_recorded(
    client: TestClient, db_session: Session, application: Application, other_user: UserModel
) -> None:
    theirs = Resume(user_id=other_user.id, name="X", file_name="x.pdf", size_bytes=5, data=PDF)
    db_session.add(theirs)
    db_session.flush()

    url = f"/applications/{application.id}"
    assert client.patch(url, json={"resume_id": theirs.id}).status_code == 404
    body = {
        "company_id": application.company_id,
        "position": "Engineer",
        "applied_at": "2026-12-01",
        "resume_id": theirs.id,
    }
    assert client.post("/applications", json=body).status_code == 404
    assert client.get("/resumes").json() == []


def test_deleting_a_version_keeps_its_applications(
    client: TestClient, db_session: Session, application: Application
) -> None:
    resume_id = upload(client).json()["id"]
    client.patch(f"/applications/{application.id}", json={"resume_id": resume_id})

    assert client.delete(f"/resumes/{resume_id}").status_code == 204
    db_session.expire_all()
    assert client.get(f"/applications/{application.id}").json()["resume_id"] is None


def test_rates_count_each_application_once(
    client: TestClient, db_session: Session, company: Company
) -> None:
    resume_id = upload(client).json()["id"]
    paths: list[list[ApplicationStatus]] = [
        [ApplicationStatus.OA, ApplicationStatus.INTERVIEWING, ApplicationStatus.REJECTED],
        [ApplicationStatus.REJECTED],
        [ApplicationStatus.GHOSTED],
        [],
    ]
    for path in paths:
        row = Application(
            user_id=company.user_id,
            company=company,
            position="Engineer",
            applied_at=date(2026, 12, 1),
            resume_id=resume_id,
        )
        row.status_events = [StatusEvent(to_status=s, source=EventSource.MANUAL) for s in path]
        db_session.add(row)
    db_session.flush()

    (resume,) = client.get("/resumes").json()
    assert (resume["applications"], resume["replies"], resume["interviews"]) == (4, 2, 1)
    assert (resume["response_rate"], resume["interview_rate"]) == (0.5, 0.25)


# --- The default version ---


def test_the_first_version_is_the_default_and_only_one_can_be(client: TestClient) -> None:
    first, second = upload(client).json(), upload(client).json()
    assert (first["is_default"], second["is_default"]) == (True, False)

    url = f"/resumes/{second['id']}"
    assert client.patch(url, data={"is_default": "true"}).json()["is_default"] is True
    defaults = {r["id"]: r["is_default"] for r in client.get("/resumes").json()}
    assert defaults == {first["id"]: False, second["id"]: True}

    # It isn't a change to the resume, so its date stays.
    assert client.get("/resumes").json()[0]["updated_at"] == second["updated_at"]

    # Renaming keeps it; turning it off leaves none.
    assert client.patch(url, data={"name": "Main"}).json()["is_default"] is True
    assert client.patch(url, data={"is_default": "false"}).json()["is_default"] is False


def test_a_new_application_gets_the_default_unless_told_otherwise(
    client: TestClient, company: Company
) -> None:
    resume_id = upload(client).json()["id"]
    body = {"company_id": company.id, "position": "Dev", "applied_at": "2026-12-01"}

    assert client.post("/applications", json=body).json()["resume_id"] == resume_id
    unrecorded = client.post("/applications", json={**body, "resume_id": None})
    assert unrecorded.json()["resume_id"] is None
