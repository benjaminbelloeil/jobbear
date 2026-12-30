"""Refuse to serve real users with development settings.

Most settings have defaults that are right on a laptop and dangerous on a server: the JWT
secret `change-me` lets anyone forge a sign-in token, `EMAIL_PROVIDER=log` prints sign-in links
where users can't see them, an `http://` APP_URL sends links in clear text. Forgetting one
variable on Railway would silently ship that.

So a server says what it is with `ENVIRONMENT=production`, and then `main.py` refuses to start
while any of these is wrong. The deploy fails loudly (Railway's health check never passes)
instead of running unsafe. Development and self-hosting keep `development` and never see this.
"""

from app.config import Settings
from app.services.backup import backup_settings
from app.services.mailbox import valid_key

DEFAULT_JWT_SECRET = "change-me"  # noqa: S105 - the placeholder we refuse, not a secret
MIN_JWT_SECRET_LENGTH = 32
DEFAULT_ADMIN_EMAIL = "you@example.com"


def production_problems(settings: Settings) -> list[str]:
    """Every reason these settings aren't safe to serve real users. Empty means fine."""
    problems: list[str] = []

    if (
        settings.jwt_secret == DEFAULT_JWT_SECRET
        or len(settings.jwt_secret) < MIN_JWT_SECRET_LENGTH
    ):
        problems.append(
            f"JWT_SECRET is the default or shorter than {MIN_JWT_SECRET_LENGTH} characters; "
            'generate one: python -c "import secrets; print(secrets.token_urlsafe(48))"'
        )
    if settings.admin_email == DEFAULT_ADMIN_EMAIL:
        problems.append("ADMIN_EMAIL is still the example address; set your own.")
    if not settings.app_url.startswith("https://"):
        problems.append("APP_URL must start with https:// (sign-in links point there).")
    if settings.email_provider != "resend" or not settings.resend_api_key:
        problems.append(
            "Sign-in links aren't emailed: set EMAIL_PROVIDER=resend and RESEND_API_KEY."
        )
    insecure = [origin for origin in settings.cors_origins if not origin.startswith("https://")]
    if insecure:
        problems.append(f"CORS_ORIGINS must all be https://; remove {', '.join(insecure)}.")
    if settings.inbound_email_domain and not settings.inbound_email_secret:
        problems.append(
            "INBOUND_EMAIL_DOMAIN is set but INBOUND_EMAIL_SECRET is empty, so every "
            "forwarded email would be refused."
        )
    if settings.signup_open and not (
        settings.billing_enabled and settings.polar_server == "production"
    ):
        # Open sign-up without passes on sale would host strangers for free, forever.
        problems.append(
            "SIGNUP_OPEN=true needs BILLING_ENABLED=true and POLAR_SERVER=production, "
            "or anyone could use the hosted app without paying."
        )
    if settings.signup_open and settings.ai_provider == "gemini" and not settings.gemini_paid_plan:
        problems.append(
            "SIGNUP_OPEN=true with Gemini needs the paid plan: on the free one Google may use "
            "people's emails. Turn on billing for the key's project, then set "
            "GEMINI_PAID_PLAN=true."
        )
    if settings.signup_open and not settings.ai_daily_limit_per_user:
        problems.append(
            "SIGNUP_OPEN=true needs AI_DAILY_LIMIT_PER_USER (e.g. 100), or one account's flood "
            "of email could use up everyone's AI budget."
        )
    gmail = (settings.gmail_send_client_id, settings.gmail_send_client_secret)
    outlook = (settings.outlook_send_client_id, settings.outlook_send_client_secret)
    for name, pair in (("GMAIL", gmail), ("OUTLOOK", outlook)):
        if any(pair) and not all(pair):
            problems.append(
                f"Set both {name}_SEND_CLIENT_ID and {name}_SEND_CLIENT_SECRET, or neither."
            )
    sends = any(gmail) or any(outlook) or settings.smtp_sending_enabled
    if (sends or settings.mailbox_encryption_key) and not (sends and valid_key(settings)):
        problems.append(
            "Sending from people's mailboxes needs a MAILBOX_ENCRYPTION_KEY made with "
            "Fernet.generate_key(), and at least one of Gmail, Outlook or SMTP_SENDING_ENABLED."
        )
    unset = [name for name, value in backup_settings(settings).items() if not value]
    if unset and (settings.signup_open or len(unset) < len(backup_settings(settings))):
        problems.append(
            f"Nightly backups are off: {', '.join(unset)} is empty. Set all of them before "
            "keeping other people's data (docs/deploying.md, Backups)."
        )
    if not unset and not settings.backup_age_recipient.startswith("age1"):
        # Never print the value: the likely mistake is pasting the private key.
        problems.append(
            "BACKUP_AGE_RECIPIENT must be the public key, which starts with age1. The private "
            "key (AGE-SECRET-KEY-...) must never be on the server."
        )
    if not unset and not settings.scheduler_enabled:
        problems.append("Nightly backups need SCHEDULER_ENABLED=true.")
    if settings.billing_enabled:
        missing = [
            name
            for name, value in (
                ("POLAR_ACCESS_TOKEN", settings.polar_access_token),
                ("POLAR_WEBHOOK_SECRET", settings.polar_webhook_secret),
                ("POLAR_PRODUCT_PASS_30", settings.polar_product_pass_30),
                ("POLAR_PRODUCT_PASS_90", settings.polar_product_pass_90),
            )
            if not value
        ]
        if missing:
            problems.append(
                f"BILLING_ENABLED is on but {', '.join(missing)} is empty: nobody could "
                "buy a pass, and every trial would end in a dead end."
            )
        if bool(settings.polar_product_renew_30) != bool(settings.polar_product_renew_90):
            problems.append(
                "Set both POLAR_PRODUCT_RENEW_30 and POLAR_PRODUCT_RENEW_90, or neither: "
                "automatic renewal is only offered with both."
            )
        if bool(settings.polar_discount_founding_30) != bool(settings.polar_discount_founding_90):
            problems.append(
                "Set both POLAR_DISCOUNT_FOUNDING_30 and POLAR_DISCOUNT_FOUNDING_90, or neither: "
                "the founding price only applies with both."
            )
        if settings.polar_product_renew_30 and not settings.scheduler_enabled:
            problems.append(
                "Automatic renewal needs SCHEDULER_ENABLED=true: the scheduler emails people "
                "before they are charged, which the law and our terms require."
            )
    return problems
