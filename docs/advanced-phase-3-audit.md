# Advanced Phase 3 workspace audit

This audit starts from the existing Phase 3 application. React Router loads React and Vite pages. Firebase signs users in, FastAPI handles application access, and PostgreSQL stores the official catalog, student learning state, and inbox. The deployed Phase 3 revision is `95cdd18`. This work targets the same repository and app.

## Findings before implementation

Each row describes the page component or route behavior inspected in source. Priorities reflect workflow impact. Browser execution and provider verification are recorded separately below so that a source review is never reported as an end-to-end pass.

| Page and route | Current issue | Recommended improvement | Required functionality | Priority |
| --- | --- | --- | --- | --- |
| Landing `/` | Public landing uses its own navigation and layout. Public loading and not-found routes lack matching transitions. | Reuse the product palette and meaningful loading or recovery states. | Visitors can open registration, sign-in, and project information. | Medium |
| Login `/login` | Email and Google paths contain multiple authentication-specific errors. A plain route-loader appears before the form. | Keep existing auth errors and add a labelled shared loading state. | Sign in and return to the requested route where supported. | High |
| Signup `/signup` | Registration has separate layouts and validation feedback. | Check field labels, focus, narrow screens, and existing error feedback. | Student signup and verification through Firebase. | High |
| Password reset `/forgot-password` | Password-reset form has its own feedback and success path. | Test form labels, required email, mobile layout, and existing Firebase error handling. | Request a real reset only from the configured provider. | High |
| Email verification `/verify-email` | Verification includes resend, refresh and interval-specific states. | Keep feedback accessible and verify the client-side state transitions without sending mail. | Resend, refresh, and continue after Firebase confirmation. | High |
| Welcome `/welcome` | Onboarding leads straight into the profile wizard, with limited workspace access. | Keep setup focus and use shared navigation actions. | Open profile setup or the dashboard. | Medium |
| Dashboard `/dashboard` | Private metrics are separate, but deadlines and the next planned lesson are absent. Bell and profile controls only appear here. | Bring useful planning information up front and move account controls to shared navigation. | Read actual Career Match, skill readiness, profile, learning and roadmap values. | High |
| Profile setup `/profile-setup` | The distinct six-step wizard has save/undo and country/stage-dependent form controls. | Preserve draft and validation behavior and check focus and width per step. | Academic details, subjects, interests, skills, preferences and review. | High |
| Interests and skills `/interests`, `/skills` | These are redirects to shared wizard steps. | Retain canonical links and test direct query and refresh. | Open the intended profile step without a second form. | Medium |
| Assessment summary `/assessment-summary` | Reuses the saved student profile component as a route alias. | Identify the alias in navigation and test direct access. | Review saved assessment/profile inputs. | Medium |
| Recommendation setup `/recommendation-loading` | It is a generation entry screen, with a button and status rather than a passive spinner. | Preserve actionable generation and link back to profile. | Generate eligible career recommendations from saved inputs. | Medium |
| Recommendations `/recommendations` | Career scores, school branches, comparison and report actions coexist in one long view. | Keep evidence distinct and verify responsive headings, report and save actions. | Rank, explore school pathways, compare, save, export. | High |
| Career Discovery `/career-discovery` | Its own MatchMesh filters can be confused with workspace search. | Link discovery from workspace search while keeping the full career filters. | Query actual stage-eligible paths and occupations. | High |
| Career detail `/career/:id` | Direct links load career evidence, skills, saves and plan actions separately. | Verify UUID, missing career and standalone refresh. | Show the catalog career and start its roadmap or learning. | High |
| Compare careers `/compare-careers` | Three compared careers can make requirements dense on narrow screens. | Keep responsive cards and verify selection/removal. | Preserve selected career IDs and exact saved scores. | Medium |
| Saved careers `/saved-careers` | Empty and populated results use a separate card layout. | Reuse action style and verify pop/remove and compare. | Maintain the private shortlist. | Medium |
| Roadmap `/roadmap` | Authored milestones combine device checkmarks with a private first-check notice. | Keep the device context clear and verify student-specific destination links. | Open or change the career roadmap and update progress. | High |
| Roadmap milestone `/roadmap-stage` | Direct detail requires stage and career query values. | Test both links and direct refresh with valid or unavailable records. | Show guidance and resources for the matching stage. | Medium |
| Skill gap `/skill-gap` | Career selector, recorded skills and archived recommendations can appear together. | Label recorded coverage and course links precisely. | Compare one selected career against actual recorded skills. | High |
| Learning resources `/resources` | Legacy resource browsing and the new learning catalog use distinct filters. | Retain useful legacy links and route learners toward the structured catalog. | Search/filter the selected career, skill or pathway with safe links. | High |
| Legacy resource detail `/resource/:id` | Source-page format is inferred from catalog metadata. | Check empty/unavailable labels and links. | Show the stored provider resource and authorized destination. | Medium |
| Learning Hub `/learning` | Studio cards, skill gaps, saved and resume already exist. Recent sections can contain curated entries added long ago. | Add a real freshness window, date evidence and a persistent official-source refresh path. | Display appropriate authored courses, videos, playlists, articles, projects and history. | High |
| Learning item `/learning/item/:id` (course, playlist, video, article, path and project) | One reader adapts to format. No date is available for some items. Media starts only after a learner acts. | Keep all formats and provider permissions, then verify direct URLs and mobile content. | Resume, navigate, complete, take notes/checks, follow a learning path or submit project evidence. | High |
| Learning Planner `/learning-plan` | The plan already has hours, days, milestones, rescheduling and review. Dashboard only links to the plan. | Put the actual next available task on the dashboard and guide the assistant to the planner. | Persist weekly budget, goals, progression and rescheduling. | High |
| Project Lab `/learning/projects` | Browse and private portfolio share a URL query. Evidence is self-reported. | Keep the private portfolio clearly distinguished and test the tab URL. | Browse, complete discrete project steps and save real evidence. | High |
| Workspace Search `/search` | Learning, careers, and education use three independent APIs. The university program catalog is missing. | Add authoritative program search and links plus relevant filters. | Query scoped sources with isolated failures and bounded results. | High |
| AI Career Assistant `/chatbot` | Course, lesson, career and opportunity context exists. The reply must avoid inventing an unavailable transcript. | Expose grounded next lesson, weekly plan and practice preparation actions. | Send and retry, show sources, maintain selected scope/history. | High |
| Chat History `/chat-history` | Private history is a separate route and shared shell. | Preserve returned conversation order and add direct route verification. | Load saved chats for the signed-in user. | Medium |
| Education Updates `/education-updates` | Text/category/saved filtering and a verified detail query exist. Location, university and deadline range filters are missing. | Add real filters, source health and an obvious official application action. | Verify scope, save, read deadline and apply at publisher. | High |
| University programs `/universities` | Uses a maintained program catalog and official link checks, with no per-program app detail. | Add shareable detail within the student's catalog and discover through workspace search. | Profile-based domestic/international options and official admissions links. | High |
| My Profile `/profile` | Saved profile details are read-only with edit links into the wizard. | Keep section actions short and add shared account navigation. | Show saved inputs and open the exact edit step. | High |
| Notifications `/notifications` | Current inbox has read, archive and preferences, but deliveries do not have an outbox or channel controls. | Add traceable read/delivery status with explicit email and browser choices. | Correct owner, categories, reminders, delivery preferences and archive. | Critical |
| Settings `/settings` | Email verification, sign-out and support controls live in several places. | Add shared profile menu and deep link to notification settings. | Show real account and provider state. | Medium |
| Help and support `/help` | Existing FAQ content is static. | Make its navigation and support destination consistent. | Read current explanations for profiles, recommendations and settings. | Medium |
| No recommendation `/no-recommendation` | Uses two real navigation options with little status context. | Keep the intentional empty state and verify choices. | Return to profile or career discovery. | Medium |
| Contact `/contact` | The form only updates local state and never transfers the message. The address is hardcoded and unverified. | Use a configured email compose action with honest unavailable state and labelled fields. | Send through the user's email client only when a support address is configured. | High |
| About `/about` | Public product explanation uses the static layout. | Verify mobile wrapping and current capability wording. | Explain genuine functionality and provide navigation. | Medium |
| Terms `/terms` | Explains responsible AI in its own static layout. | Keep legal and AI guidance easily discoverable. | Open explanations without signing in. | Medium |
| Loading `/loading` | Inline loading design shows a fixed 55% with no calculated progress. | Use an accessible indeterminate status and a recovery link for direct access. | Avoid fictional progress. | High |
| Not found `*` | Inline legacy styles with only a full-page return to home. | Add product-aligned recovery links and route navigation. | Recover from an invalid route. | Medium |
| Admin overview `/admin` | Shows real application totals, no ingestion/delivery health navigation. | Add operation destinations in the admin workspace. | Maintain active administrator access. | High |
| Users `/admin/users` | Role/status updates use a per-row form and table scroll. | Check labels, actionable errors and scroll containment. | Update only as an active administrator. | High |
| Career management `/admin/careers` | Read-only searchable list, with backend mutations protected separately. | Preserve existing catalog controls and avoid placeholder edit buttons. | Review authorized catalog and link to roadmaps. | Medium |
| Roadmap management `/admin/roadmaps` | Reads selected career milestones. | Validate career selector and contained table on phones. | Inspect actual active milestones. | Medium |
| Resource management `/admin/resources` | Read-only list of official links separate from learning provider curation. | Keep review and navigation clearly labelled. | Inspect available resource records. | Medium |
| Learning management `/admin/learning` | Course and lesson edit/publish and YouTube discovery exist, with no persistent job visibility. | Add automatic-source controls, last run, outcome and review status. | Edit and publish verified learning content after review. | High |
| Education management `/admin/education` | Source and announcement forms support manual review and checks. | Surface durable refresh state and official source limits. | Review, publish, reject and mark broken notices. | High |
| Reports `/admin/reports` | Summary export assumes available counts and filterable report rows. | Verify loaded and empty reports and maintain accessible tables. | Export only actual aggregate records. | Medium |

