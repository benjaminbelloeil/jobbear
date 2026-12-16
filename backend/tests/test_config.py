"""Settings checks that protect a production deploy (6.10)."""

import pytest
from pydantic import ValidationError

from app.config import Settings


def test_cors_origins_drop_a_trailing_slash() -> None:
    settings = Settings(cors_origins=["https://jobbear.org/", "https://app.jobbear.org"])
    assert settings.cors_origins == ["https://jobbear.org", "https://app.jobbear.org"]


def test_cors_origins_refuse_a_wildcard() -> None:
    with pytest.raises(ValidationError, match="never"):
        Settings(cors_origins=["*"])


def test_cors_origins_read_from_the_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CORS_ORIGINS", '["https://jobbear.org/"]')
    assert Settings().cors_origins == ["https://jobbear.org"]
