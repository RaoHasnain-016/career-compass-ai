"""Exercise the migrated app on an explicitly prepared, disposable PostgreSQL cluster."""
import os
from pathlib import Path
import re
from statistics import median, quantiles
from time import perf_counter
from unittest.mock import patch
from uuid import UUID, uuid4

import firebase_admin
from fastapi.testclient import TestClient
from sqlalchemy import text


def verify_legacy_activity_days_upgrade(engine):
    migration = Path(__file__).resolve().parents[2] / "database/migrations/20261203_learning_hub.sql"
    upgrade = re.search(
        r"ALTER TABLE learning_student_state\s+ADD COLUMN IF NOT EXISTS activity_days[^;]+;",
        migration.read_text(encoding="utf-8"),
    ).group()
    with engine.connect() as connection:
        connection.execute(text(
            "CREATE TEMP TABLE learning_student_state (saved BOOLEAN, completed_lesson_ids JSON)"
        ))
        connection.execute(text(
            """INSERT INTO learning_student_state VALUES (TRUE, '["lesson-1"]')"""
        ))
        for _ in range(2):
            connection.execute(text(upgrade))
        assert connection.execute(text(
            "SELECT saved, completed_lesson_ids, activity_days FROM learning_student_state"
        )).one() == (True, ["lesson-1"], [])
        connection.rollback()


def verify_legacy_studio_upgrade(engine):
    migration = Path(__file__).resolve().parents[2] / "database/migrations/20261203_learning_studio.sql"
    upgrade = re.search(r"ALTER TABLE learning_student_state[^;]+;", migration.read_text(encoding="utf-8")).group()
    with engine.connect() as connection:
        connection.execute(text(
            "CREATE TEMP TABLE learning_student_state (saved BOOLEAN, completed_lesson_ids JSON)"
        ))
        connection.execute(text(
            """INSERT INTO learning_student_state VALUES (TRUE, '["lesson-1"]')"""
        ))
        for _ in range(2):
            connection.execute(text(upgrade))
        assert connection.execute(text(
            "SELECT saved, completed_lesson_ids, studio, first_completed_at, first_check_passed_at "
            "FROM learning_student_state"
        )).one() == (True, ["lesson-1"], {}, None, None)
        connection.rollback()


