# Phase 2 Learning Studio

## Existing product audit

| Screens | Existing capability | Phase 2 focus |
| --- | --- | --- |
| Dashboard and welcome | Match, profile, skill and roadmap metrics plus a learning preview | Explain asynchronous match states, show account-backed learning activity prominently, and group discovery by student task |
| Learning Hub, catalog and student resources | Course search and filters, horizontal rails, and legacy skill resources | Distinct artwork, clearer browse sections and shared visual treatment for flat resources |
| Courses, playlists and resource details | Ordered curriculum, saves, lesson completion, provider links and conditional embeds | Add a study workspace with notes, assessments, share links and original provider attribution |
| Recommendations, discovery, comparison, career detail and saved careers | Existing ranking, school pathways, career catalog and comparison | Preserve scoring and pathway behavior, harmonize page width and layout, and diagnose missing results |
| Roadmap, milestone detail and skill gap | Career-specific outcomes and gaps, with browser-local roadmap checks | Reuse posted curriculum and roadmap skills in plans, and keep checks conceptually separate from course progress |
| Assistant and chat history | Native conversation and grounded catalog answers | Retain conversation flow and source grounding with the shared shell and motion preferences |
| Profile setup, profile, assessment summary and session screens | Firebase and stage-specific profile inputs | Keep data entry and auth behavior, align typography and controls |
| Universities, notifications, settings and help | Existing contextual feeds, preferences and account data | Use consistent surfaces and visible focus and preserve screen-specific empty and error states |
| Public landing, sign-in, registration, verification and informational screens | Existing identity and public entry points | Apply shared typography, colors and focus treatment |
| Admin overview, users, careers, roadmaps, resources, learning and reports | Role-gated app data management and learning moderation | Add artwork provenance, filterable freshness, and aggregate recommendation diagnostics |

The learning catalog already stores publication and verification separately. Learner state is keyed by account and item. Recent catalog publication and recent provider verification can both be shown. Cross-student traffic or trends are unavailable. Course completion currently records explicit lesson checks and cannot establish skill proficiency.

## Interface and artwork

The existing student and admin shells use the product tokens in `frontend/src/index.css`. The dashboard and Learning Hub share discovery rails, category illustrations and recorded milestones through `LearningCollections.jsx` and `LearningRail.jsx`. Discovery sections reserve dedicated formats and suppress repeated item IDs. Shared source and status treatments extend to the resource library, studio and catalog administration.

The built-in image generation tool created 17 original covers for the starter catalog. The file registry in `frontend/src/data/learningArtwork.js` maps item IDs to individual covers and subject-based fallbacks. The reader prefers verified provider images when present. Bundled WebP covers live in `frontend/public/learning-artwork/` in 384 × 216 and 896 × 504 sizes. The 17 smaller files total 226,106 bytes and the largest is 16,390 bytes. The 34 files total 1,026,672 bytes. Rails use lazy loading and responsive sources. Prominent images load eagerly. Missing sources fall back to an editorial image or the format icon. The artwork does not imply provider endorsement.

The generation prompt set used original 16:9 editorial still lifes, calm studio-grade framing, subdued colors, a clear subject at thumbnail size, and no logos, faces, watermarks or readable typography. Individual subjects were the following.

| Asset | Subject |
| --- | --- |
| `python` | Abstract code editor on a dark laptop with a plain notebook and pencil on a lavender desk |
| `web-foundations` | Monitor and practice layout tiles at a teal front-end workstation |
| `sql` | Connected sets of glass blocks representing relational tables and joins |
| `statistics` | Colored pieces arranged in a bell curve with a clear chart block |
| `biology` | Microscope, prepared slides and a non-diagnostic cell image |
| `accounting` | Open ledger and adding machine with cream paper and indigo accents |
| `management` | Team hands arranging plain priority cards and notebooks |
| `spreadsheets` | Spreadsheet grid and bar chart beside a green notebook |
| `accessibility` | High-contrast layout pieces and color samples beside a keyboard |
| `web-project` | Matching mobile and desktop page layouts with paper wireframes |
| `budget-project` | Coins, calculator and blank graph paper |
| `python-project` | Hands working through notes and a small coding project |
| `python-video` | Camera setup with an abstract programming monitor |
| `python-playlist` | Layered video panels with abstract code strokes and play controls |
| `study-skills` | Study notebook, analog timer and muted tabs |
| `career-preparation` | Interview chairs and a blank folder on the side table |
| `online-safety` | Lock, laptop and security key on a dark mesh-textured desk |

## Learning workflows

- `/learning/item/:id` supports shares, verified sources, ordered navigation, private notes, and explicit lesson or reading checks. The article reader uses the catalog's authorized descriptions and section guides with links to the publisher. Its progress reflects checked sections. External playback stays with the provider.
- `/learning-plan` creates or updates up to four weeks of next lessons for an available career or school goal. The plan uses the chosen weekly time and lesson target, available lesson lengths, and evidence from the selected roadmap. Unknown durations remain unknown. Completed lessons are read from the student's account. A removed catalog lesson remains identifiable as unavailable in the saved plan. The page and API use separate paths so refreshing the page works on the production host.
- `/learning/projects` browses published practical work. A student can record a private project summary and an optional external evidence link. Submissions are self-reported.
- `learning_checks.py` supplies versioned Python, SQL, and HTML checks with answer keys on the server. Scoring, feedback and up to 20 recent attempts per course remain in the learner's account. Checks pass at two of three answers and do not change self-reported skills.
- Achievements derive from stored first activity, completion or a passed check. The assistant continues to cite current catalog records. Existing native conversation and career logic remain available on their original paths.

