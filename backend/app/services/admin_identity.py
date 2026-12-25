"""Trusted administrator email identities for Firebase account synchronization."""

import os


DEFAULT_ADMIN_EMAILS = frozenset({"hasnain@trenoxalabs.com"})


def configured_admin_emails() -> set[str]:
    configured = {
        value.strip().casefold()
        for value in os.getenv("ADMIN_EMAILS", "").split(",")
        if value.strip()
    }
    return set(DEFAULT_ADMIN_EMAILS) | configured


def is_allowlisted_admin(email: str | None, email_verified: bool) -> bool:
    return bool(email_verified and email and email.casefold() in configured_admin_emails())
