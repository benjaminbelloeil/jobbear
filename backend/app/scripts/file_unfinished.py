"""File the "your application is incomplete" emails that wait in the Inbox by their job number.

Usage:
    cd backend && uv run python -m app.scripts.file_unfinished [--dry-run] [--user-id ID]

The rules are in services.unfinished_emails. Prints one line per email, with ids only. Safe to
run twice; no AI calls.
"""

import argparse
import sys

from app.services.unfinished_emails import file_unfinished


def main(argv: list[str] | None = None) -> int:
    from app.db import SessionLocal

    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("--dry-run", action="store_true", help="Report only; change nothing.")
    parser.add_argument("--user-id", type=int, help="Only this account. Default: all of them.")
    args = parser.parse_args(argv)
    with SessionLocal() as db:
        filed = file_unfinished(db, dry_run=args.dry_run, user_id=args.user_id)
    print(*filed.lines, sep="\n")
    would = "Would have: " if args.dry_run else ""
    print(
        f"{would}{filed.linked} linked by number, {filed.added} given their own application, "
        f"{filed.unlinked} taken off another job."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
