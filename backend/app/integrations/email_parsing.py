"""Turn a raw email body into what the pipeline stores: plain text and the links in it.

Provider-neutral, like matching.py: the forwarding intake and the Gmail sync both call it.

Why keep links at all: most job emails are thin ("Thanks for applying!"), but they link
somewhere useful: the posting, the candidate portal, a scheduling page. Those URLs name the
ATS and usually the company and job id (`job-boards.greenhouse.io/<company>/jobs/<id>`),
which is how a thin email can still be tied to a posting later.

Forwarded emails: many people forward job mail from another account (Outlook auto-forward,
or a manual "Fwd:"). Then the From header is their own address and the real sender only
appears in a header block inside the body. unwrap_forward finds that block, so matching
sees "OpenAI Hiring Team <no-reply@openai.com>" instead of the user's own Outlook address.

Stdlib only (`html.parser`): the HTML we see is machine-made email markup, and we only need
its text and its hrefs, not a faithful rendering.
"""

import re
import unicodedata
from dataclasses import dataclass
from datetime import datetime
from email.errors import HeaderParseError
from email.header import decode_header, make_header
from email.utils import parseaddr
from html import unescape
from html.parser import HTMLParser
from itertools import pairwise
from urllib.parse import urlsplit

MAX_LINKS = 50

# A bare URL in plain text. Stops at whitespace and at characters that usually close it.
_URL_IN_TEXT = re.compile(r"https?://[^\s<>\"'()\[\]{}]+", re.IGNORECASE)
# Punctuation that ends a sentence, not the URL ("see https://x.com/jobs/1.").
_TRAILING = ".,;:!?"

# Links that never lead to a posting: unsubscribe and preference pages, and images.
_NOISE_WORDS = ("unsubscribe", "optout", "opt-out", "email-preferences", "emailpreferences")
_IMAGE_SUFFIXES = (".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".ico")

# Tags whose content is never body text.
_SKIP_TAGS = frozenset({"script", "style", "head", "title"})
# Tags that end a line of text when rendered.
_BREAK_TAGS = frozenset(
    {
        *("br", "p", "div", "tr", "li", "h1", "h2", "h3", "h4", "h5", "h6", "table"),
        *("section", "article", "address", "header", "footer", "main", "nav", "aside", "form"),
        *("ul", "ol", "dl", "dt", "dd", "blockquote", "pre", "hr", "figure", "figcaption"),
        *("details", "summary", "fieldset", "option", "button"),
    }
)
# Side by side when rendered, but still separate words.
_CELL_TAGS = frozenset({"td", "th"})


class _HtmlExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.hrefs: list[str] = []
        self._skip_depth = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in _SKIP_TAGS:
            self._skip_depth += 1
        if tag in _BREAK_TAGS:
            self.parts.append("\n")
        if tag in _CELL_TAGS:
            self.parts.append(" ")
        if tag == "a":
            href = dict(attrs).get("href")
            if href:
                self.hrefs.append(unescape(href).strip())

    def handle_endtag(self, tag: str) -> None:
        if tag in _SKIP_TAGS and self._skip_depth:
            self._skip_depth -= 1
        if tag in _BREAK_TAGS:
            self.parts.append("\n")

    def handle_data(self, data: str) -> None:
        if not self._skip_depth:
            self.parts.append(data)


def _parse_html(html: str) -> _HtmlExtractor:
    parser = _HtmlExtractor()
    parser.feed(html)
    parser.close()
    return parser


def html_to_text(html: str) -> str:
    """Readable plain text from an HTML body: tags dropped, one blank line at most."""
    text = "".join(_parse_html(html).parts)
    lines = [" ".join(line.split()) for line in text.splitlines()]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def links_and_text(html: str) -> tuple[list[str], str]:
    """Every href as written (mailto: too), and the text, of a web page."""
    parser = _parse_html(html)
    return parser.hrefs, "".join(parser.parts)


def _clean_link(url: str) -> str | None:
    """The link if it is worth keeping, trimmed; None for mailto, noise and images."""
    url = url.strip().rstrip(_TRAILING)
    try:
        parts = urlsplit(url)
    except ValueError:  # an unfilled template: "https://[unsubscribe_url]"
        return None
    if parts.scheme.lower() not in ("http", "https") or not parts.hostname:
        return None
    lowered = url.lower()
    if any(word in lowered for word in _NOISE_WORDS):
        return None
    if parts.path.lower().endswith(_IMAGE_SUFFIXES):
        return None
    return url


def extract_links(text: str, html: str = "") -> list[str]:
    """Every useful http(s) link in the body, HTML hrefs first, in order, no duplicates.

    HTML first because an href is the real target, while the visible text of a link is often
    just "View application". Capped at MAX_LINKS: newsletters can carry hundreds.
    """
    candidates = _parse_html(html).hrefs if html else []
    candidates += _URL_IN_TEXT.findall(text)
    links: list[str] = []
    for candidate in candidates:
        link = _clean_link(candidate)
        if link is not None and link not in links:
            links.append(link)
            if len(links) == MAX_LINKS:
                break
    return links


# Control characters except tab and line breaks, and halves of a cut emoji (surrogates).
_UNSTORABLE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ud800-\udfff]")


