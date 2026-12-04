# Career Compass AI platform audit and implementation plan

## Baseline

The audit starts from `408859e`. React and Vite serve the existing student and admin routes. FastAPI and SQLAlchemy query PostgreSQL. Firebase identifies the signed-in user, and the application looks up the corresponding database user. The route guard retains email verification and the existing 20-minute inactivity sign-out.

The local PostgreSQL catalog was inspected in a read-only transaction using table counts. It held four student profiles, six careers, 24 recommendations, 30 roadmap stages, 14 learning resources, zero saved careers, and 58 chat messages at the time of the audit. The inspection did not export student details or message contents. Functional tests use isolated databases and synthetic fixtures. The baseline production frontend build, three frontend tests, and 216 backend tests passed.

At inspection time, the local dataset had zero profiles with a saved active career. The selected-versus-ranked inconsistency was identified in the dashboard code and is covered by a synthetic fixture with separate ranked and selected career records.

## Findings by workflow

| Area | Current source and behavior | Improvement |
| --- | --- | --- |
| Navigation | `App.jsx` defines lazy routes and Firebase guards. `StudentLayout.jsx` and `Sidebar.jsx` provide a common workspace. Dashboard and Recommendations also render their own shell. | Share grouped navigation, keyboard-accessible mobile drawer, compact desktop navigation, breadcrumbs and consistent components. Preserve URLs. |
| Dashboard | `dashboardService.js` uses the selected career for the headline while leaving other cards in server order. `Dashboard.jsx` has static weekly hours, fixed interest levels, a stage-index progress line, and skill mastery inferred from counts. | Distinguish the highest ranked career from a chosen plan. Show recorded skills, profile completion, real saved items and device-checked steps. Present unavailable activity as an empty state. |
| Profile | `profile_model.py`, `profile_routes.py` and the profile wizard store academic details, subject lists, skills and interests. Career preferences and learning preferences use the existing pipe-delimited field. The wizard and saved profile use distinct existing completion calculations. | Group documented fields, link to relevant edits, validate against the selected score scale and scope drafts to the authenticated user. Preserve both completion formulas and stored fields. |
| Recommendations | `recommendation_service.py` uses up to 20 academic, 25 interest, 25 skill, 20 subject and 10 preference points. The displayed confidence label is derived from the match score thresholds. `recommendation_routes.py` persists evidence, supports trained and feedback reordering, and returns study pathways for school profiles. | Show recorded reasons and evidence gaps. Distinguish the weighted match score, its qualitative label, and model fit for pathway exploration. Preserve weights and review ranking behavior with tests. |
| Discovery and comparison | `career_discovery_routes.py` and `marketplace_matching_service.py` rank or browse a scoped catalog of 114 occupations and pathways. The persisted career catalog uses UUIDs and separate detail routes. | Preserve stage and country filters. Connect career details and comparison to real records and keep the two kinds of fit scores labeled separately. |
| Chat | `chatbot_routes.py` reads per-user history and assembles local model context. `ChatMessage` persists turn text, IDs and timestamps. Live sources and reply modes are response fields. MatchMesh can intercept a named persisted-career question before its saved recommendation is checked. | Resolve named and selected careers against actual recommendation rows, then use scoped discovery. Support grounded comparisons, skill advice and study guidance, and improve thread navigation and recovery while retaining stored turns. |
| Skills and roadmap | `SkillGap.jsx` compares profile skill strings against requirements. Roadmap stages are ordered catalog records. Page-local checkmarks can leak across career selection. No synced stage or learning activity records exist. | Show recorded requirement coverage, separate unavailable requirements, and link skills to existing resources. Scope checklist progress by account and career, label it as device-only and link directly to available milestones. |
| Study and resources | `student_update_routes.py`, the university service and resource routes supply stage-aware program examples, official links, and skill/category-scoped videos and articles. They contain no guaranteed admissions decisions or completed lessons. | Add search and filters based on returned records, distinguish source reachability from eligibility, and retain relevant skill, format and stage links. |
| Saved, inbox, settings | The shortlist and notification read states are persisted through their existing APIs. Settings exposes Firebase account state and profile edits. Several admin views are placeholders. | Connect shortlist cards to the comparison workspace and surface distinct inbox, error, and account states. Keep account and admin contracts. |

## Delivery sequence

1. Establish the shared workspace design and protect all existing routes.
2. Rebuild the Dashboard with the canonical recommendation order, actual profile records and contextual next actions.
3. Improve profile, career detail, Recommendations, Discovery and comparison using stored signals and the existing rankers.
4. Connect the AI assistant to named career evidence, skill gaps, milestones, and study options. Retain the existing local model and user-scoped history.
5. Polish Skills, Roadmap, Study Options, Resources, the shortlist, notifications and settings. Test desktop, tablet and phone workflows.

