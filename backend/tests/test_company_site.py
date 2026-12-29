"""Finding an address on a company's website, without opening anything but public websites."""

import gzip
import time
import tracemalloc
from collections.abc import Iterator

import httpx
import pytest

from app.integrations.company_site import (
    MAX_BYTES,
    SiteAddress,
    SiteRefusedError,
    addresses_in,
    find_address,
    site_host,
)

PUBLIC = "93.184.215.14"


class Body(httpx.SyncByteStream):
    """What comes over the wire, not read yet, as with a real connection."""

    def __init__(self, *pieces: bytes) -> None:
        self.pieces = pieces

    def __iter__(self) -> Iterator[bytes]:
        yield from self.pieces


HTML = {"content-type": "text/html; charset=utf-8"}


class Web:
    """A pretend internet: pages by address, and which IP each name has."""

    def __init__(self, pages: dict[str, str | httpx.Response], ips: dict[str, list[str]]) -> None:
        self.pages = pages
        self.ips = ips
        self.opened: list[str] = []
        self.connected_to: list[str] = []

    def lookup(self, host: str) -> list[str]:
        return self.ips.get(host, [PUBLIC])

    def answer(self, request: httpx.Request) -> httpx.Response:
        name = f"{request.headers['host']}{request.url.raw_path.decode()}"
        self.opened.append(name)
        self.connected_to.append(request.url.host)
        assert request.extensions["sni_hostname"] == request.headers["host"]
        page = self.pages.get(name)
        if isinstance(page, httpx.Response):
            return page
        if page is None:
            return httpx.Response(404)
        return httpx.Response(200, headers=HTML, stream=Body(page.encode()))

    def find(self, website: str) -> SiteAddress | None:
        with httpx.Client(transport=httpx.MockTransport(self.answer)) as client:
            return find_address(website, client, self.lookup)


def web(pages: dict[str, str | httpx.Response], **ips: list[str]) -> Web:
    return Web(pages, {name.replace("_", "."): found for name, found in ips.items()})


def moved(to: str) -> httpx.Response:
    return httpx.Response(302, headers={"location": to})


def test_the_hiring_mailbox_wins_over_the_general_one() -> None:
    site = web(
        {
            "acme.com/": '<a href="/contact">Contact</a> <a href="/careers">Jobs</a> info@acme.com',
            "acme.com/contact": "hello@acme.com",
            "acme.com/careers": '<a href="mailto:Careers@acme.com?subject=Hi">Write to us</a>',
        }
    )
    assert site.find("https://acme.com/anything") == SiteAddress(
        "careers@acme.com", "https://acme.com/careers"
    )


def test_a_general_mailbox_is_better_than_none() -> None:
    assert web({"acme.com/": "Say hi: info@acme.com."}).find("acme.com") == SiteAddress(
        "info@acme.com", "https://acme.com/"
    )


@pytest.mark.parametrize(
    "text",
    [
        "nothing here",
        "press@acme.com sales@acme.com ana.lopez@acme.com",  # not for people who apply
        "careers@othercompany.com",
        "careers@acme.com.evil.com",
        "careers [at] acme.com",  # hidden from programs on purpose
        "workshop@acme.com himself@acme.com",
        "careers-noreply@acme.com jobs.do-not-reply@acme.com",  # nobody reads it
        f"jobs@{'a' * 320}.acme.com jobs@-x.acme.com jobs@{'a.' * 150}acme.com",  # no real address
        "jobs..x@acme.com",
        "jobs@acme.com..evil.com jobs@acme.com@evil.com jobs@acme.com_evil.com",
    ],
)
def test_never_an_address_that_may_be_wrong(text: str) -> None:
    assert web({"acme.com/": text}).find("acme.com") is None


def test_only_pages_of_the_company_are_opened() -> None:
    site = web(
        {
            "acme.com/": '<a href="https://other.com/careers">a</a>'
            '<a href="https://jobs.acme.com/careers">b</a><a href="/pricing">c</a>',
            "jobs.acme.com/careers": "jobs@acme.com",
        }
    )
    assert site.find("acme.com") == SiteAddress("jobs@acme.com", "https://jobs.acme.com/careers")
    assert site.opened == ["acme.com/", "jobs.acme.com/careers"]


def test_opens_five_pages_at_most() -> None:
    links = "".join(f'<a href="/careers/{i}">x</a>' for i in range(30))
    site = web({"acme.com/": links})
    assert site.find("acme.com") is None
    assert len(site.opened) == 5


def test_follows_the_site_to_its_own_www() -> None:
    site = web({"acme.com/": moved("https://www.acme.com/"), "www.acme.com/": "jobs@acme.com"})
    assert site.find("acme.com") == SiteAddress("jobs@acme.com", "https://www.acme.com/")


