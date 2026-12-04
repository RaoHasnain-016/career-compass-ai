# Phase 3 workspace and learning

## Technical audit

The web app uses React, Vite, React Router, page-level React state and shared Inter styles. Students and administrators already have separate layouts and route guards. Firebase handles client sign-in and the FastAPI dependency verifies Firebase tokens. SQLAlchemy and PostgreSQL own profile, learning and notification records. EC2 and RDS host the live Phase 2 release. The changes below target the existing application.

| Capability | Existing implementation | Phase 3 use |
| --- | --- | --- |
| Career matches, skill gaps and roadmap | `recommendation_routes.py`, existing career scoring, learning-resource gap calculation, and roadmap services | Read career evidence for learning. Retain score weights, skill-gap logic, roadmap generation, and existing profile completion. |
| Learning recommendations and catalog | `learning_service.py`, `learning_routes.py`, `LearningCourse`, `LearningState` | Add profile context, explainable evidence, readiness checks and skill-specific learning using published catalog records. |
| Course details and player | `LearningCourse.jsx` and provider flags in ordered lessons | Reuse authorized provider links, private notes and explicit lesson completion. Add playback position where the player can report it. |
| Planning, practice and projects | `LearningPlan`, studio state in `LearningState`, and server-authored checks | Reuse the plan and studio state for study days, rescheduling, practice history, reflection and portfolio selection. |
| Education updates and notifications | `student_update_routes.py`, official feed adapters, `StudentUpdate`, `StudentUpdateRead`, and the student inbox | Extend official source verification and student relevance. Add archive, preferences and verified deadline reminders without replacing the inbox. |
| Assistant | `chatbot_routes.py`, native model configuration, saved conversations, grounded catalog replies | Add scoped lesson and education evidence for explicit actions. Retain the existing model and fallback behavior. |
| Artwork, user interface and discovery | `StudentLayout`, `LearningArtwork`, curated WebP covers, filterable catalog and career discovery | Reuse the artwork library and shared styling. Add an actual combined search and improve dashboard, Hub and Studio hierarchy. |

Applying a migration or testing a feature locally does not publish it. The Phase 3 work uses synthetic fixtures and keeps the existing AWS and Firebase configuration.

## Student and admin workflows

| Screen | Implemented workflow | Main source |
| --- | --- | --- |
| Dashboard, profile, careers, and roadmap | Shared workspace navigation with breadcrumbs and a keyboard-accessible search action. The dashboard separates saved profile completeness, career match, recorded skill coverage, device-local roadmap checks, actual learning completion, and scored practice. | `frontend/src/layouts/StudentLayout.jsx`, `frontend/src/pages/Dashboard.jsx`, `frontend/src/components/DashboardLearning.jsx` |
| Learning Hub and saved learning | Learner context and paginated discovery. Recommendation reasons name matched skills, gaps, career fields, academic suitability, and prerequisites when recorded. Students can save, dismiss, and resume learning. | `frontend/src/pages/LearningHub.jsx`, `frontend/src/components/LearningRail.jsx`, `frontend/src/components/LearningCollections.jsx` |
| Course, playlist, video, learning path, and article reader | Ordered published lessons, optional editorial continuations, media playback or authorized external viewing, explicit completion, private notes, and versioned knowledge checks. Article headings show publication and reading time when the provider supplies them. | `frontend/src/pages/LearningCourse.jsx`, `frontend/src/components/LearningVideoPlayer.jsx`, `frontend/src/components/LearningStudioTools.jsx` |
| Planner and Project Lab | Weekly time budget and study-day selection, rescheduling of unfinished planned lessons, project evidence and reflection, and a private portfolio for completed projects. Self-reported submissions stay labelled as such. | `frontend/src/pages/LearningPlanner.jsx`, `frontend/src/pages/ProjectLab.jsx` |
| Education Updates and Notifications | Real verified matches, source and deadline details, saved opportunities, preferences, read markers, category filters, archive and restoration. The inbox includes personalized learning and skill-gap matches, newly published lessons in started courses, learning completions, and checked roadmap milestones. Reminder settings use the student's selected timezone. | `frontend/src/pages/EducationUpdates.jsx`, `frontend/src/pages/Notifications.jsx`, `frontend/src/pages/Roadmap.jsx` |
| Workspace search and assistant | Search across course formats, career pathways and opportunities. Each area loads independently. The assistant uses authorized course, lesson, skill-gap, practice, saved-opportunity, and announcement context for supported questions. | `frontend/src/pages/WorkspaceSearch.jsx`, `frontend/src/pages/Chatbot.jsx`, `frontend/src/pages/SkillGap.jsx` |
| Admin learning and education | Review learning content and approval-gated video sources. Manage registered education sources, create or revise notices, publish or reject after review, mark broken notices, and refresh the official HEC connector. | `frontend/src/pages/admin/ManageLearning.jsx`, `frontend/src/pages/admin/ManageEducation.jsx` |

