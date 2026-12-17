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
    return problems
