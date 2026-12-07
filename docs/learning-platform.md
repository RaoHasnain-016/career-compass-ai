# Career Compass AI learning platform

## Audit and plan

The current Dashboard uses the signed-in student's profile, stored career matches and active plan. Learning Resources uses the existing resource and video APIs for an active career or a scoped pathway stage. `LearningResource` stores flat course, article and practice links. `VideoResource` caches individual YouTube results. These records have no ordered lessons, course saves or authenticated progress.

Profile subjects, recorded skills, interests and learning preferences already exist. The current career engine, MatchMesh catalog and active career selection provide additional relevance signals. Roadmap checkmarks are scoped to the current browser. Learning progress requires a server-owned record to follow a student between devices. The local chatbot already has a user-scoped conversation history and source links.

| Stage | Implementation |
| --- | --- |
| Workspace | Keep the current dashboard and resource URLs. Add a learning section, horizontal rails, course detail and administrator review. Use the workspace design tokens and respect reduced-motion settings. |
| Content | Add a structured catalog for provider courses, playlists and suggested study sequences. Record real lesson order and source links. Keep the existing flat resource and video tables available. |
| Personalization | Rank relevant learning materials from existing profile and career evidence and explicit learning activity. Use a foundation section when evidence is limited. |
| Progress | Track a student's save, dismissal, opened lesson and checked lessons for each catalog item. Separate progress from media playback and skill proficiency. |
| Discovery | Synchronize W3C and freeCodeCamp RSS entries, Crossref scholarly metadata, and optional public YouTube playlists. Keep fresh discoveries separate from approved and verified publication. Use administrator review and source-specific refresh controls. |
| Chat | Retrieve authorized catalog records for explicit course questions and relevant learning prompts. Link directly to the supported item and preserve local model handling for other chat turns. |
| QA | Exercise scope, content approval, ordering, course progress, personalization, native chat continuity and views using controlled local tests. Evaluate ranking against authored historical-free profiles. |

