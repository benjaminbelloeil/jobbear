"""Import every model here so `Base.metadata` sees all tables (Alembic relies on this)."""

from app.models.ai_usage import AiUsage
from app.models.application import Application
from app.models.application_link import ApplicationLink
from app.models.calendar_event import CalendarEvent
from app.models.company import Company
from app.models.email import Email
from app.models.enums import (
    ApplicationSource,
    ApplicationStatus,
    CalendarEventKind,
    CalendarEventState,
    DateDoubt,
    EmailClassification,
    EventSource,
    NextAction,
)
from app.models.extension_connection import ExtensionConnection
from app.models.mailbox import MailboxConnection, MailProvider, SendState, SentEmail
from app.models.pass_purchase import PassPurchase
from app.models.pass_renewal import PassRenewal
from app.models.preferences import Preferences
from app.models.resume import Resume
from app.models.status_event import StatusEvent
from app.models.sync_checkpoint import SyncCheckpoint
from app.models.sync_run import SyncRun
from app.models.user import LoginToken, NoAccountNotice, User

__all__ = [
    "AiUsage",
    "Application",
    "ApplicationLink",
    "ApplicationSource",
    "ApplicationStatus",
    "CalendarEvent",
    "CalendarEventKind",
    "CalendarEventState",
    "Company",
    "DateDoubt",
    "Email",
    "EmailClassification",
    "EventSource",
    "ExtensionConnection",
    "MailProvider",
    "MailboxConnection",
    "NextAction",
    "PassPurchase",
    "PassRenewal",
    "Preferences",
    "Resume",
    "SendState",
    "SentEmail",
    "StatusEvent",
    "SyncCheckpoint",
    "SyncRun",
    "User",
    "LoginToken",
    "NoAccountNotice",
]