@pytest.mark.parametrize(
    "ip",
    [
        "127.0.0.1",
        "10.0.0.5",
        "172.16.0.1",
        "192.168.1.1",
        "169.254.169.254",  # where cloud servers keep their own keys
        "100.64.0.1",
        "0.0.0.0",
        "224.0.0.1",
        "::1",
        "fd12:3456::1",
        "fe80::1%eth0",
        "::ffff:10.0.0.5",
        "64:ff9b::a00:5",
        "2002:a00:5::",
        "::a00:5",  # 10.0.0.5 and 127.0.0.1, written the oldest way
        "::7f00:1",
    ],
)
def test_a_name_that_points_inside_is_never_opened(ip: str) -> None:
    # One good address doesn't make up for a bad one.
    site = web({"acme.com/": "jobs@acme.com"}, acme_com=[PUBLIC, ip])
    with pytest.raises(SiteRefusedError):
        site.find("acme.com")
    assert site.opened == []


def test_a_redirect_is_checked_like_the_first_page() -> None:
    inside = web({"acme.com/": moved("https://db.acme.com/")}, db_acme_com=["10.0.0.5"])
    with pytest.raises(SiteRefusedError):
        inside.find("acme.com")
    assert inside.opened == ["acme.com/"]

    for target in ("https://10.0.0.5/", "http://localhost/", "https://other.com/", "file:///etc"):
        away = web({"acme.com/": moved(target)})
        with pytest.raises(SiteRefusedError):
            away.find("acme.com")
        assert away.opened == ["acme.com/"]


def test_connects_to_the_address_that_was_checked() -> None:
    site = web({"acme.com/": "jobs@acme.com"})
    site.find("acme.com")
    assert site.connected_to == [PUBLIC]


def test_gives_up_on_endless_redirects() -> None:
    site = web({"acme.com/": moved("https://acme.com/")})
    with pytest.raises(SiteRefusedError):
        site.find("acme.com")
    assert len(site.opened) == 4


@pytest.mark.parametrize(
    "website",
    [
        *("", "acme", "localhost", "127.0.0.1", "127.1", "2130706433", "[::1]", "https://["),
        *("ftp://acme.com", "https://acme.com:8080", "https://user@acme.com", "acme .com", "co.uk"),
    ],
)
def test_not_a_website(website: str) -> None:
    assert site_host(website) is None
    with pytest.raises(SiteRefusedError):
        web({}).find(website)


def test_reads_what_people_type() -> None:
    assert site_host(" https://www.Acme.com/jobs?x=1 ") == "www.acme.com"
    assert site_host("http://acme.com") == "acme.com"
    assert site_host("bücher.example") == "xn--bcher-kva.example"


def test_not_html() -> None:
    pdf = httpx.Response(200, content=b"jobs@acme.com", headers={"content-type": "text/plain"})
    with pytest.raises(SiteRefusedError):
        web({"acme.com/": pdf}).find("acme.com")


def test_addresses_in_a_text() -> None:
    assert addresses_in("Write to Jobs@Acme.com, or (jobs@acme.com). a@b") == ["jobs@acme.com"]


def test_a_wrong_address_does_not_hide_the_right_one() -> None:
    text = (
        f"careers-noreply@acme.com jobs@{'a' * 320}.acme.com jobs@jobs.com@acme.com "
        "jobs@acme.com..evil.com talent@acme.com"
    )
    found = web({"acme.com/": text}).find("acme.com")
    assert found is not None and found.address == "talent@acme.com"


def test_people_who_share_a_host_are_not_one_company() -> None:
    site = web(
        {
            "alice.github.io/": '<a href="https://bob.github.io/careers">x</a> jobs@bob.github.io',
            "bob.github.io/careers": "jobs@bob.github.io",
        }
    )
    assert site.find("alice.github.io") is None
    assert site.opened == ["alice.github.io/"]
    assert site_host("github.io") is None

    away = web({"alice.github.io/": moved("https://bob.github.io/")})
    with pytest.raises(SiteRefusedError):
        away.find("alice.github.io")


def test_blocks_are_separate_words_and_inline_tags_are_not() -> None:
    blocks = "<section>Contact</section><address>jobs@acme.com</address><footer>Acme</footer>"
    found = web({"acme.com/": blocks}).find("acme.com")
    assert found is not None and found.address == "jobs@acme.com"
    inline = web({"acme.com/": "<b>jobs</b>@<i>acme.com</i>"}).find("acme.com")
    assert inline is not None and inline.address == "jobs@acme.com"


def test_the_page_is_the_one_with_the_address() -> None:
    site = web(
        {
            "acme.com/": '<a href="/contact?lang=en">Contact</a>',
            "acme.com/contact?lang=en": "jobs@acme.com",
        }
    )
    assert site.find("acme.com") == SiteAddress("jobs@acme.com", "https://acme.com/contact?lang=en")


def test_a_redirect_to_nonsense_is_refused() -> None:
    with pytest.raises(SiteRefusedError):
        web({"acme.com/": moved("https://[")}).find("acme.com")


def test_reads_a_compressed_page() -> None:
    page = gzip.compress(b"jobs@acme.com")
    headers = {**HTML, "content-encoding": "gzip"}
    site = web({"acme.com/": httpx.Response(200, headers=headers, stream=Body(page[:9], page[9:]))})
    found = site.find("acme.com")
    assert found is not None and found.address == "jobs@acme.com"