The student UI reuses Inter and the shared workspace styles. Layouts scale to narrow screens, motion follows the operating system preference, route chunks load on demand, and artwork uses the existing optimized WebP set. Results are paginated and player code activates for supported content. Search results keep original source links and return the existing marketplace's actual career and study pathways.

## Learning recommendation and evidence

`learning_signals` reads the authenticated student profile, subject and interest selections, current skills, study preferences, weekly study hours where recorded, and active career goals. Secondary school profiles use their first recommended study stages. Later stages use the chosen goal plus existing active recommendations, saved career fields and upcoming roadmap skills. Skill gaps recalculate from current recorded skills. The separate career match model continues to determine career recommendations.

`recommend_courses` removes completed and dismissed items and applies eligibility and prerequisite checks before sorting. A missing explicit prerequisite blocks an advanced item and reduces an intermediate item's rank. Profiles with insufficient evidence receive suitable published foundations. Ranked items favor actual missing skills, upcoming roadmap topics, career fields, academic topics, and interests. Smaller terms use language, format, verification, learning history, saved items, availability and known duration. A passed current-version knowledge check can inform practice suggestions for its assessed topic. It does not certify broad skill mastery. Similar-score catalog items are spread across fields and formats when the results permit.

| Signal | Contribution in the learning ranker |
| --- | --- |
| Missing skills, roadmap skills | +9 and +7 per matched term, capped at three terms each |
| Career field | +5 per matched field, capped at two fields |
| Academic topics, interests | +4 per matched term, capped at three per group |
| Existing skills | +2 per matched term, capped at three |
| Preferences and content metadata | +2 for preferred format, +2 for preferred language, +2 for course format, +1 for verified source, +1 for beginner content without a known skill overlap |
| Readiness and practice | -4 for intermediate content with missing prerequisites, +2 for a relevant project linked to an assessed topic |
| Time and learning activity | +1 or -2 for a known duration relative to the available study time, up to +2 for completed-topic affinity, +1 for saved-topic affinity, +3 for resumed activity, +1 for a saved course |

Recommendation rank is a prioritization score. A scored check records correct answers out of total questions. Learning completion records explicit checklist actions. The dashboard presents these measures separately.

## API changes

The following paths are API paths. The React app uses separate pages such as `/learning-plan`, `/learning/item/:id`, `/education-updates` and `/admin/education`.

| API | Change |
| --- | --- |
| `GET /learning/hub` | Learner context, evidence, missing-skill course groups, private progress, and practice summary |
| `GET /learning/catalog` and `GET /learning/courses/{id}` | Added skill and career filters, search ordering, recommendation evidence, ordered paths and lesson playback descriptors |
| `GET /learning/courses/{id}/studio` and `PUT /learning/courses/{id}/playback` | Private position and duration for authorized media, plus practice history |
| `GET /learning/planner`, `PUT /learning/planner`, `PUT /learning/planner/reschedule` | Study weekdays and validated changes to unfinished tasks |
| `PUT /learning/courses/{id}/project`, `PUT /learning/courses/{id}/portfolio`, `GET /learning/portfolio` | Reflection, explicit listing, and private portfolio |
| `GET /student-updates/education`, `GET /student-updates/education/{id}`, `PUT/DELETE /student-updates/education/{id}/saved` | Paginated verified feed, authorized detail, and private saves |
| `GET /student-updates/notifications/history`, `PUT/DELETE /student-updates/notifications/archive/{id}`, `GET/PUT /student-updates/notifications/preferences` | Archive, restore, and preference operations that extend the existing inbox |
| `PUT /student-updates/notifications/roadmap/{stage_id}` | Records the authenticated student's first explicit check on an active milestone. The notice links to the stage details. |
| `/admin/education-content/sources`, `/announcements`, `/refresh-hec` | Admin-only source creation and editing, approved source reachability checks, notice creation and review, and HEC refresh |
| `POST /chatbot/ask` | Optional lesson or education opportunity context. Scoped replies use the signed-in student's identity and current catalog visibility. |

The access review found legacy career and roadmap write routes without role checks. Those writes and existing resource writes now use the same active administrator dependency. User role and status changes also require an active administrator. Catalog reads retain their existing access.

## Database and providers

Learning playback, check attempts, project reflection and portfolio state extend the existing `LearningState.studio` document. Weekly study days and assignments use the existing `LearningPlan` JSON. Existing notes, completion and saved items can be read after the extension.

`database/migrations/20261204_education_updates.sql` adds `education_sources`, `education_opportunities`, `saved_education_opportunities`, and `student_update_preferences`. It extends `student_update_reads` with a private archive timestamp and payload. Unique source URLs prevent duplicate notices, and indexes support source lookup, publication state and date filtering, saved item lookup and archived inbox queries. New tables enable PostgreSQL row-level security. Application endpoints enforce active role and authenticated record ownership. The base schema and startup also add existing ORM fields `careers.minimum_marks` and `roadmap_stages.status` where missing so a clean SQL installation aligns with the current ORM.

