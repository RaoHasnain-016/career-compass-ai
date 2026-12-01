"""Check the bundled marketplace catalog without a database or network."""

from collections import Counter
import json
from pathlib import Path
import unittest
from urllib.parse import urlparse


CATALOG_PATH = Path(__file__).resolve().parents[1] / "ml" / "data" / "marketplace_pathways.json"
SUPPORTED_STAGES = {"school", "senior_secondary", "diploma", "undergraduate", "postgraduate", "exploring"}
LOCAL_MARKETS = {"PK", "IN", "AU", "US", "GB", "CA"}


class MarketplaceCatalogTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
        cls.pathways = cls.catalog["pathways"]

    def test_catalog_covers_each_stage_and_multiple_fields(self):
        stages = Counter(stage for item in self.pathways for stage in item["stages"])
        self.assertEqual(set(stages), SUPPORTED_STAGES)
        self.assertGreaterEqual(len(self.pathways), 75)
        for stage in SUPPORTED_STAGES - {"exploring"}:
            with self.subTest(stage=stage):
                self.assertGreaterEqual(stages[stage], 10)
                self.assertGreaterEqual(len({item["field"] for item in self.pathways if stage in item["stages"]}), 7)

    def test_entry_rows_are_next_step_pathways(self):
        entry_stages = {"school", "senior_secondary", "exploring"}
        for item in self.pathways:
            if entry_stages.intersection(item["stages"]):
                with self.subTest(pathway=item["id"]):
                    self.assertEqual(item["kind"], "pathway")
                    self.assertFalse({"undergraduate", "postgraduate"}.intersection(item["stages"]))
        pakistan_school = {
            item["id"] for item in self.pathways if "PK" in item["countries"] and "school" in item["stages"]
        }
        self.assertTrue({"school-intermediate-pk", "school-dae-exploration", "school-matric-tech"} <= pakistan_school)

    def test_pakistan_school_options_cover_distinct_next_steps(self):
        localized = {
            item["id"]: item for item in self.pathways
            if item["countries"] == ["PK"] and item["stages"] == ["school"]
        }
        groups = {
            "Intermediate": {
                "school-fsc-pre-engineering-pk", "school-fsc-pre-medical-pk", "school-ics-pk",
                "school-icom-pk", "school-fa-humanities-pk", "school-fa-fine-arts-pk", "school-general-science-pk",
            },
            "Technical Intermediate": {"school-inter-tech-pk", "school-allied-health-hssc-pk"},
            "Diploma": {"school-dae-exploration"},
            "Short course": {"school-office-skills-pk", "school-graphic-media-certificate-pk"},
            "Vocational training": {"school-culinary-certificate-pk", "school-applied-electrical-pk"},
            "Portfolio project": {"school-digital-business-project-pk"},
        }
        for route_type, ids in groups.items():
            for pathway_id in ids:
                with self.subTest(pathway=pathway_id):
                    self.assertEqual(localized[pathway_id]["route_type"], route_type)
                    self.assertTrue(localized[pathway_id]["considerations"])

    def test_items_have_unique_ids_and_complete_matching_metadata(self):
        self.assertEqual(len(self.pathways), len({item["id"] for item in self.pathways}))
        local_markets = set()
        for item in self.pathways:
            with self.subTest(pathway=item["id"]):
                self.assertRegex(item["id"], r"^[a-z0-9]+(?:-[a-z0-9]+)+$")
                self.assertIn(item["kind"], {"occupation", "pathway"})
                for field in ("title", "field", "description", "education_requirement"):
                    self.assertTrue(item[field].strip(), field)
                for field in ("subjects", "skills", "interests", "next_steps"):
                    self.assertGreaterEqual(len(item[field]), 2, field)
                    self.assertTrue(all(value.strip() for value in item[field]), field)
                if "route_type" in item:
                    self.assertTrue(item["route_type"].strip())
                if "considerations" in item:
                    self.assertIsInstance(item["considerations"], list)
                    self.assertGreaterEqual(len(item["considerations"]), 1)
                    self.assertLessEqual(len(item["considerations"]), 2)
                    self.assertTrue(all(value.strip() for value in item["considerations"]))
                countries = set(item["countries"])
                self.assertTrue(countries == {"global"} or (countries and countries <= LOCAL_MARKETS))
                local_markets.update(countries - {"global"})

                reference = self.catalog["sources"][item["source"]]
                url = urlparse(reference["url"])
                self.assertEqual(url.scheme, "https")
                self.assertTrue(url.netloc)
                self.assertTrue(reference["title"].strip())
                self.assertTrue(reference["scope"].strip())
        self.assertEqual(local_markets, LOCAL_MARKETS)