def storable(text: str) -> str:
    """The text without characters Postgres refuses (NUL, broken Unicode) or nobody can see."""
    return _UNSTORABLE.sub("", text)


def body_text(text: str, html: str = "") -> str:
    """The plain-text body: the text part if it has content, else the HTML converted.

    Line endings become "\n": Outlook forwards end header lines with "\r\n", and a
    stray "\r" would end up inside the unwrapped sender.
    """
    body = text.strip() or (html_to_text(html) if html else "")
    return body.replace("\r\n", "\n").replace("\r", "\n")


# --- Headers ---------------------------------------------------------------------------


def decode_header_text(value: str) -> str:
    """A header as people read it: "=?UTF-8?Q?Selecci=C3=B3n?=" becomes "Selección".

    Email headers only carry plain ASCII, so accents and emoji travel encoded (RFC 2047).
    Anything that can't be decoded is kept as it came. Whitespace is collapsed: long headers
    are folded over several lines, and an encoded one can hide a line break.
    """
    try:
        text = str(make_header(decode_header(value)))
    except (LookupError, ValueError, HeaderParseError):  # unknown charset, broken encoding
        text = value
    return " ".join(text.split())


# --- Addresses -------------------------------------------------------------------------

_ANGLE_ADDRESS = re.compile(r"<\s*([^<>\s@]+@[^<>\s@]+)\s*>")
# What can't be part of a bare address, so it separates one from the words around it.
_ADDRESS_BREAK = re.compile(r"[<>\s,;\"']+")
# As much of a From value as is stored (emails.sender). parseaddr is recursive, so the
# length it gets has to be limited.
_MAX_ADDRESS_HEADER = 500


def _bare_address(header: str) -> str:
    """The first "name@domain" in the text, or "".

    Splitting reads the text once. A regex that looks for "characters, then @" starts over at
    every character of a long word without an @.
    """
    for word in _ADDRESS_BREAK.split(header):
        for name, domain in pairwise(word.split("@")):
            if name and domain:
                return f"{name}@{domain}"
    return ""


def email_address(header: str) -> str:
    """The address in a From/Reply-To value, lowercase, or "" if there is none.

    parseaddr handles the standard forms, but returns nothing for
    `no-reply@n26.com <no-reply@n26.com>` (an unquoted address as the display name),
    which is how Outlook writes the From line of a forward. Then the address in angle
    brackets wins, and failing that the first bare address.
    """
    header = header[:_MAX_ADDRESS_HEADER]
    address = parseaddr(header)[1]
    if "@" not in address:
        angle = _ANGLE_ADDRESS.search(header)
        address = angle.group(1) if angle else _bare_address(header)
    return address.strip().lower()


# --- Forwarded emails -----------------------------------------------------------------

# What starts the quoted header block, per client:
#   Outlook:     a line of underscores, then "From:" (or Spanish "De:")
#   Gmail:       "---------- Forwarded message ---------"
#   Apple Mail:  "Begin forwarded message:"
_FORWARD_MARKER = re.compile(
    r"^(?:_{10,}|-{5,}\s*Forwarded message\s*-{5,}|Begin forwarded message:|"
    r"-{5,}\s*Mensaje reenviado\s*-{5,}|-{5,}\s*Original Message\s*-{5,})\s*$",
    re.IGNORECASE | re.MULTILINE,
)
# Header names inside the block. Mail programs write them in the user's language: English,
# Spanish, French, German, Portuguese.
_HEADER_NAMES = {
    "from": "from",
    "de": "from",
    "von": "from",
    "subject": "subject",
    "asunto": "subject",
    "objet": "subject",
    "betreff": "subject",
    "assunto": "subject",
    "reply-to": "reply_to",
    "responder a": "reply_to",
    "répondre à": "reply_to",
    "antwort an": "reply_to",
    "date": "date",
    "sent": "date",
    "fecha": "date",
    "enviado": "date",
    "enviado el": "date",
    "envoyé": "date",
    "gesendet": "date",
    "datum": "date",
    "data": "date",
}
# French puts a space before the colon ("De : ..."), and *bold* names arrive with asterisks.
_HEADER_LINE = re.compile(r"^\s*\**([^\W\d_][\w -]{0,15}?)\s*:\**\s*(.*)$")
# The desktop Outlook puts nothing above the block, and other programs write their marker in
# the user's language. Then a From line with an address, followed by another header, starts it.
# "[^\n@]*@" can only stop at the first @, so a long line without a match is read once.
_FROM_LINE = re.compile(
    r"^[ \t]*\**(?:From|De|Von)[ \t]*:[^\n@]*@[^\n]*\n(?=[ \t]*\**[^\W\d_][\w -]{0,15}?\s*:)",
    re.IGNORECASE | re.MULTILINE,
)
# The marker must come early: a forward is the whole email, maybe with a short note above.
# Further down it is more likely a quoted thread in a reply.
_MAX_MARKER_OFFSET = 1500


