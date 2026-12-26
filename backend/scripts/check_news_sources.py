"""Email the owner when a news source has stopped working.

A source that answers without an error but with no articles looks fine in the logs, and
research runs still read "fresh" while another source works. This asks each configured
source for the news of three large companies, which always have some, and sends one email
naming every source that has none. Run it from the backend root, daily with Heroku
Scheduler:

    python -m scripts.check_news_sources

ALERT_EMAIL is the address to tell. `--test` sends a test email and asks no source.
"""

import argparse
import sys
import time
from collections.abc import Iterable, Sequence
from datetime import UTC, datetime

from app.core.config import settings
from app.domain.errors import VantageError
from app.providers.contracts import NewsProvider
from app.providers.registry import default_registry
from app.services.email import EmailDeliveryError, EmailMessage, get_email_sender

COMPANIES = ("AAPL", "MSFT", "NVDA")
LOOKBACK_DAYS = 3
SECOND_TRY_AFTER_SECONDS = 60


def problem(name: str) -> str | None:
    """Why this source gives no news, or None when it gives some."""
    source: NewsProvider | None = default_registry().build("news", name, settings)  # type: ignore[assignment]
    if source is None:
        return "It has no usable key."
    reason = "It answered, but with no articles."
    for symbol in COMPANIES:
        now = datetime.now(UTC)
        try:
            if source.fetch_company_news(symbol, now, now, LOOKBACK_DAYS, 1).items:
                return None
        except VantageError as err:
            reason = err.safe_message
        except Exception as err:  # a changed answer can break the reader in any way
            reason = f"Its answer could not be read ({type(err).__name__})."
    return reason


def problems(names: Iterable[str]) -> dict[str, str]:
    return {name: why for name in names if (why := problem(name))}


def message(down: dict[str, str]) -> EmailMessage:
    if not down:
        return EmailMessage(
            to=settings.ALERT_EMAIL,
            subject="Vantage: test of the news-source alert",
            text="This is a test. Alerts about news sources reach this address.\n",
        )
    lines = "\n".join(f"- {name}: {why}" for name, why in down.items())
    return EmailMessage(
        to=settings.ALERT_EMAIL,
        subject=f"Vantage: no news from {', '.join(down)}",
        text=(
            f"These news sources gave no articles for {', '.join(COMPANIES)} from the "
            f"last {LOOKBACK_DAYS} days, twice in a row:\n\n{lines}\n\n"
            "New research runs are missing their news. This email repeats after each "
            "check until the source works again.\n"
        ),
    )


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Email when a news source is down.")
    parser.add_argument("--test", action="store_true", help="only send a test email")
    test = parser.parse_args(argv).test

    down: dict[str, str] = {}
    if not test:
        down = problems(settings.NEWS_PROVIDERS)
        if down:
            time.sleep(SECOND_TRY_AFTER_SECONDS)
            down = problems(down)
        for name in settings.NEWS_PROVIDERS:
            print(f"{name}: {down.get(name, 'works')}")

    if not settings.ALERT_EMAIL or settings.EMAIL_PROVIDER.strip().lower() == "noop":
        sys.exit("No alert can be sent: set ALERT_EMAIL and EMAIL_PROVIDER.")
    if not down and not test:
        return
    try:
        get_email_sender().send(message(down))
    except EmailDeliveryError as err:
        sys.exit(f"The alert was not sent: {err}")
    print("Email sent.")
    if down:
        sys.exit(1)


if __name__ == "__main__":
    main()
