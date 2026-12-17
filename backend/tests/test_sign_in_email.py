"""The sign-in email says the right things in both parts (HTML and plain text)."""

from html.parser import HTMLParser

from app.integrations.sign_in_email import (
    NO_ACCOUNT_SUBJECT,
    SUBJECT,
    build_no_account_email,
    build_sign_in_email,
)

LINK = "https://jobbear.org/auth/verify?token=abc_DEF-123"


class _Links(HTMLParser):
    """Collects every href and img src, the way an email app would see them."""

    def __init__(self) -> None:
        super().__init__()
        self.hrefs: list[str] = []
        self.images: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        found = dict(attrs)
        if tag == "a" and found.get("href"):
            self.hrefs.append(found["href"] or "")
        if tag == "img" and found.get("src"):
            self.images.append(found["src"] or "")


def _parse(html: str) -> _Links:
    parser = _Links()
    parser.feed(html)
    return parser


def test_subject_is_the_sign_in_subject() -> None:
    email = build_sign_in_email(LINK, 15, "https://jobbear.org")
    assert email.subject == SUBJECT == "Your JobBear sign-in link"


def test_text_part_has_the_link_expiry_and_ignore_line() -> None:
    text = build_sign_in_email(LINK, 15, "https://jobbear.org").text
    assert LINK in text
    assert "expires in 15 minutes" in text
    assert "Didn't ask for this? Ignore this email" in text
    assert "<" not in text  # really plain text


def test_html_part_links_to_the_sign_in_link() -> None:
    html = build_sign_in_email(LINK, 15, "https://jobbear.org").html
    links = _parse(html)
    # The button and the "paste this link" fallback both point at the link.
    assert links.hrefs.count(LINK) >= 2
    assert "expires in <strong>15 minutes</strong>" in html
    assert "Didn't ask for this? Ignore this email" in html


def test_expiry_follows_the_setting() -> None:
    email = build_sign_in_email(LINK, 30, "https://jobbear.org")
    assert "expires in 30 minutes" in email.text
    assert "30 minutes" in email.html
    assert "15 minutes" not in email.html


def test_bear_image_is_served_from_the_app_site() -> None:
    # A self-hosted copy loads the image from its own site; a trailing slash is fine.
    links = _parse(build_sign_in_email(LINK, 15, "https://bears.example/").html)
    assert links.images == ["https://bears.example/email/bear-mark.png"]


def test_outlook_gets_a_vml_button_with_the_link() -> None:
    html = build_sign_in_email(LINK, 15, "https://jobbear.org").html
    # Hidden in an mso-only comment, so HTMLParser doesn't see it: check the raw text.
    assert f'<v:roundrect href="{LINK}"' in html
    assert "<!--[if mso]>" in html


def test_html_special_characters_in_the_link_are_escaped() -> None:
    # Tokens are URL-safe today; if a link ever carries & or quotes, the HTML stays valid.
    tricky = 'https://x.example/auth/verify?token=a&b="c"'
    html = build_sign_in_email(tricky, 15, "https://x.example").html
    assert "token=a&amp;b=&quot;c&quot;" in html
    assert 'token=a&b="c"' not in html
    assert _parse(html).hrefs[0] == tricky  # an email app decodes it back to the real link


# --- The "no account for this email" notice ---

SIGNUP = "https://jobbear.org/#pricing"


def test_no_account_email_points_to_signup_in_both_parts() -> None:
    email = build_no_account_email(SIGNUP, "https://jobbear.org")
    assert email.subject == NO_ACCOUNT_SUBJECT
    assert SIGNUP in email.text
    assert _parse(email.html).hrefs[0] == SIGNUP  # the button
    assert f'<v:roundrect href="{SIGNUP}"' in email.html  # and its Outlook twin


def test_no_account_email_has_the_ignore_line() -> None:
    email = build_no_account_email(SIGNUP, "https://jobbear.org")
    assert "Didn't ask for this? Ignore this email" in email.text
    assert "Didn't ask for this? Ignore this email" in email.html


def test_no_account_email_never_contains_a_sign_in_link() -> None:
    email = build_no_account_email(SIGNUP, "https://jobbear.org")
    assert "auth/verify" not in email.text + email.html
    assert "token" not in email.text + email.html
    assert "expires" not in email.text  # nothing to expire


def test_no_account_email_shares_the_sign_in_look() -> None:
    notice = build_no_account_email(SIGNUP, "https://jobbear.org").html
    sign_in = build_sign_in_email(LINK, 15, "https://jobbear.org").html
    # Same layout: same bear, same honey button style.
    assert _parse(notice).images == _parse(sign_in).images
    assert "background-color:#E9A825" in notice
