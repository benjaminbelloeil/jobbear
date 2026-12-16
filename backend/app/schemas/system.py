from datetime import datetime
from typing import Literal

from pydantic import BaseModel

# ok: working. warning: works, but needs a look. error: broken, the fix says how.
# off: switched off on purpose (not a problem).
CheckState = Literal["ok", "warning", "error", "off"]


class StatusCheck(BaseModel):
    id: str
    label: str
    state: CheckState
    message: str
    # What to do about it, in plain words. None when there is nothing to do.
    fix: str | None = None


class SystemStatus(BaseModel):
    checked_at: datetime
    checks: list[StatusCheck]
