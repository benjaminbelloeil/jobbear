"""Tests for app.integrations.email_parsing (plain text and links from an email body)."""

from datetime import datetime
from time import perf_counter

import pytest

from app.integrations.email_parsing import (
    MAX_LINKS,
    body_text,
    email_address,
    extract_links,
    html_to_text,
    parse_forwarded_date,
    unwrap_forward,
)

HTML = """
<html><head><title>ignored</title><style>p {color: red}</style></head>
<body>
  <p>Hi Alex,</p>
  <p>Thanks for applying to <b>Nimbus&nbsp;Widgets</b>.</p>
  <a href="https://job-boards.greenhouse.io/nimbus/jobs/123?gh_src=a&amp;x=1">View the job</a>
  <a href="mailto:jobs@nimbus.example">Email us</a>
  <a href="https://nimbus.example/unsubscribe?id=9">Unsubscribe</a>
  <img src="https://nimbus.example/logo.png">
  <script>var tracking = 1;</script>
</body></html>
"""


def test_html_to_text_drops_tags_scripts_and_styles() -> None:
    text = html_to_text(HTML)
    assert "Hi Alex," in text
    assert "Thanks for applying to Nimbus Widgets." in text
    assert "ignored" not in text
    assert "tracking" not in text
    assert "color" not in text


def test_links_come_from_hrefs_and_text_without_noise() -> None:
    text = "See https://nimbus.example/careers/42. Or https://cdn.nimbus.example/banner.jpg"
    assert extract_links(text, HTML) == [
        "https://job-boards.greenhouse.io/nimbus/jobs/123?gh_src=a&x=1",
        "https://nimbus.example/careers/42",
    ]


def test_links_are_unique_and_capped() -> None:
    text = " ".join(f"https://x.example/{i}" for i in range(MAX_LINKS + 10))
    text += " https://x.example/0"
    links = extract_links(text)
    assert len(links) == MAX_LINKS
    assert len(set(links)) == MAX_LINKS


def test_body_text_prefers_plain_text_and_falls_back_to_html() -> None:
    assert body_text("  plain body  ", HTML) == "plain body"
    assert body_text("", HTML).startswith("Hi Alex,")
    assert body_text("", "") == ""


# --- unwrap_forward -------------------------------------------------------------------

OUTLOOK_FORWARD = (
    "________________________________\r\n"
    "From: Nimbus Hiring Team <no-reply@nimbus.example>\r\n"
    "Sent: Sunday, October 4, 2026 9:04:29 PM (UTC-06:00) Guadalajara, Mexico City\r\n"
    "To: alex@outlook.example <alex@outlook.example>\r\n"
    "Subject: Thank you for applying to Nimbus\r\n"
    "\r\n"
    "Hi Alex,\r\n\r\nThanks for applying.\r\n"
)


def test_unwraps_an_outlook_forward_with_windows_line_endings() -> None:
    forwarded = unwrap_forward(body_text(OUTLOOK_FORWARD))
    assert forwarded is not None
    assert forwarded.sender == "Nimbus Hiring Team <no-reply@nimbus.example>"
    assert forwarded.subject == "Thank you for applying to Nimbus"
    assert forwarded.reply_to is None
    assert forwarded.body == "Hi Alex,\n\nThanks for applying."


def test_unwraps_a_gmail_forward_with_a_note_above() -> None:
    body = (
        "fyi\n\n---------- Forwarded message ---------\n"
        "From: Quartz Recruiting <jobs@quartz.example>\n"
        "Date: Mon, Oct 5, 2026 at 9:00 AM\n"
        "Subject: Interview invitation\n"
        "To: <alex@gmail.example>\n"
        "Reply-To: sam@quartz.example\n\n"
        "Let's talk."
    )
    forwarded = unwrap_forward(body, subject="Fwd: Interview invitation")
    assert forwarded is not None
    assert forwarded.sender == "Quartz Recruiting <jobs@quartz.example>"
    assert forwarded.subject == "Interview invitation"
    assert forwarded.reply_to == "sam@quartz.example"
    assert forwarded.body == "Let's talk."


def test_unwraps_a_spanish_outlook_forward() -> None:
    body = (
        "________________________________\n"
        "De: Nimbus <no-reply@nimbus.example>\n"
        "Enviado: lunes, 5 de octubre de 2026 10:00\n"
        "Para: alex@outlook.example\n"
        "Asunto: Tu solicitud\n\nHola"
    )
    forwarded = unwrap_forward(body)
    assert forwarded is not None
    assert (forwarded.sender, forwarded.subject, forwarded.body) == (
        "Nimbus <no-reply@nimbus.example>",
        "Tu solicitud",
        "Hola",
    )


def test_body_right_after_headers_is_kept() -> None:
    body = "________________________________\nFrom: a@nimbus.example\nSubject: Hi\nThanks!"
    forwarded = unwrap_forward(body)
    assert forwarded is not None
    assert forwarded.body == "Thanks!"


def test_not_a_forward() -> None:
    assert unwrap_forward("Hi Alex,\nFrom: the team") is None
    # A marker with no usable From address.
    assert unwrap_forward("________________________________\nFrom: The Team\n\nHi") is None
    # A quoted thread far down a reply is not a forward.
    late = "x" * 2000 + "\n________________________________\nFrom: a@b.example\n\nold"
    assert unwrap_forward(late) is None


@pytest.mark.parametrize(
    ("header", "expected"),
    [
        ("Nimbus <Jobs@Nimbus.example>", "jobs@nimbus.example"),
        ("jobs@nimbus.example", "jobs@nimbus.example"),
        # Outlook's forward header: an unquoted address as the display name.
        ("no-reply@nimbus.example <no-reply@nimbus.example>", "no-reply@nimbus.example"),
        ("The Nimbus Team", ""),
        ("", ""),
    ],
)
def test_email_address(header: str, expected: str) -> None:
    assert email_address(header) == expected


