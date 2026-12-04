"""Check stored recommendation visibility against an isolated SQLite fixture."""

from unittest import TestCase
from unittest.mock import patch
from uuid import UUID

import firebase_admin
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

with (
    patch.dict("os.environ", {"DATABASE_URL": "sqlite+pysqlite:///:memory:"}),
    patch("dotenv.load_dotenv"),
    patch.dict(firebase_admin._apps, {"[DEFAULT]": object()}),
):
    from app.routes.recommendation_routes import list_active_recommendations


class ActiveRecommendationTests(TestCase):
    def test_latest_owned_active_recommendations_win_and_score_ties_are_stable(self):
        engine = create_engine("sqlite+pysqlite:///:memory:")
        self.addCleanup(engine.dispose)
        user, another = UUID(int=1), UUID(int=2)
        first, second, archived = UUID(int=3), UUID(int=4), UUID(int=5)

        with engine.begin() as connection:
            # These fixtures leave PostgreSQL array columns null, since only
            # identity, status, timestamps and aggregate scores are relevant.
            connection.exec_driver_sql("""
                CREATE TABLE careers (
                    career_id CHAR(32) PRIMARY KEY, title TEXT, field TEXT,
                    overview TEXT, required_education TEXT, required_skills TEXT,
                    required_subjects TEXT, related_interests TEXT, minimum_marks NUMERIC,
                    future_scope TEXT, difficulty_level TEXT, status BOOLEAN
                )
            """)
            connection.exec_driver_sql("""
                CREATE TABLE recommendations (
                    recommendation_id CHAR(32) PRIMARY KEY, user_id CHAR(32), career_id CHAR(32),
                    match_score NUMERIC, confidence_level TEXT, eligibility_status TEXT,
                    matched_interests TEXT, matched_skills TEXT, matched_subjects TEXT,
                    missing_skills TEXT, missing_subjects TEXT, explanation TEXT,
                    improvement_advice TEXT, created_at DATETIME
                )
            """)
            connection.exec_driver_sql(
                "INSERT INTO careers (career_id, title, status) VALUES (?, ?, ?)",
                [(first.hex, "First tie", True), (second.hex, "Second tie", True), (archived.hex, "Archived", False)],
            )
            entries = [
                (user, first, 90, "2026-11-01 12:00:00"),
                (user, second, 65, "2026-11-02 12:00:00"),
                (user, first, 65, "2026-11-03 12:00:00"),
                (user, archived, 100, "2026-11-04 12:00:00"),
                (another, second, 98, "2026-11-05 12:00:00"),
            ]
            connection.exec_driver_sql(
                "INSERT INTO recommendations (recommendation_id, user_id, career_id, match_score, created_at) VALUES (?, ?, ?, ?, ?)",
                [(UUID(int=10 + index).hex, owner.hex, career.hex, score, created_at)
                 for index, (owner, career, score, created_at) in enumerate(entries)],
            )

        with Session(engine) as session:
            rows = list_active_recommendations(session, user)
        self.assertEqual([(row.career_id, row.match_score, row.career.title) for row in rows], [
            (first, 65, "First tie"),
            (second, 65, "Second tie"),
        ])