Provider references include the [Harvard CS50 Python curriculum](https://cs50.harvard.edu/python/), [YouTube playlist item reference](https://developers.google.com/youtube/v3/docs/playlistItems/list), [YouTube Developer Policies](https://developers.google.com/youtube/terms/developer-policies), and [Crossref REST API access and rate limits](https://www.crossref.org/documentation/retrieve-metadata/rest-api/access-and-authentication/). Crossref adds scholarly metadata only; DOI links go to the publisher, access terms are not inferred, and imports remain drafts pending administrator review. Set the optional backend `CROSSREF_MAILTO` value to identify the service in Crossref requests. Public video playback remains with the provider. YouTube metadata discovered by API is subject to provider freshness and retention requirements.

The student Learning Hub and workspace search also perform an on-demand live search of Crossref scholarly metadata and YouTube video metadata. Crossref lookups are cached for ten minutes and serialized to respect the public API request limit. A signed-in student can load the dashboard or Learning Hub's YouTube video library, which searches eight subject areas, returns up to 30 long-form videos per area, deduplicates them, and tries additional pages if needed to reach 100 unique results. Its server-side search cache lasts six hours; results are not saved as courses or personal records, and links open on YouTube. The ordinary live search shows up to 20 YouTube videos for the query. Both features require `YOUTUBE_API_KEY` in the backend runtime (`backend/.env` for local use, encrypted Systems Manager configuration in production). If YouTube is unavailable, the curated catalog remains available. See the [YouTube search.list reference](https://developers.google.com/youtube/data/reference/rest/v3/search/list) for result paging and parameters, and the [YouTube Data API quota overview](https://developers.google.com/youtube/data/docs/limits) for current quota rules.

## 1. Screens

The student dashboard at `/dashboard` includes the dashboard learning preview. `/learning` has recommendations, foundations, playlists and videos, projects and paths, saved items, and recorded activity. The catalog filters share the same route. `/learning/item/:id` is the course reader. `/chatbot` accepts learning and course questions. `/admin/learning` is the administrator review workspace. The student navigation links to the learning hub and the existing skill-based resources.

## 2. Reusable components

`LearningRail.jsx` provides course cards, format-specific artwork, duration labels, and keyboard-focusable carousels. `DashboardLearning.jsx` provides the dashboard spotlight and a separate loading boundary for the learning data. Links use the external source rules in `learningLinks.js`. Route chunks and permitted thumbnails load on demand.

## 3. Dashboard

The dashboard shows the student’s education stream when recorded, normalized career metrics where available, course resume or a first suggestion, subjects to explore, and learning prompts. Match score reflects the stored career result. Skill coverage reflects the active plan. Existing roadmap milestones are recorded on the current browser. An independent readiness percentage is unavailable.

## 4. Courses and playlists

The curated starter catalog includes publisher-linked learning items, including Harvard CS50P’s ten ordered lectures and the separate full course. Scheduled discovery can add publisher articles, Crossref works, and approved YouTube playlists as drafts. Each structured item can have outcomes, skills, career areas, prerequisites, duration, and ordered lessons. Publisher paths used in a suggested sequence are identified in the descriptions. The viewer supports previous and next lessons, external source links, save and reopen actions, and permitted YouTube embedding for imported lessons. A course completes only when all its lessons are explicitly checked. [Harvard CS50P weekly curriculum](https://cs50.harvard.edu/python/weeks/)

## 5. Data model and progress

`LearningCourse` stores the controlled content and ordered lesson payload, publication state, and verification fields. `LearningState` uses the composite key `(user_id, course_id)` and saves bookmarks, dismissals, the last accessed lesson, checked lessons, and recorded UTC activity days. The reader separates starting, opening, and completing lessons. The hub counts active days and skills covered in completed curricula. It does not infer learning hours or proficiency.

## 6. Learning recommendations

`learning_signals` derives candidate signals from the student's educational stage, subject interests, skills, saved career areas and preferences, plus gaps from existing recommendations and the current roadmap. School profiles receive school pathway signals. `recommend_courses` first removes stage-ineligible, dismissed, or completed candidates. Positive evidence is required. Missing skills have weight 9 per capped match, roadmap skills 7, career fields 5, subjects and interests 4 each, and existing skills 2. Preference, activity, format and difficulty act as smaller adjustments. Intermediate and advanced prerequisites are advisory because self-reported skills cannot verify prerequisites.

The final order has a bounded diversity adjustment for near-score items in repeated categories, formats or the same series. Each explanation identifies the highest-priority matched evidence. Foundation ordering prioritizes broad academic, digital, and career skills for learners who have yet to enter enough profile data.

## 7. Career recommendation engine

The learning layer consumes existing MatchMesh and career plan results. Career scoring, pathway eligibility and career ranking use the existing implementations and keep their independent regression tests. Learning weights measure catalog relevance.

## 8. Learning assistant

`learning_chat.py` retrieves authenticated course records and course progress. It handles suggested learning plans, course and playlist searches, recommended next steps, catalog additions and follow-ups to links in the student's conversation. It reconstructs a course pointer from the student's own prior reply and rechecks publication and ownership scopes on lookup. Course facts and links use returned records. The existing native model and general conversation path handle other questions.

## 9. Discovery and freshness

Administrators search YouTube, import the complete ordered public playlist as a draft, assign categories and skills, and publish after review. Unsupported, private or incomplete playlists are rejected. Course URL uniqueness prevents duplicate source records. Refresh replaces API metadata while retaining moderator annotations and learner progress. Broken provider verification hides the published course and returns it for review. A 29-day cutoff hides expired provider snapshots and maintenance clears stale details. The hub shows actual recently added records. It has no site-wide trending or popularity rankings.

## 10. External providers

The curated catalog uses public publisher pages and required credits from Harvard CS50, MDN, PostgreSQL, OpenStax, Microsoft, W3C, UNC Learning Center, and the National Careers Service. Optional YouTube discovery uses the official YouTube Data API v3. Enable the API for the provider project and configure `YOUTUBE_API_KEY` in the backend runtime only. The app does not import third-party videos themselves. [YouTube Data API setup](https://developers.google.com/youtube/v3/getting-started)

## 11. Migration and startup

Apply `database/migrations/20261203_learning_hub.sql` using the backend database owner or migration role. The migration adds catalog and learner-state tables, indexes and RLS. It can be reapplied to add activity-day tracking to an earlier learning table while keeping saved items and checked lessons. The application’s startup applies the equivalent table patches and seeds only missing curated rows. A long-lived backend clears expired provider metadata at startup and every 12 hours. For serverless, run `python -m app.services.learning_maintenance` from `backend` after the migration and use an external scheduler at least daily if YouTube import is enabled.

## 12. API

| Method | Route | Access and purpose |
| --- | --- | --- |
| GET | `/learning/hub` | Active student. Personal rails and activity totals. |
| GET | `/learning/catalog` | Active student. Filtered, paginated catalog and facets. |
| GET | `/learning/courses/{id}` | Active student. Published item, lessons, related resources, own progress. |
| PUT | `/learning/courses/{id}/state` | Active student. Open, check, reopen, save and dismiss. |
| GET, POST | `/learning/admin/courses` | Active admin. List or create drafts. |
| PUT | `/learning/admin/courses/{id}` | Active admin. Edit, publish or archive. |
| POST | `/learning/admin/review/{id}` | Active admin. Record manual review. |
| GET | `/learning/admin/discover?q=...` | Active admin. Transient provider results. |
| POST | `/learning/admin/import/{playlist_id}` and `/learning/admin/refresh/{id}` | Active admin. Hydrate or refresh the provider snapshot. |
| POST | `/chatbot/ask` | Optional `learning_course_id` scopes course guidance. |

## 13. Access and privacy

The learning router verifies the existing Firebase identity, requires an active student or admin role where applicable, and resolves learner state from that database user. Progress writes are serialized per learner and course. API responses are private and use no-store caching. Both new tables have RLS enabled with no direct client access policy. The backend owns the database connection. Manual review validates HTTPS link syntax and requires administrator confirmation before publication. Automated fetches go to the fixed YouTube API host.

## 14. Validation and performance

Run the Python unit/API tests with isolated database settings and run the Node tests and production build from the frontend. `backend/tests/learning_postgres_smoke.py` checks a disposable PostgreSQL 18 cluster on port 55693 seeded from `database/schema.sql` and the learning migration. The migration was applied twice. The smoke test verified explicit progress, private progress across two students, ordered lessons, chat grounding, admin rejection, and RLS denial for a non-owner role. Authentication is stubbed for these synthetic tests.

The final Python suite passed 244 tests, including the mocked YouTube provider tests. All 15 Node tests and the Vite production build passed. `node tests/learning-browser-smoke.mjs` from `frontend` passed in headless Edge with synthetic routing. It exercised 320 px student views, category filtering, opening and checking a lesson, saved state, dashboard resume, course-scoped chat, reduced motion, student admin-route rejection and the 1440 px admin editor.

Warm in-process FastAPI TestClient requests on the local PostgreSQL test cluster used 20 samples per endpoint and 3 warmups. The final run measured median/p95 of 27.40/32.98 ms for the hub, 14.34/23.16 ms for catalog search, and 29.50/43.48 ms for playlist detail. An earlier run recorded 12.72/20.32 ms, 9.34/10.49 ms, and 15.07/21.44 ms respectively. These measurements exclude browser rendering, hosted latency and provider requests.

Run `python -B -m ml.evaluate_learning --k 3` from `backend` with the synthetic database URL. It prints precision, recall, nDCG, category diversity, catalog coverage, duplicate rate, consistency under reversed candidate order, and all returned items for eight authored scenarios. The fixture in `ml/data/learning_evaluation.json` includes grade 2 for direct matches and 1 for supporting items. Items with no grade are out of scope for the given case. This is a development benchmark tuned against a small catalog.

The final precision@3 was 0.833, recall@3 was 0.673, and nDCG@3 was 0.948. The evaluation retrieved 16 of 17 catalog items across all scenarios, with 1.75 distinct categories per profile on average, zero duplicate IDs per top-three list, and consistent ordering for all eight profiles. Completion and engagement outcomes were not measured.

## 15. Known limitations

The written and video selections cover a limited starter catalog, mostly in English. RSS discovery currently uses W3C and freeCodeCamp. Crossref search is bounded to five broad disciplines and stores metadata for administrator review; it does not establish open access, and undergraduate/postgraduate article relevance is limited by publisher-supplied titles and subjects. Provider discovery is opt-in for YouTube and restricted to public playlists with up to 100 lessons that can all be verified. Embedded playback depends on provider availability, region and policy. Course durations are missing where the publisher provides no reliable total. Course activity and curriculum coverage are self-recorded. Live Google sign-in and credentialed YouTube discovery were outside the fixture tests. Production deployment and engagement were not measured.

## 16. Future development

Evaluate ranking with independently reviewed relevance labels and consented usage data. Track playback time only after provider support and privacy review. Expand legitimate publisher paths by subject, education system and language. Add scheduled provider verification for any serverless installation that enables imports. Real engagement-based trending and educator validation require sufficient production data.