def test_unwraps_outlook_forward_whose_from_is_a_bare_address() -> None:
    body = (
        "________________________________\n"
        "From: no-reply@nimbus.example <no-reply@nimbus.example>\n"
        "Subject: Thanks\n\nHi"
    )
    forwarded = unwrap_forward(body)
    assert forwarded is not None
    assert forwarded.sender == "no-reply@nimbus.example <no-reply@nimbus.example>"


def test_a_reply_quoting_the_thread_is_not_a_forward() -> None:
    reply = (
        "Hi Alex, are you free Tuesday at 10?\n\nSam\n\n"
        "________________________________\n"
        "From: Alex <alex@outlook.example>\n"
        "Subject: Re: Backend role\n\nThanks for getting back to me."
    )
    assert unwrap_forward(reply, subject="RE: Backend role") is None
    # The same body is a forward when the subject says so.
    assert unwrap_forward(reply, subject="FW: Backend role") is not None


def test_auto_forward_without_a_subject_prefix_is_unwrapped() -> None:
    assert unwrap_forward(body_text(OUTLOOK_FORWARD), subject="Thanks for applying") is not None


# --- Forwards as other mail programs write them ---------------------------------------------

BLOCKS = {
    "outlook desktop, no line above": (
        "FW: Thanks",
        "From: Nimbus <no-reply@nimbus.example>\nSent: Monday, November 9, 2026 9:12 AM\n"
        "To: me@outlook.example\nSubject: Thanks\n\nHi",
    ),
    "german": (
        "WG: Thanks",
        "________________________________\nVon: Nimbus <no-reply@nimbus.example>\n"
        "Gesendet: Montag, 9. November 2026 09:12\nAn: me@outlook.example\nBetreff: Thanks\n\nHi",
    ),
    "french": (
        "TR: Thanks",
        "________________________________\nDe : Nimbus <no-reply@nimbus.example>\n"
        "Envoyé : lundi 9 novembre 2026 09:12\nÀ : me@outlook.example\nObjet : Thanks\n\nHi",
    ),
    "spanish, marker in spanish": (
        "RV: Thanks",
        "Inicio del mensaje reenviado:\n\nDe: Nimbus <no-reply@nimbus.example>\n"
        "Asunto: Thanks\nFecha: 9 de noviembre de 2026, 9:12\nPara: me@outlook.example\n\nHi",
    ),
}


@pytest.mark.parametrize("case", BLOCKS)
def test_unwraps_forwards_from_other_mail_programs(case: str) -> None:
    subject, body = BLOCKS[case]
    forwarded = unwrap_forward(body, subject)
    assert forwarded is not None
    assert (forwarded.sender, forwarded.subject, forwarded.body) == (
        "Nimbus <no-reply@nimbus.example>",
        "Thanks",
        "Hi",
    )
    assert forwarded.sent_at == datetime(2026, 11, 9, 9, 12)


def test_a_reply_quoting_headers_without_a_line_is_not_a_forward() -> None:
    body = BLOCKS["outlook desktop, no line above"][1]
    assert unwrap_forward("See below.\n\n" + body, "RE: Thanks") is None


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Mon, Nov 9, 2026 at 9:12 PM", datetime(2026, 11, 9, 21, 12)),
        ("mar, 10 mar 2026 a las 0:05", datetime(2026, 3, 10, 0, 5)),  # Tuesday
        ("9 November 2026 at 12:30:00 AM CET", datetime(2026, 11, 9, 0, 30)),
        ("9 novembre 2026", datetime(2026, 11, 9, 12, 0)),
        ("09/11/2026 09:12", None),  # 9 November or 11 September: don't guess
        ("31 February 2026 9:00", None),
        ("yesterday", None),
    ],
)
def test_forwarded_date(text: str, expected: datetime | None) -> None:
    assert parse_forwarded_date(text) == expected


def test_a_broken_link_is_skipped_not_fatal() -> None:
    html = '<a href="https://[unsubscribe_url]">x</a><a href="https://nimbus.example/job">y</a>'
    assert extract_links("", html) == ["https://nimbus.example/job"]


# --- Very long input ------------------------------------------------------------------

# Anyone can email a user, so no text may make the parser slow. Reading the text once takes
# milliseconds at these sizes.
TIME_LIMIT = 0.5


@pytest.mark.parametrize("header", ["!" * 50_000, "a@" + "!" * 50_000 + " <", "@" * 50_000])
def test_email_address_stays_fast_on_long_junk(header: str) -> None:
    started = perf_counter()
    email_address(header)
    assert perf_counter() - started < TIME_LIMIT


def test_email_address_survives_a_line_of_colons() -> None:
    assert email_address(":" * 20_000) == ""


@pytest.mark.parametrize("junk", ["*", "@", " ", "*@"])
def test_unwrap_forward_stays_fast_on_long_junk(junk: str) -> None:
    started = perf_counter()
    assert unwrap_forward("De:" + junk * 60_000, subject="Fwd: Hi") is None
    assert perf_counter() - started < TIME_LIMIT


@pytest.mark.parametrize(
    ("header", "expected"),
    [
        ("Sam jobs@nimbus.example, other@nimbus.example <", "jobs@nimbus.example"),
        ("@ @nimbus.example jobs@ sam@nimbus.example <", "sam@nimbus.example"),
    ],
)
def test_email_address_takes_the_first_complete_bare_address(header: str, expected: str) -> None:
    assert email_address(header) == expected