Phase 3 introduces no new environment variables. Existing Firebase configuration authenticates students and admins. Existing PostgreSQL and chatbot settings continue to supply database and assistant access. YouTube Data API credentials are only needed for the existing admin YouTube discovery/import flow. Official embeds and storage-hosted MP4/WebM playback use the provider's access rules. In-app support covers approved YouTube, Vimeo and direct HTTPS MP4/WebM media. External-only items display official viewing links. Provider scripts activate when the student starts playback. [YouTube IFrame Player API](https://developers.google.com/youtube/iframe_api_reference) · [Vimeo Player SDK](https://github.com/vimeo/player.js) · [Harvard CS50P official lecture](https://cs50.harvard.edu/python/weeks/0/)

The Pakistan seed registry contains the public HEC announcements connector, HEC Education Testing Council, NUST Undergraduate Admissions and University of the Punjab. The last three use manual verification. Staff can add an official source and review its notices without running a general-purpose crawler. Reminders use verified recorded deadlines and stable notice identifiers. An unstructured listing's expiry date does not establish its application deadline. See [education operations](education-updates.md) for source intervals, moderation and expiration rules.

## Local verification

| Check | Result |
| --- | --- |
| Backend `python -B -m unittest discover -s tests -q` | 281 tests passed with isolated fixtures. Provider errors exercise explicit fallback branches. Local Python lacked pytest, so the same unittest cases ran with the standard-library runner. |
| Frontend `npm run build` and `node --test tests/*.test.mjs` | Vite 8.0.10 production build and 19 Node tests passed. |
| `node tests/learning-browser-smoke.mjs` from `frontend` | Local Edge passed at 320, 768, and 1440 px. Synthetic student and admin fixtures covered search, learning, playback resume and fallback, plan rescheduling, project evidence and portfolio, scoped chat, verified education, and inbox preferences. |
| `backend/tests/learning_postgres_smoke.py` | Fresh disposable PostgreSQL 18 passed the Learning Hub, private notes and portfolio, current-profile gap updates, planner persistence, role denial and grounded chat. Applied the education migration twice and confirmed RLS on its four tables. |
| `python -B -m ml.evaluate_learning --k 3` from `backend` | On 8 labelled synthetic profiles and 17 catalog records, precision@3 was 0.833, recall@3 was 0.673, and nDCG@3 was 0.948. No duplicated recommendations were observed. These fixture results measure retrieval against the checked-in relevance labels. Real student outcomes and career prediction accuracy were outside the evaluation. |

The database smoke used FastAPI TestClient on Windows with local PostgreSQL, Python 3.13, and stubbed Firebase. Each endpoint had 3 warmups and 20 measured requests. Timings used a monotonic performance counter and inclusive sample percentiles.

| Local API | Median | p95 |
| --- | ---: | ---: |
| Learning Hub | 69.49 ms | 91.13 ms |
| Learning catalog filtered for Python | 28.93 ms | 35.15 ms |
| Course detail | 69.91 ms | 85.12 ms |

These timings cover a single local client with synthetic records. Production latency, third-party playback speed, and concurrent capacity were outside the measurement.

## Release checklist

1. Verify the final reviewed revision with `npm ci`, `npm run build`, Node tests, and the backend test suite. Build the frontend with the existing intended Firebase configuration.
2. Use a disposable or staging PostgreSQL database to apply the Phase 2 Learning Hub and Studio migrations if absent and `20261204_education_updates.sql`. Run the API smoke with test accounts. The FastAPI startup on the current EC2 deployment can also apply compatible schema changes. Confirm the application role can run the required changes or arrange them through the existing migration workflow.
3. Test signed-in student and administrator flows on staging. Check the approved YouTube, Vimeo or direct media that the catalog will publish, and confirm the notification timezone and at least one currently verified opportunity with a real application deadline.
4. After release approval, publish the reviewed revision through the existing GitHub and Sydney EC2 release flow. Check the app health route, representative student routes and the admin screens with authorized test accounts. Retain the prior release and database backup for recovery.

## Known limits and follow-up

- Deadline reminders and notifications are currently in-app. Email and browser push need an authorized delivery service and a separate end-to-end delivery check.
- Only the public HEC connector refreshes automatically. Other institutions and international opportunities require verified curation or a permitted official connector. Source coverage depends on the catalog and editorial review.
- Playback resume depends on supported player APIs and is separate from explicit completion. Provider restrictions and changes can force external viewing. Current tests use fixtures for the media player and Firebase. Run a staging smoke with real authorized providers.
- Project evidence is a summary, reflection and optional HTTPS link. The portfolio is private and self-reported. File uploads and independent review are open work.
- The catalog contains examples with editorial paths and versioned knowledge checks. Coverage varies by subject and course. The dashboard limits progress claims to recorded evidence. Roadmap checkmarks live on the device, with a separate private notice for the first check made after this update.
- New lesson alerts require a dated republication of a reviewed curated or manual course and evidence that the student used it before the new lesson was published. Legacy lesson dates and imported playlist updates are outside that alert flow.
- Notification campaigns and cross-provider education automation are candidates for a future iteration. Add more curated courses and practice checks for underserved stages and fields, and collect consented student evaluation data before making claims about outcomes.
