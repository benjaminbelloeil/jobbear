"""The nightly backup (services/backup.py).

pg_dump and age are small shell scripts here, so the piping, the environment and the exit
codes are real without needing either program. A real dump and restore is in docs/deploying.md.
"""

import os
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from app.config import Settings, settings
from app.integrations.mailer import EmailNotSentError
from app.jobs import scheduler
from app.services.backup import BackupError, backup_key, postgres_env, take_backup

NOW = datetime(2026, 12, 22, 0, 17, tzinfo=UTC)
KEY = "jobbear-2026-12-22.dump.age"
CONFIG: dict[str, Any] = {
    "backup_s3_endpoint": "https://account.r2.example",
    "backup_s3_bucket": "backups",
    "backup_s3_access_key_id": "id",
    "backup_s3_secret_access_key": "secret",
    "backup_age_recipient": "age1public",
    "database_url": "postgresql://bear:p%40ss@db.example:6543/jobbear?sslmode=require",
}


def cfg() -> Settings:
    return Settings(_env_file=None, **CONFIG)


class FakeStore:
    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}

    def exists(self, key: str) -> bool:
        return key in self.objects

    def upload(self, path: Path, key: str) -> None:
        self.objects[key] = path.read_bytes()


def program(folder: Path, name: str, script: str) -> None:
    path = folder / name
    path.write_text(f"#!/bin/sh\n{script}\n")
    path.chmod(0o755)


@pytest.fixture
def programs(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    # `age -r KEY --output FILE`: the output path is the 4th argument.
    program(tmp_path, "pg_dump", 'echo "dump of $PGDATABASE by $PGUSER with $PGPASSWORD: $*"')
    program(tmp_path, "age", '{ echo "for $2"; cat; } > "$4"')
    monkeypatch.setenv("PATH", f"{tmp_path}:{os.environ['PATH']}")
    return tmp_path


def test_todays_dump_is_encrypted_and_stored(programs: Path) -> None:
    store = FakeStore()
    assert take_backup(cfg(), store, NOW) == KEY
    content = store.objects[KEY].decode()
    assert content.startswith("for age1public\ndump of jobbear by bear with p@ss:")
    # The password travels in the environment, never as an argument anyone can list.
    assert "p@ss" not in content.split("with p@ss:")[1]


def test_a_second_run_the_same_day_does_nothing(programs: Path) -> None:
    store = FakeStore()
    take_backup(cfg(), store, NOW)
    program(programs, "pg_dump", "exit 1")  # would fail if it ran
    assert take_backup(cfg(), store, NOW.replace(hour=23)) is None


@pytest.mark.parametrize("broken", ["pg_dump", "age"])
def test_a_dump_that_fails_halfway_is_never_stored(programs: Path, broken: str) -> None:
    script = {
        "pg_dump": "echo half; echo 'connection lost' >&2; exit 1",
        "age": "cat > /dev/null; echo 'connection lost' >&2; exit 1",
    }
    program(programs, broken, script[broken])
    store = FakeStore()
    with pytest.raises(BackupError, match="connection lost"):
        take_backup(cfg(), store, NOW)
    assert store.objects == {}


def test_a_missing_program_is_named(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PATH", str(tmp_path))
    with pytest.raises(BackupError, match="pg_dump is not installed"):
        take_backup(cfg(), FakeStore(), NOW)


def test_the_key_is_the_utc_day() -> None:
    assert backup_key(datetime.fromisoformat("2026-12-21T20:00:00-06:00")) == KEY


def test_the_connection_keeps_its_ssl_mode() -> None:
    env = postgres_env(CONFIG["database_url"])
    assert (env["PGHOST"], env["PGPORT"], env["PGSSLMODE"]) == ("db.example", "6543", "require")


def test_the_job_runs_only_when_backups_are_set_up(monkeypatch: pytest.MonkeyPatch) -> None:
    assert scheduler.create_scheduler().get_job("backup") is None
    for name, value in CONFIG.items():
        monkeypatch.setattr(settings, name, value)
    assert scheduler.create_scheduler().get_job("backup") is not None


@pytest.mark.parametrize("mail_works", [True, False])
def test_a_failed_backup_emails_the_owner(
    monkeypatch: pytest.MonkeyPatch, mail_works: bool
) -> None:
    alerts: list[tuple[str, str]] = []

    def fail(*_args: object) -> None:
        raise BackupError("no space left")

    def alert(_settings: Settings, to: str, *, key: str) -> None:
        alerts.append((to, key))
        if not mail_works:
            raise EmailNotSentError("down")

    monkeypatch.setattr(settings, "admin_email", "owner@example.org")
    monkeypatch.setattr(scheduler, "S3BackupStore", lambda _settings: FakeStore())
    monkeypatch.setattr(scheduler, "take_backup", fail)
    monkeypatch.setattr(scheduler, "send_backup_alert", alert)

    scheduler.scheduled_backup()  # must not raise: it would only get a generic log line

    assert len(alerts) == 1
    assert alerts[0][0] == "owner@example.org"
