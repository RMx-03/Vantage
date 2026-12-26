from datetime import UTC, datetime

import pytest

from app.core.config import settings
from app.domain.errors import VantageError
from app.providers.news_common import build_item, build_snapshot
from app.services.email.sender import EmailDeliveryError, EmailMessage
from scripts import check_news_sources as script

REFUSED = VantageError(
    code="NEWS_PROVIDER_FAILED",
    safe_message="News provider refused the configured credentials.",
)


class Source:
    """A news source; `answers` maps a company to its article count or an error."""

    def __init__(self, answers=None, default=1):
        self.answers = answers or {}
        self.default = default
        self.calls = 0

    def fetch_company_news(self, symbol, cutoff, retrieved_at, lookback_days, limit):
        self.calls += 1
        answer = self.answers.get(symbol, self.default)
        if isinstance(answer, Exception):
            raise answer
        items = [
            build_item(
                provider="fake",
                raw_id=n,
                publisher="Wire",
                title="Secret headline",
                summary=None,
                url=None,
                event_time=datetime.now(UTC).replace(microsecond=0),
                symbols=[symbol],
                retrieved_at=retrieved_at,
            )
            for n in range(answer)
        ]
        return build_snapshot(
            provider="fake",
            symbol=symbol,
            items=items,
            cutoff=cutoff,
            retrieved_at=retrieved_at,
            lookback_days=lookback_days,
            limit=limit,
        )


@pytest.fixture
def world(monkeypatch):
    """Two working sources, email set up, and no real waiting."""

    class World:
        sources = {"alpaca": Source(), "finnhub": Source()}
        sent: list[EmailMessage] = []
        pauses: list[float] = []
        on_pause = staticmethod(lambda: None)

        def build(self, role, name, _settings):
            assert role == "news"
            return self.sources[name]

        def send(self, message):
            self.sent.append(message)

        def sleep(self, seconds):
            self.pauses.append(seconds)
            self.on_pause()

    w = World()
    w.sources, w.sent, w.pauses = dict(World.sources), [], []
    monkeypatch.setattr(settings, "NEWS_PROVIDERS", ["alpaca", "finnhub"])
    monkeypatch.setattr(settings, "EMAIL_PROVIDER", "smtp")
    monkeypatch.setattr(settings, "ALERT_EMAIL", "owner@example.com")
    monkeypatch.setattr(script, "default_registry", lambda: w)
    monkeypatch.setattr(script, "get_email_sender", lambda: w)
    monkeypatch.setattr(script.time, "sleep", w.sleep)
    return w


def test_working_sources_send_nothing(world, capsys):
    script.main([])

    assert world.sent == []
    assert world.pauses == []
    assert "alpaca: works" in capsys.readouterr().out


@pytest.mark.parametrize(
    ("source", "reason"),
    [
        (Source(default=0), "It answered, but with no articles."),
        (Source(default=REFUSED), "refused the configured credentials"),
        (Source(default=KeyError("token=abc")), "KeyError"),
        (None, "It has no usable key."),
    ],
)
def test_a_source_that_is_down_sends_one_email(world, source, reason):
    world.sources["finnhub"] = source

    with pytest.raises(SystemExit) as stop:
        script.main([])

    assert stop.value.code == 1
    [email] = world.sent
    assert email.to == "owner@example.com"
    assert "finnhub" in email.subject and "alpaca" not in email.subject
    assert reason in email.text
    assert "Secret headline" not in email.text and "token=abc" not in email.text


def test_two_sources_down_share_one_email(world):
    world.sources = {"alpaca": Source(default=0), "finnhub": Source(default=REFUSED)}

    with pytest.raises(SystemExit):
        script.main([])

    [email] = world.sent
    assert "alpaca" in email.text and "finnhub" in email.text


def test_one_company_without_news_is_not_a_fault(world):
    world.sources["alpaca"] = Source({"AAPL": 0, "MSFT": REFUSED})

    script.main([])

    assert world.sent == []


def test_a_brief_fault_is_asked_again_and_sends_nothing(world):
    world.sources["finnhub"] = Source(default=REFUSED)
    world.on_pause = lambda: world.sources.update(finnhub=Source())

    script.main([])

    assert world.pauses == [60]
    assert world.sent == []


@pytest.mark.parametrize(
    ("name", "value"), [("ALERT_EMAIL", ""), ("EMAIL_PROVIDER", "noop")]
)
def test_missing_email_settings_are_an_error_even_when_all_is_well(
    world, monkeypatch, name, value
):
    monkeypatch.setattr(settings, name, value)

    with pytest.raises(SystemExit) as stop:
        script.main([])

    assert "ALERT_EMAIL" in str(stop.value.code)
    assert "owner@example.com" not in str(stop.value.code)


def test_a_failed_delivery_is_an_error(world, monkeypatch):
    def refuse(_message):
        raise EmailDeliveryError("Email provider refused the credentials.")

    monkeypatch.setattr(world, "send", refuse)

    with pytest.raises(SystemExit) as stop:
        script.main(["--test"])

    assert "refused the credentials" in str(stop.value.code)


def test_the_test_option_sends_an_email_without_asking_the_sources(world, capsys):
    script.main(["--test"])

    [email] = world.sent
    assert "test" in email.subject.lower()
    assert all(source.calls == 0 for source in world.sources.values())
    assert "owner@example.com" not in capsys.readouterr().out