## Data and compatibility boundaries

The planned changes use existing APIs and require no database migration. Account-synced roadmap progress, skill proficiency history, learning hours, experience and portfolio records, saved study options, and notification preference storage require separate backend requirements. Continue-where-you-left-off can use the chosen career and real checked roadmap milestones where available.

Legacy career and roadmap catalog write routes need a separately reviewed admin authorization change. Their reads are used by existing student screens, and this audit made no mutation requests. Production authentication and server-side deployment checks require an approved AWS session and a test student account for live signed-in verification.

## Delivered changes

- The student workspace uses a shared sidebar, mobile drawer, breadcrumbs, focus styles and card controls. A locally served Inter font uses the distributed SIL Open Font License notice. Dashboard data separates the ranked match from the chosen career and replaces the old sample charts with scores and counts from the application.
- The profile wizard isolates drafts by Firebase user ID, retains stored profile fields and validates marks against the selected scale. Skill Gap labels skills as recorded or unrecorded. Roadmap checkmarks persist per user and career on the current browser, with direct links for milestones and related learning materials. Study Options filters real program records by their returned labels and links to their source.
- Recommendation, detail, discovery and comparison views show their actual evidence and match measures. Comparison uses two or three catalog career IDs and keeps explicit selections in the URL. The shortlist uses the same comparison links.
- Chat uses the signed-in student's named or selected match where available, follows the canonical recommendation order, and uses stage-appropriate pathway evidence for school students. New Chat starts a separate context for the current client session. The assistant adds copy and retry controls and searchable saved history.
- The legacy assessment, recommendation-generation and onboarding URLs now use real profile data or generation actions. Notifications filter recorded read state. Settings retains the existing account actions. Admin screens show available records and aggregate reports from existing endpoints, with explicit save controls for authorized role and status changes.

### Backend changes and compatibility

| Source | API | Behavior and migration |
| --- | --- | --- |
| `backend/app/routes/recommendation_routes.py` | `GET /recommendations/me`, `POST /recommendations/generate` | Results use active catalog entries, keep the latest stored result per career, and use career ID to resolve equal scores. Evidence, weights, feedback, ranker modes and existing response fields remain available. Existing archived and duplicate records are preserved in storage. No migration is required. |
| `backend/app/routes/chatbot_routes.py`, `backend/app/schemas/chatbot_schema.py`, and chatbot services | `POST /chatbot/ask`, `GET /chatbot/history` | Existing clients retain their default context and history behavior. The optional context boundary is checked against the authenticated user's saved message, and an optional history limit supports recent turns. Grounded replies preserve existing response metadata. No migration is required. |

### Verification

- Python `unittest` discovery passed 230 tests against isolated SQLite and simulated dependencies. Coverage includes recommendation duplicates, archived careers, stage filtering, skill evidence, authorization and conversation boundaries.
- Node's test runner passed 15 frontend tests. The production Vite build succeeded. The current build no longer requires the previous dashboard chart bundle.
- Local FastAPI smoke checks used the actual SmolLM2-135M checkpoint with synthetic account and database context. The scoped ICS versus DAE comparison returned `career_llm` in 6.10 seconds, the skill-priority prompt returned `profile_analysis` in 0.03 seconds, and an everyday public-speaking question returned `local_llm` in 3.65 seconds. These three turns do not measure production latency.
- A headless Edge walkthrough covered 16 student routes at 320, 390, 768 and 1440 pixels, and all six admin routes at 390 and 1440 pixels. No horizontal page overflow was observed. With substituted Firebase and API data, the browser verified the drawer and Escape control, top-ranked versus selected career, prefilled and submitted chat, notification read state, roadmap persistence, profile saving, shortlist comparison, and sign-out and sign-in. The admin fixture verified a status change and a non-admin redirect. The interaction walkthrough reported no runtime exceptions or unhandled fixture requests. Live Firebase OAuth and live AWS deployment were outside these successful checks.

### Remaining data requirements

Account-wide milestone completion, tracks for proficiency and learning activity, portfolio fields, separately saved study programs, admission eligibility, and persistent conversation threads require additional data and product decisions. Conversation history stores question and response text. Source links and model labels appear on fresh replies because the current schema does not persist that metadata. Admin catalog edits need reviewed write authorization before an editing interface can be connected.

## Files changed

### Backend and tests

