"""Application settings, loaded from environment variables and `.env`."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import EmailStr, Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# `.env` lives at the repo root; also accept one next to the backend for flexibility.
_BACKEND_DIR = Path(__file__).resolve().parent.parent
_ENV_FILES = (_BACKEND_DIR.parent / ".env", _BACKEND_DIR / ".env")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=_ENV_FILES, extra="ignore")

    # "production" on the hosted server: the API then refuses to start with unsafe settings
    # (services/production_checks.py). Development and self-hosting keep the default.
    environment: Literal["development", "production"] = "development"

    # Database
    database_url: str = "postgresql+psycopg://jobbear:jobbear@localhost:5432/jobbear"
    test_database_url: str = "postgresql+psycopg://jobbear:jobbear@localhost:5432/jobbear_test"

    # Auth
    jwt_secret: str = "change-me"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 60 * 24 * 7
    # The owner's account. The first migration to multi-user gives it every existing row,
    # and Gmail sync / forwarded email land in it (until per-user inboxes, 6.8e).
    admin_email: EmailStr = "you@example.com"

    # Magic-link sign-in (6.8d)
    # Where the emailed link points: the frontend's address.
    app_url: str = "http://localhost:5173"
    # False: only the owner and accounts that already exist can sign in. Set true to let
    # anyone create an account (hosted JobBear, once passes are on sale).
    signup_open: bool = False
    # Where someone without an account goes to get one: the button in the "no account for
    # this email" notice. Empty = the landing page's pricing section ({APP_URL}/#pricing).
    # The one place to change when sign-up moves (e.g. to an in-app trial).
    signup_url: str = ""
    # "log" prints the link in the server log (local use, self-hosting without email);
    # "resend" sends a real email through Resend (RESEND_API_KEY, EMAIL_FROM).
    email_provider: Literal["log", "resend"] = "log"
    resend_api_key: str = ""
    email_from: str = "JobBear <login@jobbear.org>"
    magic_link_minutes: int = Field(default=15, gt=0)
    # Links one address may request per hour, so the form can't be used to flood an inbox.
    magic_link_max_per_hour: int = Field(default=5, gt=0)
    # Links one visitor (IP address) may request per hour, for any addresses.
    magic_link_max_per_ip_per_hour: int = Field(default=30, gt=0)
    # Emails a day to addresses without an account. Resend's free plan sends 100 a day in
    # all, so this keeps the rest for people who already have one. 0 = no limit.
    new_address_emails_per_day: int = Field(default=60, ge=0)

    # Sign in with Google (services/google_signin.py). Both empty = no button. A "Web
    # application" client; not the Gmail one below, which can read a mailbox.
    google_signin_client_id: str = ""
    google_signin_client_secret: str = ""

    # Send email from the user's own mailbox (services/mailbox.py). Without them, the page opens a
    # draft in their mailbox instead. Each way also needs MAILBOX_ENCRYPTION_KEY.
    # Gmail: a "Web application" client whose consent screen has the gmail.send scope. It can
    # send, and can't read anything.
    gmail_send_client_id: str = ""
    gmail_send_client_secret: str = ""
    # The same from Outlook: a Microsoft Entra app with the delegated Mail.Send permission.
    outlook_send_client_id: str = ""
    outlook_send_client_secret: str = ""
    # The same from iCloud and Yahoo, with an app password. Only where the host lets SMTP out:
    # Railway needs its Pro plan for that.
    smtp_sending_enabled: bool = False
    # Encrypts the key to each mailbox in the database. Changing it disconnects everybody. Make
    # one: python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
    mailbox_encryption_key: str = ""

    # Crash reporting (integrations/error_tracking.py). Empty = off, so a self-hosted copy
    # sends nothing to Sentry unless its owner sets a DSN.
    sentry_dsn: str = ""
    sentry_environment: str = "production"

    # Integrations
    # Which AI the email classifier uses. Each provider needs only its own key.
    ai_provider: Literal["anthropic", "gemini"] = "anthropic"
    anthropic_api_key: str = ""
    anthropic_model: str = "claude-haiku-5-5"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.1-flash-lite"
    # Say true once billing is on for the key's Google project. On the free plan Google may use
    # the emails for its products and have people read them, so with ENVIRONMENT=production the
    # API won't open sign-up until this is true (services/production_checks.py).
    gemini_paid_plan: bool = False
    # Space classifier calls to stay under a free tier's per-minute cap (Gemini free: 15).
    # 0 = no pacing (paid tiers).
    ai_requests_per_minute: int = Field(default=0, ge=0)
    # Most emails the AI sorts for one account in 24 hours, so one flooded inbox can't spend
    # everyone's budget. The rest wait in the review queue and are sorted later. 0 = no limit.
    ai_daily_limit_per_user: int = Field(default=0, ge=0)
    # Give the AI the whole email instead of the first 500 characters. The privacy pages must
    # say so first (frontend/src/pages/legal/legal.ts), after notice to everyone with an account.
    ai_reads_full_email: bool = False
    classifier_confidence_threshold: float = Field(default=0.8, ge=0, le=1)
    google_client_secrets_path: Path = Path("./secrets/client_secret.json")
    google_token_path: Path = Path("./secrets/gmail_token.json")
    # Read-only Gmail fetch before each email sync. Off until you have logged in once.
    gmail_enabled: bool = False
    # Gmail search that picks job emails; empty = gmail_sync.default_gmail_query().
    gmail_query: str = ""
    # First run only: how far back to look. Later runs continue from the newest stored email.
    gmail_initial_lookback_days: int = Field(default=180, gt=0)
    # Most messages fetched (and later classified) in one run; the rest wait for the next.
    gmail_max_messages_per_sync: int = Field(default=200, gt=0)
    # Shared secret the email receiver sends in `X-Inbound-Secret`. Empty rejects every call.
    inbound_email_secret: str = ""
    # Domain of the per-user forwarding addresses, e.g. "in.jobbear.org" gives each user
    # u-<token>@in.jobbear.org (services/forwarding.py). Empty = no per-user addresses:
    # forwarded email goes to the owner, which is all a single-user self-host needs.
    inbound_email_domain: str = ""

    # Hosted passes (6.8f, services/billing.py). Off: every account has everything forever,
    # which is what a self-hosted copy wants. On: tracking by hand is free, and reading email
    # needs a pass, or the 7 free days each account can start once.
    billing_enabled: bool = False
    # Polar (polar.sh) sells the passes as merchant of record (integrations/polar.py).
    # "sandbox" talks to sandbox-api.polar.sh with test cards; its tokens, products and
    # webhook secret are separate from production's.
    polar_server: Literal["sandbox", "production"] = "sandbox"
    polar_access_token: str = ""
    # The endpoint's secret from Polar's webhook settings, `whsec_...`.
    polar_webhook_secret: str = ""
    # Product ids of the two one-time products in Polar's dashboard.
    polar_product_pass_30: str = ""
    polar_product_pass_90: str = ""
    # Product ids of the two recurring products (every 30 and every 90 days). Both empty =
    # passes still sell, but Settings doesn't offer automatic renewal. Needs SCHEDULER_ENABLED,
    # which sends the reminder before each charge.
    polar_product_renew_30: str = ""
    polar_product_renew_90: str = ""
    # Ids of the two founding-price discounts, one per pass (services.billing.FOUNDING_SPOTS).
    # Both empty = no founding price: every pass sells at its listed price.
    polar_discount_founding_30: str = ""
    polar_discount_founding_90: str = ""

    # Jobs
    scheduler_enabled: bool = False
    gmail_sync_interval_minutes: int = Field(default=60, gt=0)
    ghosted_after_days: int = Field(default=21, gt=0)
    weekly_goal: int = Field(default=35, gt=0)

    # Nightly encrypted backup (services/backup.py), to any S3-compatible bucket. Runs when all
    # five are set, with SCHEDULER_ENABLED. Keep the bucket away from the database's own host.
    backup_s3_endpoint: str = ""  # R2: https://<account id>.r2.cloudflarestorage.com
    backup_s3_bucket: str = ""
    backup_s3_access_key_id: str = ""
    backup_s3_secret_access_key: str = ""
    # The PUBLIC half of an `age-keygen` key ("age1..."). The private half never goes here.
    backup_age_recipient: str = ""

    # HTTP
    cors_origins: list[str] = ["http://localhost:5173"]

    @field_validator("cors_origins")
    @classmethod
    def _exact_origins(cls, origins: list[str]) -> list[str]:
        """Only exact origins, written the way the browser sends them.

        "*" would let any site call the API with the user's token, so it's refused at
        startup. A browser's Origin header never ends in "/", so "https://jobbear.org/"
        would never match: drop the slash instead of failing in a confusing way later.
        """
        if "*" in origins:
            raise ValueError('CORS_ORIGINS must list exact origins, never "*"')
        return [origin.rstrip("/") for origin in origins]

    @field_validator("google_client_secrets_path", "google_token_path")
    @classmethod
    def _resolve_secret_path(cls, path: Path) -> Path:
        """Anchor a relative path like ./secrets/x.json to the folder that holds secrets/.

        Relative to the working directory it would change with where uvicorn was started
        (repo root vs backend/). Locally secrets/ sits at the repo root; in Docker the
        compose file mounts it at /app/secrets, next to the backend code.
        """
        if path.is_absolute():
            return path
        for base in (_BACKEND_DIR.parent, _BACKEND_DIR):
            if (base / path).parent.is_dir():
                return (base / path).resolve()
        return (_BACKEND_DIR.parent / path).resolve()

    @field_validator("database_url", "test_database_url")
    @classmethod
    def _use_psycopg3(cls, url: str) -> str:
        """Point plain Postgres URLs at the psycopg 3 driver.

        Hosts like Railway hand out `postgresql://…` (or `postgres://…`), which SQLAlchemy
        reads as "use psycopg2". Only psycopg 3 is installed, so rewrite the scheme.
        """
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url.removeprefix(prefix)
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