## Interaction inventory

- Student navigation already has a compact desktop preference and native modal drawer. Student workspace toolbar has a breadcrumb and a search link. The bell is currently Dashboard-only. Admin navigation uses a different compact header.
- Filters/forms include authentication, profile wizard, career discovery, compare selector, saved learning, planner and reschedule, knowledge-check radio groups, project evidence, inbox preferences, education filters and admin moderation.
- The course reader loads YouTube, Vimeo or approved direct media only on a deliberate play action. Source links and explicit lesson checkmarks cover external-only lessons. Transcript or caption text is not available to the assistant unless explicitly recorded.
- The current inbox derives several notices on demand, rate-limits official feeds through caching, and stores private read/archive state. It lacks durable channel attempts, retries, and delivery receipts.
- The current learning catalog has manual YouTube import and refresh and periodic provider cache expiry. Current HEC notifications use publicly available publisher metadata. Official review remains necessary wherever reusable discovery or permission could not be established.

## Verification plan

Run the existing browser baseline before changing the shared components. Run the expanded list at mobile, tablet and desktop with local fixtures. Exercise focused form, permission, and failure transitions where fixtures support them. Check the backend suite with an isolated database and use mock transports for external delivery failures and receipts. Keep actual provider credentials and normal production student records outside testing.

