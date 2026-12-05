"""Seed the catalog and purge expired provider metadata using a migrated database."""

from argparse import ArgumentParser

from app.database import SessionLocal
from app.services.learning_service import purge_expired_provider_metadata, seed_learning_catalog
from app.services.learning_sync import run_due_learning_sync


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--sync", action="store_true", help="Also process scheduled publisher refreshes.")
    args = parser.parse_args()
    with SessionLocal() as session:
        seed_learning_catalog(session)
        expired = purge_expired_provider_metadata(session)
    if args.sync:
        run_due_learning_sync()
    print(f"Learning catalog maintenance complete. Expired provider snapshots cleared: {expired}.")
