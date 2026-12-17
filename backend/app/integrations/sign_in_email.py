"""The emails the sign-in form sends: subject, plain text and HTML.

    - build_sign_in_email: the one-time sign-in link.
    - build_no_account_email: sent instead when the address has no account and sign-up is
      closed. It has no link to sign in, only where to get access.

A pure function (no settings, no network), so tests can check what the email says without
sending anything. Both share one layout, templates/layout.html, filled in with
string.Template ($name placeholders), so they look the same and the HTML reads as HTML instead
of a Python string.

Why the HTML looks old-fashioned: email apps are not browsers. Outlook on Windows draws HTML
with Microsoft Word's engine, and Gmail drops <style> blocks in some views. What works
everywhere is what this file uses:
    - layout with <table>s and every style inline;
    - system fonts only (a web font would fall back anyway in Outlook and Gmail);
    - one small PNG on a public https URL (SVG doesn't show in Gmail or Outlook). Outlook
      blocks images until you allow them, so the email reads fine without it (alt text, and
      the name "JobBear" is real text next to it);
    - a "bulletproof" button: a coloured table cell with a link inside, plus a VML shape
      that only Outlook on Windows reads (inside <!--[if mso]> comments) so the button is
      round and clickable there too.

Dark mode: Apple Mail follows the <style> block's prefers-color-scheme rules; Gmail and
Outlook invert colours on their own. The bear is baked onto a light circle in the PNG, so it
stays visible on any background, and the honey button keeps dark text in both.

The plain-text part is not optional: some people read mail as text only, and spam filters
trust an email with a matching text part more than HTML alone.
"""

from dataclasses import dataclass
from html import escape
from pathlib import Path
from string import Template

SUBJECT = "Your JobBear sign-in link"
NO_ACCOUNT_SUBJECT = "There's no JobBear account for this email"

# System fonts only: Apple Mail, Outlook (Segoe UI), Android (Roboto), then the safe ones.
FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

# Read once at import. The colours inside are the brand tokens from
# frontend/tailwind.config.ts, written out because email can't use CSS variables.
_LAYOUT = Template((Path(__file__).parent / "templates" / "layout.html").read_text("utf-8"))

# Inline styles for the small print under the button (email can't share a stylesheet).
_SMALL = f"font-family:{FONT}; font-size:14px; line-height:22px; color:#4A3A30;"
_FALLBACK = (
    "margin:24px 0 0 0; padding-top:20px; border-top:1px solid #E4E5DD; "
    f"font-family:{FONT}; font-size:13px; line-height:20px; color:#76695F;"
)
_IGNORE = "Didn't ask for this? Ignore this email."


@dataclass(frozen=True)
class SignInEmail:
    subject: str
    text: str
    html: str


def _small(html: str, top: int) -> str:
    return f'      <p class="jb-soft" style="margin:{top}px 0 0 0; {_SMALL}">{html}</p>'


def _render(
    *,
    subject: str,
    preheader: str,
    heading: str,
    intro: str,
    href: str,
    button_label: str,
    button_width: int,
    details: str,
    app_url: str,
) -> str:
    """Fill the shared layout. Every value except `details` (built here, already escaped)
    is escaped, so a link with & or " can't break the HTML. substitute() (not
    safe_substitute) raises if the layout asks for a value we forgot."""
    return _LAYOUT.substitute(
        subject=escape(subject),
        preheader=escape(preheader),
        font=FONT,
        heading=escape(heading, quote=False),
        intro=escape(intro, quote=False),
        href=escape(href, quote=True),
        button_label=escape(button_label, quote=False),
        button_width=button_width,
        details=details,
        logo=escape(f"{app_url}/email/bear-mark.png", quote=True),
        site=escape(app_url, quote=True),
        site_label=escape(app_url.removeprefix("https://").removeprefix("http://")),
    )


def build_sign_in_email(link: str, minutes: int, app_url: str) -> SignInEmail:
    """The email for one sign-in `link` that expires in `minutes`.

    `app_url` is the site the bear image is served from (frontend/public/email/), so a
    self-hosted copy points at its own site instead of jobbear.org.
    """
    app_url = app_url.rstrip("/")
    text = (
        "Sign in to JobBear\n"
        "\n"
        "Open this link to sign in:\n"
        f"{link}\n"
        "\n"
        f"It works once and expires in {minutes} minutes.\n"
        "\n"
        f"{_IGNORE} Nobody can sign in without the link.\n"
        "\n"
        "-- \n"
        "JobBear, the job application tracker\n"
    )
    href = escape(link, quote=True)
    details = "\n".join(
        [
            _small(f"This link works once and expires in <strong>{minutes} minutes</strong>.", 28),
            _small(f"{escape(_IGNORE, quote=False)} Nobody can sign in without the link.", 8),
            f'      <p class="jb-soft jb-rule" style="{_FALLBACK}">'
            "Button not working? Paste this link into your browser:<br>\n"
            f'        <a class="jb-link" href="{href}" style="color:#2A1F19; '
            f'text-decoration:underline; word-break:break-all;">{href}</a></p>',
        ]
    )
    html = _render(
        subject=SUBJECT,
        preheader=f"Your link works once and expires in {minutes} minutes.",
        heading="Sign in to JobBear",
        intro="Use the button below to sign in. No password needed.",
        href=link,
        button_label="Sign in to JobBear",
        button_width=220,
        details=details,
        app_url=app_url,
    )
    return SignInEmail(subject=SUBJECT, text=text, html=html)


def build_no_account_email(signup_url: str, app_url: str) -> SignInEmail:
    """Sent when someone asks for a link for an address with no account, while sign-up is
    closed. Telling them by email (not on screen) keeps the form's answer the same for every
    address, so nobody can use it to find out who has an account.

    It never contains a sign-in link. `signup_url` is where to get access (see
    magic_link.signup_url): the only part that changes when sign-up changes.
    """
    app_url = app_url.rstrip("/")
    text = (
        "There's no JobBear account for this email\n"
        "\n"
        "Someone asked for a sign-in link for this address, but it doesn't have a JobBear\n"
        "account yet. Here's how to get one:\n"
        f"{signup_url}\n"
        "\n"
        f"{_IGNORE} Nothing was created and nobody can sign in with this address.\n"
        "\n"
        "-- \n"
        "JobBear, the job application tracker\n"
    )
    ignore = f"{_IGNORE} Nothing was created and nobody can sign in with this address."
    details = _small(escape(ignore, quote=False), 28)
    html = _render(
        subject=NO_ACCOUNT_SUBJECT,
        preheader="This address doesn't have an account yet. Here's how to get one.",
        heading="No account for this email",
        intro=(
            "Someone asked for a sign-in link for this address, but it doesn't have a "
            "JobBear account yet."
        ),
        href=signup_url,
        button_label="See how to get access",
        button_width=240,
        details=details,
        app_url=app_url,
    )
    return SignInEmail(subject=NO_ACCOUNT_SUBJECT, text=text, html=html)
