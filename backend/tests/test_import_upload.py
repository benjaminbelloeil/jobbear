"""Tests for POST /import/notion (the upload version of the Notion import script)."""

from pathlib import Path

import httpx2
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Application
from app.services.notion_import import MAX_UPLOAD_BYTES

FIXTURE = Path(__file__).parent / "fixtures" / "notion_export.csv"
URL = "/import/notion"


def upload(
    client: TestClient, content: bytes, *, dry_run: bool, name: str = "export.csv"
) -> httpx2.Response:
    return client.post(
        URL,
        params={"dry_run": str(dry_run).lower()},
        files={"file": (name, content, "text/csv")},
    )


def count(db: Session) -> int:
    return db.scalar(select(func.count()).select_from(Application)) or 0


def test_preview_then_confirm(client: TestClient, db_session: Session) -> None:
    content = FIXTURE.read_bytes()

    preview = upload(client, content, dry_run=True)
    assert preview.status_code == 200
    assert preview.json()["dry_run"] is True
    assert preview.json()["created"] == 5
    assert count(db_session) == 0  # a preview changes nothing

    done = upload(client, content, dry_run=False)
    assert done.json()["created"] == 5
    assert count(db_session) == 5

    again = upload(client, content, dry_run=False)
    assert (again.json()["created"], again.json()["duplicates"]) == (0, 5)


def test_dry_run_is_the_default(client: TestClient, db_session: Session) -> None:
    response = client.post(URL, files={"file": ("e.csv", FIXTURE.read_bytes(), "text/csv")})
    assert response.json()["dry_run"] is True
    assert count(db_session) == 0


def test_byte_order_mark_and_multiline_cells(client: TestClient) -> None:
    content = (
        "﻿Company,Position,Status,Application Date,Salary\r\n"
        'Nimbus,"Backend\r\nEngineer",Applied,"September 3, 2026","€90,000"\r\n'
    ).encode()
    body = upload(client, content, dry_run=True).json()
    assert (body["created"], body["skipped"]) == (1, 0)


def test_warnings_name_the_row(client: TestClient) -> None:
    content = b'Company,Position,Status,Application Date\nNimbus,Engineer,Maybe,"May 1, 2026"\n'
    body = upload(client, content, dry_run=True).json()
    assert body["skipped"] == 1
    assert body["warnings"] == [{"row": 2, "message": "unknown Status 'Maybe', row skipped"}]


def test_missing_columns_is_a_readable_422(client: TestClient) -> None:
    response = upload(client, b"Company,Status\nNimbus,Applied\n", dry_run=True)
    assert response.status_code == 422
    assert "missing column(s): Position, Application Date" in response.json()["detail"]


def test_not_a_csv_is_422(client: TestClient) -> None:
    response = upload(client, b"%PDF-1.7", dry_run=True, name="resume.pdf")
    assert response.status_code == 422
    assert ".csv" in response.json()["detail"]


def test_not_utf8_is_422(client: TestClient) -> None:
    response = upload(client, "Company,Société\n".encode("utf-16"), dry_run=True)
    assert response.status_code == 422
    assert "UTF-8" in response.json()["detail"]


def test_too_big_is_413(client: TestClient) -> None:
    response = upload(client, b"x" * (MAX_UPLOAD_BYTES + 1), dry_run=True)
    assert response.status_code == 413


def test_upload_needs_login(anon_client: TestClient) -> None:
    response = anon_client.post(URL, files={"file": ("e.csv", b"a", "text/csv")})
    assert response.status_code == 401
