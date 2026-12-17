"""The sign-in email: subject, plain text and HTML for one magic link.

A pure function (no settings, no network), so tests can check what the email says without
sending anything. The HTML lives in templates/sign_in_email.html, filled in with
string.Template ($name placeholders), so it reads as HTML instead of a Python string.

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

# System fonts only: Apple Mail, Outlook (Segoe UI), Android (Roboto), then the safe ones.
FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

# Read once at import. The colours inside are the brand tokens from
# frontend/tailwind.config.ts, written out because email can't use CSS variables.
_HTML = Template((Path(__file__).parent / "templates" / "sign_in_email.html").read_text("utf-8"))


@dataclass(frozen=True)
class SignInEmail:
    subject: str
    text: str
    html: str


def build_sign_in_email(link: str, minutes: int, app_url: str) -> SignInEmail:
    """The email for one sign-in `link` that expires in `minutes`.

    `app_url` is the site the bear image is served from (frontend/public/email/), so a
    self-hosted copy points at its own site instead of jobbear.org.
    """
    return SignInEmail(
        subject=SUBJECT,
        text=_text(link, minutes),
        html=_html(link, minutes, app_url.rstrip("/")),
    )


def _text(link: str, minutes: int) -> str:
    return (
        "Sign in to JobBear\n"
        "\n"
        "Open this link to sign in:\n"
        f"{link}\n"
        "\n"
        f"It works once and expires in {minutes} minutes.\n"
        "\n"
        "Didn't ask for this? Ignore this email. Nobody can sign in without the link.\n"
        "\n"
        "-- \n"
        "JobBear, the job application tracker\n"
    )


def _html(link: str, minutes: int, app_url: str) -> str:
    # Everything that goes into the HTML is escaped, so a link with & or " can't break it.
    # substitute() (not safe_substitute) raises if the template asks for a missing value.
    return _HTML.substitute(
        subject=escape(SUBJECT),
        font=FONT,
        href=escape(link, quote=True),
        logo=escape(f"{app_url}/email/bear-mark.png", quote=True),
        site=escape(app_url, quote=True),
        site_label=escape(app_url.removeprefix("https://").removeprefix("http://")),
        preheader=escape(f"Your link works once and expires in {minutes} minutes."),
        minutes=minutes,
    )