def test_a_small_file_that_unpacks_to_a_huge_one_is_cut_off() -> None:
    bomb = gzip.compress(b"jobs@acme.com " + b"a" * 50_000_000)
    headers = {**HTML, "content-encoding": "gzip"}
    site = web({"acme.com/": httpx.Response(200, headers=headers, stream=Body(bomb))})
    tracemalloc.start()
    try:
        found = site.find("acme.com")
        peak = tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()
    assert found is not None and found.address == "jobs@acme.com"
    assert peak < 25_000_000


@pytest.mark.parametrize("encoding", ["br", "gzip"])
def test_an_answer_it_can_not_unpack_is_refused(encoding: str) -> None:
    headers = {**HTML, "content-encoding": encoding}
    site = web({"acme.com/": httpx.Response(200, headers=headers, stream=Body(b"jobs@acme.com"))})
    with pytest.raises(SiteRefusedError):
        site.find("acme.com")


def test_a_slow_name_lookup_counts_toward_the_time_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.integrations.company_site.MAX_SECONDS", 0.1)
    site = web({"acme.com/": "jobs@acme.com"})

    def slow(host: str) -> list[str]:
        time.sleep(0.5)
        return [PUBLIC]

    started = time.monotonic()
    with (
        httpx.Client(transport=httpx.MockTransport(site.answer)) as client,
        pytest.raises(SiteRefusedError),
    ):
        find_address("acme.com", client, slow)
    assert time.monotonic() - started < 0.4
    assert site.opened == []


def test_each_request_waits_no_longer_than_what_is_left(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.integrations.company_site.MAX_SECONDS", 2)
    waits: list[float] = []

    def answer(request: httpx.Request) -> httpx.Response:
        waits.append(max(request.extensions["timeout"].values()))
        return httpx.Response(200, headers=HTML, stream=Body(b"jobs@acme.com"))

    with httpx.Client(transport=httpx.MockTransport(answer)) as client:
        find_address("acme.com", client, lambda host: [PUBLIC])
    assert 0 < waits[0] <= 2


def test_an_address_on_someone_else_s_part_of_the_domain_is_not_the_company_s() -> None:
    # s3.amazonaws.com is a shared ending: whoever has bob.s3.amazonaws.com is not Amazon.
    text = "jobs@bob.s3.amazonaws.com"
    assert web({"amazonaws.com/": text}).find("amazonaws.com") is None


def test_the_end_of_a_sentence_is_not_part_of_the_address() -> None:
    text = "Write to jobs@acme.com. Or (hr@acme.com), talent@acme.com..."
    assert addresses_in(text) == ["jobs@acme.com", "hr@acme.com", "talent@acme.com"]


def test_a_slow_answer_counts_toward_the_time_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    """Each wait is short enough for httpx, whose limit is per wait, but together they are not."""
    monkeypatch.setattr("app.integrations.company_site.MAX_SECONDS", 0.3)

    def answer(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/careers":
            for _ in range(10):
                time.sleep(0.1)
        page = b'info@acme.com <a href="/careers">Jobs</a>'
        return httpx.Response(200, headers=HTML, stream=Body(page))

    started = time.monotonic()
    with httpx.Client(transport=httpx.MockTransport(answer)) as client:
        found = find_address("acme.com", client, lambda host: [PUBLIC])
    assert time.monotonic() - started < 0.7
    # What was found before the time ran out still counts.
    assert found == SiteAddress("info@acme.com", "https://acme.com/")


@pytest.mark.parametrize("packed", [False, True])
@pytest.mark.parametrize(
    ("before", "after"),
    [
        ("jobs@acme.com", ".evil.com"),
        ("jobs@acme.com<b>", ".evil.com</b>"),
        ("jobs@acme.com<b class='x", "'>.evil.com</b>"),
        ("<b>jobs@acme.com</b>", ".evil.com"),
        ("jobs@acme.com&#4", "6;evil.com"),
        ("<a href='mailto:jobs@acme.com", ".evil.com'>x</a>"),
        ("jobs@acme.com<", "span></span>.evil.com"),
    ],
)
def test_an_address_cut_off_by_the_size_limit_is_not_used(
    before: str, after: str, packed: bool
) -> None:
    start = "<p>info@acme.com</p>"
    page = (start + " " * (MAX_BYTES - len(start + before)) + before + after).encode()
    headers = {**HTML, "content-encoding": "gzip"} if packed else HTML
    body = Body(gzip.compress(page) if packed else page)
    found = web({"acme.com/": httpx.Response(200, headers=headers, stream=body)}).find("acme.com")
    # What came whole before it still counts.
    assert found == SiteAddress("info@acme.com", "https://acme.com/")


def test_a_whole_address_just_before_the_cut_still_counts() -> None:
    end = "jobs@acme.com,unfinished"
    page = (" " * (MAX_BYTES - len(end)) + end + " word").encode()
    site = web({"acme.com/": httpx.Response(200, headers=HTML, stream=Body(page))})
    assert site.find("acme.com") == SiteAddress("jobs@acme.com", "https://acme.com/")
