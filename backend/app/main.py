import asyncio
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from sqlalchemy import text

from app.database import Base, SessionLocal, engine

# Import models so SQLAlchemy can register all tables
from app.models import (
    User,
    StudentProfile,
    Career,
    Recommendation,
    RecommendationFeedback,
    RoadmapStage,
    LearningResource,
    SavedCareer,
    SavedDiscoveryOption,
    ChatMessage,
    VideoResource,
    StudentUpdate,
    StudentUpdateRead,
    LearningCourse,
    LearningPlan,
    LearningState,
    GlobalOccupation,
)

from app.routes import (
    auth_routes,
    profile_routes,
    career_routes,
    career_discovery_routes,
    recommendation_routes,
    resource_routes,
    roadmap_routes,
    chatbot_routes,
    saved_career_routes,
    admin_routes,
    student_update_routes,
    education_admin_routes,
    learning_routes,
    notification_delivery_routes,
    public_home_routes,
)
from app.services.learning_service import purge_expired_provider_metadata, seed_learning_catalog
from app.services.education_updates_service import setup_education_schema
from app.services.education_maintenance import education_maintenance
from app.services.learning_sync import learning_sync_loop, setup_learning_sync_schema
from app.services.notification_delivery import notification_delivery_maintenance, setup_notification_schema

logger = logging.getLogger(__name__)


def maintain_learning_catalog(*, initialize=False):
    with SessionLocal() as db:
        if initialize:
            seed_learning_catalog(db)
        purge_expired_provider_metadata(db)


async def learning_maintenance():
    while True:
        await asyncio.sleep(12 * 60 * 60)
        try:
            await asyncio.to_thread(maintain_learning_catalog)
        except Exception:
            logger.exception("Learning catalog maintenance failed")


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Cloud deployments restore/migrate the database once, outside requests.
    default_auto_create = "false" if os.getenv("VERCEL") == "1" else "true"
    if os.getenv("DATABASE_AUTO_CREATE", default_auto_create).lower() == "true":
        Base.metadata.create_all(bind=engine)
    # Vercel uses the separately migrated schema on every cold start.
    tasks = []
    if os.getenv("VERCEL") != "1":
        apply_startup_schema_patches()
        maintain_learning_catalog(initialize=True)
        tasks = [asyncio.create_task(worker()) for worker in (
            learning_maintenance, learning_sync_loop, education_maintenance, notification_delivery_maintenance,
        )]
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


app = FastAPI(
    title="Career Compass AI API",
    description="FastAPI backend for Career Compass AI",
    version="1.0.0",
    lifespan=lifespan,
)

LOCAL_DEV_ORIGIN_REGEX = (
    r"^http://("
    r"localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|"
    r"10\.\d{1,3}\.\d{1,3}\.\d{1,3}|"
    r"192\.168\.\d{1,3}\.\d{1,3}|"
    r"172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}"
    r"):\d+$"
)


