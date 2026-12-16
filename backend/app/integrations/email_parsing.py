"""Turn a raw email body into what the pipeline stores: plain text and the links in it.

Provider-neutral, like matching.py: the forwarding intake and the Gmail sync both call it.

Why keep links at all: most job emails are thin ("Thanks for applying!"), but they link
somewhere useful: the posting, the candidate portal, a scheduling page. Those URLs name the
ATS and usually the company and job id (`job-boards.greenhouse.io/<company>/jobs/<id>`),
which is how a thin email can still be tied to a posting later.

Stdlib only (`html.parser`): the HTML we see is machine-made email markup, and we only need
its text and its hrefs, not a faithful rendering.
"""

import re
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
    """The plain-text body: the text part if it has content, else the HTML converted."""
    return text.strip() or (html_to_text(html) if html else "")
