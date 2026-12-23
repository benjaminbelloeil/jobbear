"""Restore a backup into an EMPTY database, to test it or to recover.

    python -m app.scripts.restore_backup --identity backup-key.txt --into postgresql://...

Takes the newest backup from the bucket (BACKUP_S3_* settings), or --key NAME for another
day's. --identity is the file with the private key that `age-keygen` made. It refuses a
database that already has tables, so it can never overwrite one in use.

See docs/deploying.md, "Backups".
"""

import argparse
import sys
import tempfile
from pathlib import Path

import psycopg
from psycopg import sql

from app.config import settings
from app.integrations.backup_store import S3BackupStore
from app.services.backup import KEY_PREFIX, BackupError, pipe, postgres_env


def table_counts(url: str) -> dict[str, int]:
    """Rows per table in the public schema."""
    with psycopg.connect(url) as connection:
        names = connection.execute(
            "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
        ).fetchall()
        counts: dict[str, int] = {}
        for (name,) in names:
            query = sql.SQL("SELECT count(*) FROM {}").format(sql.Identifier(name))
            row = connection.execute(query).fetchone()
            counts[name] = row[0] if row else 0
        return counts


def restore(store: S3BackupStore, key: str, identity: Path, url: str) -> dict[str, int]:
    """Restore `key` into the empty database at `url`; returns the rows per table."""
    if table_counts(url):
        raise BackupError("That database already has tables. Restore into an empty one.")
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "backup.age"
        store.download(key, path)
        env = postgres_env(url)
        pipe(
            ["age", "--decrypt", "--identity", str(identity), str(path)],
            # One transaction: a restore that fails leaves the database empty, not half full.
            ["pg_restore", "--no-owner", "--no-privileges", "--single-transaction"]
            + ["--exit-on-error", "--dbname", env["PGDATABASE"]],
            env,
        )
    return table_counts(url)


def main() -> int:
    parser = argparse.ArgumentParser(description="Restore a backup into an empty database.")
    parser.add_argument("--identity", type=Path, required=True, help="age private key file")
    parser.add_argument("--into", required=True, help="URL of an empty database")
    parser.add_argument("--key", help="which backup (default: the newest)")
    args = parser.parse_args()

    store = S3BackupStore(settings)
    key = args.key or store.latest(KEY_PREFIX)
    if key is None:
        print("There are no backups in the bucket.", file=sys.stderr)
        return 1
    try:
        counts = restore(store, key, args.identity, args.into)
    except BackupError as e:
        print(f"Not restored: {e}", file=sys.stderr)
        return 1
    print(f"Restored {key}:")
    for name, count in counts.items():
        print(f"  {name}: {count}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
