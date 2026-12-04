"""Seed the catalog and purge expired provider metadata using a migrated database."""

from app.database import SessionLocal
from app.services.learning_service import purge_expired_provider_metadata, seed_learning_catalog


if __name__ == "__main__":
    with SessionLocal() as session:
        seed_learning_catalog(session)
        expired = purge_expired_provider_metadata(session)
    print(f"Learning catalog maintenance complete. Expired provider snapshots cleared: {expired}.")
