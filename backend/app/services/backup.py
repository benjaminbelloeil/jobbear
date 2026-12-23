"""A nightly encrypted copy of the database, stored away from its host.

    pg_dump (compressed) -> age (encrypts to a public key) -> temp file -> S3 bucket

Encryption: age with a public key (settings.backup_age_recipient). The server can write
backups but can't read them: the private key stays with the owner, off the server. So neither
a leaked storage token nor a break-in on the server opens the older copies. The price is that
losing the private key makes every backup useless.

One per UTC day, named after the day. The job runs every hour and does nothing when today's
copy is already there. That makes retries free: a failure, or a restart in the middle, is
made up an hour later instead of a day later.

A dump that fails halfway is never uploaded: both programs must succeed first. An S3 upload
is all or nothing, so a key that exists is a complete file. That still doesn't prove it
restores; only a restore proves that (scripts/restore_backup.py).
"""

import logging
import os
import subprocess
import tempfile
from datetime import UTC, datetime
from pathlib import Path
from typing import Protocol

from sqlalchemy.engine import make_url

from app.config import Settings

logger = logging.getLogger(__name__)

KEY_PREFIX = "jobbear-"
DUMP_TIMEOUT_SECONDS = 30 * 60


class BackupError(Exception):
    """The backup didn't happen. The message is safe to log: no data and no secrets."""


class BackupStore(Protocol):
    def exists(self, key: str) -> bool: ...
    def upload(self, path: Path, key: str) -> None: ...


def backup_settings(settings: Settings) -> dict[str, str]:
    """The five settings backups need, by the name of their environment variable."""
    return {
        "BACKUP_S3_ENDPOINT": settings.backup_s3_endpoint,
        "BACKUP_S3_BUCKET": settings.backup_s3_bucket,
        "BACKUP_S3_ACCESS_KEY_ID": settings.backup_s3_access_key_id,
        "BACKUP_S3_SECRET_ACCESS_KEY": settings.backup_s3_secret_access_key,
        "BACKUP_AGE_RECIPIENT": settings.backup_age_recipient,
    }


def backups_enabled(settings: Settings) -> bool:
    return all(backup_settings(settings).values())


def backup_key(now: datetime) -> str:
    return f"{KEY_PREFIX}{now.astimezone(UTC):%Y-%m-%d}.dump.age"


def postgres_env(database_url: str) -> dict[str, str]:
    """The connection as PG* variables. As an argument, the password would show in `ps`."""
    url = make_url(database_url)
    values = {
        "PGHOST": url.host,
        "PGPORT": str(url.port) if url.port else None,
        "PGUSER": url.username,
        "PGPASSWORD": url.password,
        "PGDATABASE": url.database,
        "PGSSLMODE": url.query.get("sslmode"),
    }
    env = {name: str(value) for name, value in values.items() if value}
    return {"PATH": os.environ.get("PATH", ""), **env}


def pipe(first: list[str], second: list[str], env: dict[str, str]) -> None:
    """Run `first | second`, raising BackupError unless both succeed.

    A shell pipeline reports only the last program's result, so a pg_dump that died halfway
    would look like a good, short backup. Here both exit codes are checked.
    """
    with tempfile.TemporaryFile() as errors:
        try:
            source = subprocess.Popen(first, stdout=subprocess.PIPE, stderr=errors, env=env)
        except FileNotFoundError as e:
            raise BackupError(f"{first[0]} is not installed") from e
        assert source.stdout is not None
        try:
            sink = subprocess.run(
                second,
                stdin=source.stdout,
                stdout=subprocess.DEVNULL,
                stderr=errors,
                env=env,
                timeout=DUMP_TIMEOUT_SECONDS,
            )
            source.stdout.close()
            source_code = source.wait(timeout=60)
        except FileNotFoundError as e:
            raise BackupError(f"{second[0]} is not installed") from e
        except subprocess.TimeoutExpired as e:
            raise BackupError(f"{first[0]} | {second[0]} took too long") from e
        finally:
            if source.poll() is None:
                source.kill()
                source.wait()
        if source_code or sink.returncode:
            errors.seek(0)
            detail = errors.read().decode(errors="replace").strip()[-500:]
            raise BackupError(
                f"{first[0]} exited {source_code}, {second[0]} exited {sink.returncode}: {detail}"
            )


def take_backup(settings: Settings, store: BackupStore, now: datetime) -> str | None:
    """Make today's backup. Returns its key, or None if today's is already stored."""
    key = backup_key(now)
    if store.exists(key):
        return None
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / key
        pipe(
            ["pg_dump", "--format=custom", "--no-owner", "--no-privileges"],
            ["age", "--recipient", settings.backup_age_recipient, "--output", str(path)],
            postgres_env(settings.database_url),
        )
        size = path.stat().st_size
        store.upload(path, key)
    logger.info("Backup %s stored (%d bytes)", key, size)
    return key
