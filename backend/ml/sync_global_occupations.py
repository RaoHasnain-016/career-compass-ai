"""Import the official English ESCO v1.2.1 classification. Writes require --apply."""

import argparse
from collections import defaultdict
import csv
from hashlib import sha256
from io import BytesIO, TextIOWrapper
from pathlib import Path
from uuid import UUID
from zipfile import ZipFile

import httpx


URL = "https://ec.europa.eu/esco/download/ESCO%20dataset%20-%20v1.2.1%20-%20classification%20-%20en%20-%20csv.zip"
ARCHIVE_SHA256 = "f9761b0b52be1828b38a3e5e0ae59a93a7b0ce358bc800f52f57a8b002adeb3e"


def csv_rows(archive, name):
    with archive.open(name) as data, TextIOWrapper(data, encoding="utf-8-sig", newline="") as stream:
        yield from csv.DictReader(stream)


def read_catalog(data):
    if sha256(data).hexdigest() != ARCHIVE_SHA256:
        raise ValueError("The downloaded archive differs from the reviewed ESCO v1.2.1 release.")
    with ZipFile(BytesIO(data)) as archive:
        groups = {r["code"]: r["preferredLabel"] for r in csv_rows(archive, "ISCOGroups_en.csv")}
        skills = defaultdict(lambda: defaultdict(list))
        for r in csv_rows(archive, "occupationSkillRelations_en.csv"):
            skills[r["occupationUri"]][r["relationType"]].append(r["skillLabel"])
        for r in csv_rows(archive, "occupations_en.csv"):
            if r["status"] != "released":
                continue
            uri = r["conceptUri"]
            links = skills[uri]
            yield dict(
                occupation_id="esco_" + str(UUID(uri.rsplit("/", 1)[-1])), source_uri=uri,
                title=r["preferredLabel"], description=r["description"], field=groups[r["iscoGroup"]],
                isco_code=r["iscoGroup"], aliases=r["altLabels"].splitlines(),
                skills=list(dict.fromkeys(links["essential"] + links["optional"])),
                source_id="esco", source_version="1.2.1", active=True,
            )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, help="Use an already downloaded copy of the official archive")
    parser.add_argument("--apply", action="store_true", help="Write to the configured application database")
    args = parser.parse_args()
    if args.archive:
        data = args.archive.read_bytes()
    else:
        response = httpx.get(URL, timeout=120, follow_redirects=True)
        response.raise_for_status()
        data = response.content
    by_id = {}
    for row in read_catalog(data):
        previous = by_id.setdefault(row["occupation_id"], row)
        if previous != row:
            raise ValueError(f"Conflicting records for {row['source_uri']}")
    records = list(by_id.values())
    print(f"Validated ESCO 1.2.1: {len(records)} occupations.")
    if args.apply:
        from sqlalchemy.dialects.postgresql import insert
        from app.database import SessionLocal
        from app.models.global_occupation_model import GlobalOccupation

        with SessionLocal() as db:
            for offset in range(0, len(records), 100):
                stmt = insert(GlobalOccupation).values(records[offset:offset + 100])
                db.execute(stmt.on_conflict_do_update(
                    index_elements=["occupation_id"],
                    set_={k: getattr(stmt.excluded, k) for k in records[0] if k != "occupation_id"},
                ))
            db.commit()
        print(f"Imported {len(records)} occupations.")


if __name__ == "__main__":
    main()