def apply_startup_schema_patches():
    with engine.begin() as connection:
        connection.execute(
            text(
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider "
                "VARCHAR(40) NOT NULL DEFAULT 'unknown'"
            )
        )
        connection.execute(
            text(
                """
                ALTER TABLE student_profiles
                ALTER COLUMN study_preference TYPE TEXT
                """
            )
        )
        connection.execute(
            text(
                """
                ALTER TABLE student_profiles
                ADD COLUMN IF NOT EXISTS country VARCHAR(80)
                """
            )
        )
        connection.execute(
            text(
                "ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS selected_career_id UUID"
            )
        )
        connection.execute(text("ALTER TABLE careers ADD COLUMN IF NOT EXISTS minimum_marks NUMERIC(5,2) DEFAULT 0"))
        connection.execute(text("ALTER TABLE roadmap_stages ADD COLUMN IF NOT EXISTS status BOOLEAN DEFAULT TRUE"))
        StudentUpdate.__table__.create(connection, checkfirst=True)
        StudentUpdateRead.__table__.create(connection, checkfirst=True)
        setup_education_schema(connection)
        setup_notification_schema(connection)
        GlobalOccupation.__table__.create(connection, checkfirst=True)
        connection.execute(text("ALTER TABLE global_occupations ENABLE ROW LEVEL SECURITY"))
        RecommendationFeedback.__table__.create(connection, checkfirst=True)
        SavedDiscoveryOption.__table__.create(connection, checkfirst=True)
        connection.execute(text("ALTER TABLE saved_discovery_options ENABLE ROW LEVEL SECURITY"))
        LearningCourse.__table__.create(connection, checkfirst=True)
        setup_learning_sync_schema(connection)
        LearningState.__table__.create(connection, checkfirst=True)
        LearningPlan.__table__.create(connection, checkfirst=True)
        connection.execute(text(
            "ALTER TABLE learning_student_state "
            "ADD COLUMN IF NOT EXISTS activity_days JSON NOT NULL DEFAULT '[]', "
            "ADD COLUMN IF NOT EXISTS first_completed_at TIMESTAMPTZ, "
            "ADD COLUMN IF NOT EXISTS first_check_passed_at TIMESTAMPTZ, "
            "ADD COLUMN IF NOT EXISTS studio JSON NOT NULL DEFAULT '{}'"
        ))
        connection.execute(text("ALTER TABLE learning_courses ENABLE ROW LEVEL SECURITY"))
        connection.execute(text("ALTER TABLE learning_student_state ENABLE ROW LEVEL SECURITY"))
        connection.execute(text("ALTER TABLE learning_student_plans ENABLE ROW LEVEL SECURITY"))


# CORS setup for React/Vite frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
        "http://localhost:5175",
        "http://127.0.0.1:5175",
    ],
    allow_origin_regex=LOCAL_DEV_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def root():
    if os.getenv("VERCEL") != "1" and FRONTEND_INDEX.is_file():
        return FileResponse(FRONTEND_INDEX)

    return {
        "message": "Career Compass AI backend is running"
    }


@app.get("/health")
def health_check():
    return {
        "status": "ok"
    }


@app.get("/db-test")
def db_test():
    try:
        with engine.connect() as connection:
            result = connection.execute(text("SELECT 1"))
            return {
                "database": "connected",
                "result": result.scalar(),
            }
    except Exception:
        raise HTTPException(status_code=503, detail="Database is unavailable.") from None


# Register API routes
app.include_router(auth_routes.router)
app.include_router(profile_routes.router)
app.include_router(career_routes.router)
app.include_router(career_discovery_routes.router)
app.include_router(recommendation_routes.router)
app.include_router(resource_routes.router)
app.include_router(roadmap_routes.router)
app.include_router(chatbot_routes.router)
app.include_router(saved_career_routes.router)
app.include_router(admin_routes.router)
app.include_router(student_update_routes.router)
app.include_router(education_admin_routes.router)
app.include_router(learning_routes.router)
app.include_router(notification_delivery_routes.router)
app.include_router(public_home_routes.router)


# In production, serve the React build from this same FastAPI origin. This
# keeps browser API requests same-origin and also supports React Router URLs.
FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
FRONTEND_INDEX = FRONTEND_DIST / "index.html"


@app.get("/{full_path:path}", include_in_schema=False)
def serve_frontend(full_path: str):
    if os.getenv("VERCEL") == "1" or not FRONTEND_INDEX.is_file():
        raise HTTPException(status_code=404, detail="Not Found")

    requested_file = (FRONTEND_DIST / full_path).resolve()
    try:
        requested_file.relative_to(FRONTEND_DIST.resolve())
    except ValueError:
        raise HTTPException(status_code=404, detail="Not Found")

    if requested_file.is_file():
        return FileResponse(requested_file)

    # Unknown non-API paths belong to the React SPA; React Router handles them.
    return FileResponse(FRONTEND_INDEX)
