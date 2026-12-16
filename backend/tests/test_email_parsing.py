"""Tests for app.integrations.email_parsing (plain text and links from an email body)."""

from app.integrations.email_parsing import MAX_LINKS, body_text, extract_links, html_to_text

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