- `backend/app/routes/chatbot_routes.py`
- `backend/app/routes/recommendation_routes.py`
- `backend/app/schemas/chatbot_schema.py`
- `backend/app/services/chatbot_analysis_service.py`
- `backend/app/services/chatbot_service.py`
- `backend/app/services/local_chat_service.py`
- `backend/tests/test_active_recommendations.py`
- `backend/tests/test_chatbot_analysis_service.py`
- `backend/tests/test_chatbot_conversation.py`
- `backend/tests/test_chatbot_service.py`
- `backend/tests/test_recommendation_and_authorization.py`
- `backend/tests/test_recommendation_ranking_api.py`

### Frontend routes and workspace

- `frontend/src/components/FloatingChatbotButton.jsx`
- `frontend/src/components/Sidebar.jsx`
- `frontend/src/layouts/AdminLayout.jsx`
- `frontend/src/layouts/StudentLayout.jsx`
- `frontend/src/pages/AssessmentSummary.jsx`
- `frontend/src/pages/CareerDetail.jsx`
- `frontend/src/pages/CareerDiscovery.jsx`
- `frontend/src/pages/ChatHistory.jsx`
- `frontend/src/pages/Chatbot.jsx`
- `frontend/src/pages/CompareCareers.jsx`
- `frontend/src/pages/Dashboard.jsx`
- `frontend/src/pages/LearningResources.jsx`
- `frontend/src/pages/NoRecommendationFound.jsx`
- `frontend/src/pages/Notifications.jsx`
- `frontend/src/pages/ProfileSetup.jsx`
- `frontend/src/pages/RecommendationLoading.jsx`
- `frontend/src/pages/Recommendations.jsx`
- `frontend/src/pages/ResourceDetail.jsx`
- `frontend/src/pages/Roadmap.jsx`
- `frontend/src/pages/RoadmapStageDetail.jsx`
- `frontend/src/pages/SavedCareers.jsx`
- `frontend/src/pages/Settings.jsx`
- `frontend/src/pages/SkillGap.jsx`
- `frontend/src/pages/StudentProfile.jsx`
- `frontend/src/pages/Universities.jsx`
- `frontend/src/pages/WelcomeOnboarding.jsx`
- `frontend/src/pages/admin/AdminDashboard.jsx`
- `frontend/src/pages/admin/AdminData.jsx`
- `frontend/src/pages/admin/AdminReports.jsx`
- `frontend/src/pages/admin/ManageCareers.jsx`
- `frontend/src/pages/admin/ManageResources.jsx`
- `frontend/src/pages/admin/ManageRoadmaps.jsx`
- `frontend/src/pages/admin/ManageUsers.jsx`

### Frontend services, styles, assets and tests

- `frontend/public/fonts/OFL-Inter.txt`
- `frontend/src/assets/fonts/Inter-Latin-variable.woff2`
- `frontend/src/data/dashboardInsights.mjs`
- `frontend/src/index.css`
- `frontend/src/services/adminService.js`
- `frontend/src/services/careerEvidence.mjs`
- `frontend/src/services/chatbotService.js`
- `frontend/src/services/dashboardService.js`
- `frontend/src/services/learningLinks.js`
- `frontend/src/services/profileDetails.js`
- `frontend/src/services/reportService.js`
- `frontend/src/services/resourceService.js`
- `frontend/src/services/roadmapProgress.js`
- `frontend/src/services/roadmapService.js`
- `frontend/src/styles/admin-workspace.css`
- `frontend/src/styles/career-comparison.css`
- `frontend/src/styles/career-detail-page.css`
- `frontend/src/styles/career-discovery.css`
- `frontend/src/styles/chatbot-page.css`
- `frontend/src/styles/dashboard-page.css`
- `frontend/src/styles/floating-chatbot.css`
- `frontend/src/styles/landing-page.css`
- `frontend/src/styles/profile-setup.css`
- `frontend/src/styles/recommendations-page.css`
- `frontend/src/styles/resources-page.css`
- `frontend/src/styles/roadmap-page.css`
- `frontend/src/styles/saved-careers-page.css`
- `frontend/src/styles/settings-page.css`
- `frontend/src/styles/skill-gap-page.css`
- `frontend/src/styles/student-layout.css`
- `frontend/src/styles/student-profile-page.css`
- `frontend/src/styles/student-updates.css`
- `frontend/src/styles/study-options.css`
- `frontend/src/styles/workspace-account.css`
- `frontend/tests/career-evidence.test.mjs`
- `frontend/tests/dashboard-insights.test.mjs`
- `frontend/tests/student-workspace.test.mjs`

### Verification and documentation

- `.github/workflows/aws-deploy.yml`
- `docs/platform-audit.md`