## Added and expanded direct views

| Route or direct view | Interaction and access |
| --- | --- |
| `/admin/delivery` | Active administrator delivery totals, paginated outcomes, attempt history and guarded manual retry. |
| `/universities?option=<programme-id>` | Signed-in student's profile-compatible programme detail and official source action. |
| `/search?scope=study` | Signed-in student's university/programme search with country and study-level filters. |
| `/education-updates?opportunity=<opportunity-id>` | Signed-in verified opportunity detail, with the separate official apply action when an approved link exists. |
| `/learning/item/:id?lesson=<lesson-id>` | Signed-in course reader with the requested lesson, checked completion, and permitted playback. |
| `/notifications` preferences | Delivery choices and browser permission within the existing protected page. |

## Browser verification

| Local Edge test | Result |
| --- | --- |
| `node tests/learning-browser-smoke.mjs --route-audit` at 390 px | 64 of 64 route cases passed |
| Same direct-navigation audit at 768 px | 64 of 64 route cases passed |
| Same direct-navigation audit at 1440 px | 64 of 64 route cases passed |
| `node tests/learning-browser-smoke.mjs` | Passed focused student and admin interactions, including 320 px video, notification settings, and programme details |

The route sweep includes public, signed-in, unverified-email, and administrator states, direct details, aliases, and missing records. It checks visible content, the main landmark and horizontal containment together after navigation. An early version read the old document during route transitions and produced inconsistent results. The final sweep used one ready-document snapshot per case. Detailed interaction testing covered representative forms and flows with synthetic identities, simulated provider video and blocked external browser requests.
