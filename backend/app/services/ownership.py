"""Load a row by id only if it belongs to the signed-in user (6.8d).

Another user's row is reported exactly like a missing one (None, so the router answers
404). A 403 would confirm that the id exists, which tells an attacker something.
"""

from sqlalchemy.orm import Session

from app.models import Application, Company, Email, ExtensionConnection, Resume


def get_owned[Owned: (Application, Company, Email, ExtensionConnection, Resume)](
    db: Session, model: type[Owned], row_id: int, user_id: int
) -> Owned | None:
    row = db.get(model, row_id)
    if row is None or row.user_id != user_id:
        return None
    return row
