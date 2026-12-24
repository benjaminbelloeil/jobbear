"""The reminder sent before an automatic renewal is charged: subject, plain text and HTML.

A pure function on the same layout as the sign-in emails (sign_in_email.py), so it can be
checked without sending anything. It says what will be charged, when, and how to stop it:
Mexican consumer law asks for that at least five days ahead, and it's fair everywhere.

The date is written out ("January 3, 2027"), never "in 7 days": an email can be read late,
and a retry must have exactly the same content (mailer sends it with an idempotency key).
"""

from datetime import UTC, datetime
from html import escape

from app.integrations.sign_in_email import SignInEmail, _render, _small

# Polar's "location based" tax setting: the price already includes tax everywhere except in
# these three countries, where it is added on top. We don't know where the buyer lives, so say both.
TAX_NOTE = " (plus tax in the US, Canada and India)"


def _money(amount: int, currency: str) -> str:
    """1200, "usd" -> "12.00 USD". The code, not a symbol: "$" is also the Mexican peso."""
    return f"{amount / 100:,.2f} {currency.upper()}"


def build_renewal_reminder_email(
    *, days: int, amount: int, currency: str, charge_at: datetime, manage_url: str, app_url: str
) -> SignInEmail:
    """The reminder for one coming charge. `manage_url` is where it can be cancelled."""
    app_url = app_url.rstrip("/")
    when = charge_at.astimezone(UTC)
    date = f"{when:%B} {when.day}, {when.year}"
    price = _money(amount, currency)
    # Only buyers in Mexico pay in pesos, and there the tax is already in the price.
    if currency.lower() != "mxn":
        price += TAX_NOTE
    subject = f"Your JobBear pass renews on {date}"
    # With the time: in Mexico, 02:00 UTC is still the evening before, so a bare date could
    # tell someone they have a day more to cancel than they do.
    charge = f"On {date} at {when:%H:%M} UTC, Polar will charge your card {price}."
    adds = f"That adds {days} days to your pass, after the ones you have."
    cancel = "Don't want it? Cancel before then and you won't be charged. It's free to cancel,"
    cancel += " and you keep the days you've already paid for."
    text = (
        f"{subject}\n\n{charge}\n{adds}\n\n{cancel}\n\n"
        f"Manage or cancel automatic renewal:\n{manage_url}\n\n"
        "You get this email because automatic renewal is on for your account.\n\n"
        "-- \nJobBear, the job application tracker\n"
    )
    details = "\n".join(
        [
            _small(escape(cancel, quote=False), 28),
            _small("You get this email because automatic renewal is on for your account.", 8),
        ]
    )
    html = _render(
        subject=subject,
        preheader=f"{price}. You can cancel before then.",
        heading="Your pass renews soon",
        intro=f"{charge} {adds}",
        href=manage_url,
        button_label="Manage or cancel renewal",
        button_width=260,
        details=details,
        app_url=app_url,
    )
    return SignInEmail(subject=subject, text=text, html=html)