@dataclass(frozen=True)
class Forwarded:
    sender: str
    subject: str
    reply_to: str | None
    body: str
    # When the original was sent, if the block says it in words we can read. As written, so
    # without a time zone: the block shows it in the user's own (services.user_settings).
    sent_at: datetime | None = None


# Month names in the same languages, without accents. "mar" is also Tuesday in Spanish and
# French, which is why parse_forwarded_date takes the last month it finds.
MONTHS = {
    name: number
    for number, names in enumerate(
        (
            "january jan enero ene janvier janv januar janeiro",
            "february feb febrero fevrier fevr februar fevereiro fev",
            "march mar marzo mars marz marco",
            "april apr abril abr avril avr",
            "may mayo mai maio",
            "june jun junio juin juni junho",
            "july jul julio juillet juil juli julho",
            "august aug agosto ago aout",
            "september sep sept septiembre septembre setembro set",
            "october oct octubre octobre oktober okt outubro out",
            "november nov noviembre novembre novembro",
            "december dec diciembre dic decembre dezember dez dezembro",
        ),
        start=1,
    )
    for name in names.split()
}
_CLOCK = re.compile(r"\b(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])?\.?\s?m?\b")


def parse_forwarded_date(text: str) -> datetime | None:
    """ "Mon, Nov 9, 2026 at 9:12 AM" as written, or None if it can't be read for sure.

    Without a time zone, because the block rarely names one. Numbers only (09/11/2026) are not
    read, because the day and the month can't be told apart.
    """
    plain = unicodedata.normalize("NFKD", text.lower())
    plain = "".join(ch for ch in plain if not unicodedata.combining(ch))
    clock = _CLOCK.search(plain)
    hour, minute = 12, 0
    if clock:
        hour, minute = int(clock.group(1)), int(clock.group(2))
        if clock.group(3):
            hour = hour % 12 + (12 if clock.group(3) == "p" else 0)
        plain = plain[: clock.start()] + " " + plain[clock.end() :]
    months = [MONTHS[word] for word in re.findall(r"[a-z]+", plain) if word in MONTHS]
    year = re.search(r"\b20\d{2}\b", plain)
    day = re.search(r"\b\d{1,2}\b", plain)
    if not (months and year and day):
        return None
    try:
        return datetime(int(year[0]), months[-1], int(day[0]), hour, minute)
    except ValueError:  # "31 February", "25:00"
        return None


# Subject prefixes mail clients put on a forward (English, Spanish, French, German).
_FORWARD_SUBJECT = re.compile(r"^\s*(fwd?|rv|tr|wg)\s*:", re.IGNORECASE)


def unwrap_forward(body: str, subject: str = "") -> Forwarded | None:
    """The original email inside a forward, or None if this is not a forward.

    Only real forwards: the subject says so (FW:, Fwd:, RV:, TR:, WG:), or the body *starts*
    with the marker (an auto-forward). A reply ("RE: …") from Outlook also quotes the thread
    under a "____ From:" block, a few lines down; unwrapping that would replace the
    recruiter's reply with your own quoted message.

    Reads the header lines right after the marker until the first blank line. Needs a From
    with a real address; without one this is not a forward we can trust.
    """
    says_forward = _FORWARD_SUBJECT.match(subject) is not None
    marker = _FORWARD_MARKER.search(body)
    if marker is not None and marker.start() <= _MAX_MARKER_OFFSET:
        if not says_forward and body[: marker.start()].strip():
            return None
        start = marker.end()
    else:
        from_line = _FROM_LINE.search(body) if says_forward else None
        if from_line is None or from_line.start() > _MAX_MARKER_OFFSET:
            return None
        start = from_line.start()
    lines = body[start:].lstrip("\n").split("\n")
    headers: dict[str, str] = {}
    index = 0  # first line of the original body once the loop ends
    while index < len(lines):
        line = lines[index]
        if not line.strip():
            index += 1
            if headers:
                break  # the blank line after the header block
            continue
        match = _HEADER_LINE.match(line)
        if match is None:
            if not headers:
                return None
            break  # body text right after the headers, with no blank line: keep it
        key = _HEADER_NAMES.get(match.group(1).strip().lower())
        if key is not None and key not in headers:
            headers[key] = match.group(2).strip()
        index += 1
    sender = headers.get("from", "")
    if not email_address(sender):
        return None
    return Forwarded(
        sender=sender,
        subject=headers.get("subject", ""),
        reply_to=headers.get("reply_to") or None,
        body="\n".join(lines[index:]).strip(),
        sent_at=parse_forwarded_date(headers.get("date", "")),
    )