## Data, API and moderation

Apply `database/migrations/20261203_learning_studio.sql` after the Learning Hub migration when running migrations explicitly. It adds studio data and first-event timestamps to the existing learner-state table and creates one RLS-enabled learning plan per account. Backend startup applies equivalent additive changes. Old progress updates and existing routes retain their contracts.

| Route | Addition |
| --- | --- |
| `GET /learning/hub` | Profile-based groups, next-lesson pointers, featured and recently verified items, and achievements |
| `GET /learning/catalog` | Featured and verification filters and recent-verification sorting |
| `GET/PUT /learning/planner` | The signed-in student's available goals and saved plan |
| `GET /learning/courses/{id}/studio` | The signed-in student's notes, project evidence and available knowledge check |
| `PUT /learning/courses/{id}/notes` | Save or clear a lesson note |
| `PUT /learning/courses/{id}/project` | Save project evidence |
| `POST /learning/courses/{id}/knowledge-check` | Validate and score a versioned response |
| `GET /learning/admin/overview` | Publication, verification, provider and category counts for active administrators |
| `GET /admin/recommendation-diagnostics` | Aggregate career pipeline status for active administrators |

Source changes can return an item to review. YouTube refresh records unavailable sources separately from publication status. The admin workspace filters providers and categories, controls featured placement, and stores optional image alt text, source, and permitted use. The recent verification rail uses a 90-day window. Imported YouTube metadata follows the shorter expiration period already enforced by the catalog. YouTube playlist discovery still requires a server-side `YOUTUBE_API_KEY`. Curated public course links, original covers, notes, plans and checks work without that key.

## Career score diagnosis and evaluation

The dashboard reads saved match results. A complete profile can have no generated results, insufficient required inputs, a school pathway, an unavailable career catalog, or a failed request. The app now exposes these states and an appropriate retry or recalculate action. Career score weights are unchanged. A valid zero score remains visible. The calculation trigger, persistence and administrator diagnostics are detailed in [recommendation-diagnostics.md](recommendation-diagnostics.md).

Learning uses a separate ranker and explains course suggestions from actual academic subjects, discipline, interests, saved career evidence, skill gaps and roadmap. The fixed eight-profile synthetic benchmark produced precision@3 of 0.833, recall@3 of 0.673 and nDCG@3 of 0.948 with zero duplicate IDs. These figures measure course ranking on the authored fixture. Student engagement and skill mastery are unmeasured.

## Validation and remaining scope

The final Python suite passed 256 tests. The production Vite build and all 16 Node tests passed. The existing local Vite server returned all 34 artwork files with the correct WebP media type and matching bytes. A read-only smoke against the running local PostgreSQL schema returned HTTP 200 for the hub, planner, featured catalog and Python studio check using a synthetic identity.

Headless Edge checks use synthetic data and cover student screens at 320 px, key learning screens at 768 px, and the dashboard and admin editor at 1440 px. Interaction checks cover resume, explicit completion, sharing, note persistence, a passed knowledge check, plan task links, project evidence, article links, admin routing, course chat, and preservation of a valid zero score.

The disposable PostgreSQL 18 smoke applied the additive migrations twice and used a synthetic Bachelor's student, career and roadmap. It verified plan alignment, notes and plan isolation, legacy progress preservation and blocked direct reads for a non-owner database role. Twenty warmed in-process requests measured median/p95 per workflow at 16.52/22.76 ms for the hub, 10.51/16.91 ms for catalog search, and 18.50/30.09 ms for course details. These are local API timings.

Credentialed YouTube requests and production sign-in were outside the local checks. The catalog starts with 17 mostly English items and three authored knowledge checks. Independent project assessment, external reading-time telemetry, and engagement-based trending are future work. No release was deployed during this phase.

## Changed files by area

| Area | Files |
| --- | --- |
| Shared design and discovery | `frontend/src/index.css`, `components/Sidebar.jsx`, `components/DashboardLearning.jsx`, `components/LearningCollections.jsx`, `components/LearningRail.jsx`, `data/learningArtwork.js`, `pages/LearningHub.jsx`, `pages/LearningResources.jsx`, shared workspace and authentication styles, and `frontend/public/learning-artwork/` |
| Studio, planner and projects | `frontend/src/App.jsx`, `pages/LearningCourse.jsx`, `pages/ResourceDetail.jsx`, `pages/LearningPlanner.jsx`, `pages/ProjectLab.jsx`, `components/LearningStudioTools.jsx`, `services/learningStudioService.js`, and `styles/learning-studio.css` |
| Learning server | `backend/app/models/learning_model.py`, `backend/app/routes/learning_routes.py`, `backend/app/services/learning_service.py`, `backend/app/services/learning_studio.py`, `backend/app/services/learning_checks.py`, startup, and the learning migrations |
| Career and administration | `frontend/src/pages/Dashboard.jsx`, `frontend/src/pages/admin/ManageLearning.jsx`, `frontend/src/pages/admin/AdminReports.jsx`, the existing dashboard and recommendation clients, and the server recommendation and admin routes |
| Verification | `backend/tests/test_learning_hub_api.py`, `backend/tests/learning_postgres_smoke.py`, recommendation regression tests, and `frontend/tests/learning-browser-smoke.mjs` |