def main():
    # This dedicated test listener is created by the documented QA procedure.
    os.environ.update(
        DATABASE_URL="postgresql://learning_qa@127.0.0.1:55693/postgres",
        DATABASE_AUTO_CREATE="true",
        PYTHON_DOTENV_DISABLED="1",
        YOUTUBE_API_KEY="",
        VERCEL="0",
    )
    with patch.dict(firebase_admin._apps, {"[DEFAULT]": object()}):
        from app.database import SessionLocal, engine
        from app.main import app
        from app.models.career_model import Career
        from app.models.profile_model import StudentProfile
        from app.models.roadmap_model import RoadmapStage
        from app.models.user_model import User
        from app.utils.auth_dependency import get_current_firebase_user

    verify_legacy_activity_days_upgrade(engine)
    verify_legacy_studio_upgrade(engine)

    suffix = uuid4().hex[:10]
    active = {"uid": f"learning-qa-a-{suffix}"}
    app.dependency_overrides[get_current_firebase_user] = lambda: active.copy()
    with TestClient(app) as client:
        with SessionLocal() as db:
            learners = [
                User(firebase_uid=f"learning-qa-{key}-{suffix}", full_name="Synthetic learner",
                     email=f"qa-{key}-{suffix}@example.org", role="student", status="active")
                for key in ("a", "b")
            ]
            career = Career(title="Synthetic software role", field="Technology", overview="QA fixture",
                            required_education="Undergraduate", required_skills=["python"])
            db.add_all([*learners, career])
            db.flush()
            career_id = str(career.career_id)
            db.add_all([
                StudentProfile(user_id=learners[0].user_id, academic_level="Bachelor",
                               favorite_subjects=["Programming"], selected_career_id=career.career_id),
                RoadmapStage(career_id=career.career_id, stage_order=1, title="Write your first Python program",
                             description="QA fixture", required_skills=["python"]),
            ])
            db.commit()
        hub = client.get("/learning/hub")
        assert hub.status_code == 200 and hub.json()["stats"]["started"] == 0
        assert hub.json()["learner_context"]["career_goal"] == "Synthetic software role"
        assert "python" in {row["skill"] for row in hub.json()["skill_gap_courses"]}
        with SessionLocal() as db:
            profile = db.query(StudentProfile).filter_by(selected_career_id=UUID(career_id)).one()
            profile.skills = ["python"]
            db.commit()
        refreshed = client.get("/learning/hub").json()
        assert "python" not in {row["skill"] for row in refreshed["skill_gap_courses"]}
        url = "/learning/courses/harvard-cs50p-lecture-playlist"
        course = client.get(url).json()
        assert len(course["lessons"]) == 10 and course["lessons"][0]["id"] == "lecture-0"
        lesson = course["lessons"][0]["id"]
        opened = client.put(url + "/state", json={"action": "open", "lesson_id": lesson, "saved": True})
        assert opened.status_code == 200 and opened.json()["progress"]["percentage"] == 0
        checked = client.put(url + "/state", json={"action": "complete", "lesson_id": lesson})
        assert checked.status_code == 200 and checked.json()["progress"]["percentage"] == 10
        assert client.get("/learning/admin/courses").status_code == 403
        reply = client.post("/chatbot/ask", json={
            "message": "Why should I start this course?", "learning_course_id": course["id"],
        }).json()
        assert reply["reply_mode"] == "learning_guidance" and "1 of 10 lessons" in reply["response"]
        plan_response = client.put("/learning/planner", json={
            "career_id": career_id, "weekly_minutes": 120, "weekly_target": 2, "study_days": [2, 6],
        })
        assert plan_response.status_code == 200, plan_response.text
        plan = plan_response.json()["plan"]
        assert plan["career_id"] == career_id and plan["total_tasks"] > 0
        assert plan["study_days"] == [2, 6]
        assert plan["weeks"][0]["objective"] == "Write your first Python program"
        task = plan["weeks"][0]["tasks"][0]
        moved = client.put("/learning/planner/reschedule", json={
            "course_id": task["course_id"], "lesson_id": task["lesson_id"], "week_number": 1, "study_day": 6,
        })
        assert moved.status_code == 200, moved.text
        saved_task = next(item for item in moved.json()["plan"]["weeks"][0]["tasks"] if
                          (item["course_id"], item["lesson_id"]) == (task["course_id"], task["lesson_id"]))
        assert saved_task["scheduled_day"] == 6
        note = client.put(f"{url}/notes", json={"lesson_id": lesson, "text": "Synthetic private note"})
        assert note.status_code == 200 and note.json()["notes"][lesson] == "Synthetic private note"
        project_url = "/learning/courses/career-compass-web-project"
        project = client.put(f"{project_url}/project", json={
            "summary": "Synthetic QA project", "reflection": "Synthetic QA reflection",
        })
        assert project.status_code == 200 and project.json()["project"]["status"] == "submitted"
        for task in client.get(project_url).json()["lessons"]:
            checked = client.put(f"{project_url}/state", json={"action": "complete", "lesson_id": task["id"]})
            assert checked.status_code == 200, checked.text
        listed = client.put(f"{project_url}/portfolio", json={"listed": True})
        assert listed.status_code == 200 and listed.json()["project"]["status"] == "completed"
        portfolio = client.get("/learning/portfolio")
        assert portfolio.status_code == 200 and portfolio.json()["projects"][0]["id"] == "career-compass-web-project"
        active["uid"] = f"learning-qa-b-{suffix}"
        assert client.get(url).json()["progress"]["percentage"] == 0
        assert client.get(f"{url}/studio").json()["notes"] == {}
        assert client.get("/learning/planner").json()["plan"] is None
        assert client.get("/learning/portfolio").json() == {"projects": []}

        for endpoint in ("/learning/hub", "/learning/catalog?q=python", url):
            samples = []
            for attempt in range(23):
                started = perf_counter()
                response = client.get(endpoint)
                elapsed = (perf_counter() - started) * 1000
                assert response.status_code == 200
                if attempt >= 3:
                    samples.append(elapsed)
            p95 = quantiles(samples, n=20, method="inclusive")[-1]
            print(f"{endpoint} (local TestClient, 20 samples, 3 warmup): median={median(samples):.2f}ms p95={p95:.2f}ms")

    with engine.begin() as connection:
        names = connection.execute(text(
            "SELECT relname FROM pg_class WHERE relrowsecurity "
            "AND relname IN ('learning_courses','learning_student_state','learning_student_plans')"
        )).scalars().all()
        assert set(names) == {"learning_courses", "learning_student_state", "learning_student_plans"}
        role = "learning_untrusted_" + suffix
        connection.execute(text(f"CREATE ROLE {role}"))
        connection.execute(text(f"GRANT SELECT ON learning_courses, learning_student_state, learning_student_plans TO {role}"))
        connection.execute(text(f"SET LOCAL ROLE {role}"))
        for table in ("learning_courses", "learning_student_state", "learning_student_plans"):
            assert connection.scalar(text(f"SELECT COUNT(*) FROM {table}")) == 0
        connection.rollback()
    print("PostgreSQL smoke passed: RLS denial, explicit lesson progress, refreshed profile gaps, study days, private portfolio and notes, role checks, grounded chat.")


if __name__ == "__main__":
    main()
