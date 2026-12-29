"""Finding an address on a company's website, without opening anything but public websites."""

import httpx
import pytest

from app.integrations.company_site import (
    SiteAddress,
    SiteRefusedError,
    addresses_in,
    find_address,
    site_host,
)

PUBLIC = "93.184.215.14"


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
        return httpx.Response(200, html=page) if page is not None else httpx.Response(404)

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
