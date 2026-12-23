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
from dataclasses import dataclass
from email.errors import HeaderParseError
from email.header import decode_header, make_header
from email.utils import parseaddr
from html import unescape
from html.parser import HTMLParser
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
_BREAK_TAGS = frozenset({"br", "p", "div", "tr", "li", "h1", "h2", "h3", "h4", "table"})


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


def _clean_link(url: str) -> str | None:
    """The link if it is worth keeping, trimmed; None for mailto, noise and images."""
    url = url.strip().rstrip(_TRAILING)
    parts = urlsplit(url)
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
_BARE_ADDRESS = re.compile(r"[^<>\s@,;\"']+@[^<>\s@,;\"']+")


def email_address(header: str) -> str:
    """The address in a From/Reply-To value, lowercase, or "" if there is none.

    parseaddr handles the standard forms, but returns nothing for
    `no-reply@n26.com <no-reply@n26.com>` (an unquoted address as the display name),
    which is how Outlook writes the From line of a forward. Then the address in angle
    brackets wins, and failing that the first bare address.
    """
    address = parseaddr(header)[1]
    if "@" not in address:
        angle = _ANGLE_ADDRESS.search(header)
        bare = _BARE_ADDRESS.search(header)
        address = angle.group(1) if angle else bare.group(0) if bare else ""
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
# Header names inside the block, English and Spanish (Outlook localizes them).
_HEADER_NAMES = {
    "from": "from",
    "de": "from",
    "subject": "subject",
    "asunto": "subject",
    "reply-to": "reply_to",
    "responder a": "reply_to",
}
_HEADER_LINE = re.compile(r"^\s*\**([A-Za-z][A-Za-z -]{0,15}):\**\s*(.*)$")
# The marker must come early: a forward is the whole email, maybe with a short note above.
# Further down it is more likely a quoted thread in a reply.
_MAX_MARKER_OFFSET = 1500


@dataclass(frozen=True)
class Forwarded:
    sender: str
    subject: str
    reply_to: str | None
    body: str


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
    marker = _FORWARD_MARKER.search(body)
    if marker is None or marker.start() > _MAX_MARKER_OFFSET:
        return None
    if not _FORWARD_SUBJECT.match(subject) and body[: marker.start()].strip():
        return None
    lines = body[marker.end() :].lstrip("\n").split("\n")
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
    )
