# Advanced Phase 3 implementation and release verification

The existing Career Compass AI application remains the frontend and backend for these changes. The complete route inventory and per-screen findings are in [the screen audit](advanced-phase-3-audit.md).

## Student and admin changes

| Workflow | Before | After |
| --- | --- | --- |
| Navigation and page states | Search and breadcrumbs were shared. Only the dashboard displayed the bell and account link. The standalone loading screen showed a fixed percentage. | Shared search, an unread bell, and a keyboard-accessible account menu use the existing compact sidebar and mobile drawer. The route error boundary offers retry and recovery, and loading states use an indeterminate indicator. |
| Dashboard | Career and learning metrics were already separate. The dashboard linked to a planner and the education area. | When records are available, it shows the next available planned lesson, the oldest upcoming verified deadlines, and other recent announcements. Separate readiness, match, learning, practice, profile, and roadmap measures remain in use. |
| Learning and video | Profile-based recommendations, saved learning, late-session playback resume, and explicit lesson completion already existed. | Separate video and playlist sections and dated recent catalog additions. A scheduled source worker creates reviewable drafts, and the learning admin screen shows sync state and counts. Video still uses approved YouTube, Vimeo, and direct HTTPS MP4/WebM sources with an authorized external fallback. |
| Search and study | Search covered the learning catalog, careers, and education opportunities. Study programmes were shown on a separate page. | Search also includes the profile-relevant study programme catalog. Stable source-based programme references open direct details. Education search includes location, university and deadline range filters. The student education feed can sort matching dated notices by the nearest deadline. |
| Copilot and planning | The assistant had course, lesson, and official-opportunity context. | Explicit next-lesson, weekly plan, and assessment preparation actions ground answers in recorded curriculum, private progress, and real planner settings. A suggested week stays a suggestion until the student saves it. Answer keys and unavailable video transcripts stay outside replies. |
| Notifications | Inbox, read status, archive, preferences and verified deadline reminders existed. | Real eligible events are materialized in a durable queue. Students have inbox topics and consent-based channel controls. Active admins can monitor, inspect attempt history, and manually retry eligible failed sends. |
| Public support | Contact form produced a local success message. | The support route opens the student's email application only when the site has a configured address. The fallback links to the existing help centre. |

## Content sources and approval

| Source | Profile and catalog use | Cadence and approval |
| --- | --- | --- |
| W3C Blog and freeCodeCamp News | Official RSS title, URL, publisher date and permitted metadata create article drafts. Ownership, size bounds, metadata validation and canonical deduplication run before writes. | Checks successful sources every 12 hours. Temporary failures use retry backoff from 5 minutes up to 6 hours. An active administrator reviews and publishes drafts. [W3C official RSS](https://www.w3.org/blog/feed/) · [freeCodeCamp official RSS](https://www.freecodecamp.org/news/rss/) |
| YouTube Data API | Optional allowlisted channel playlist discovery, ordered lesson metadata, and refresh of existing imports. It uses the existing media availability and embed logic. | Requires the existing YouTube API key and configured approved channel IDs for automatic discovery. Imported playlists remain drafts until reviewed. Stale API-managed data is subject to provider caching rules. [YouTube Developer Policies](https://developers.google.com/youtube/terms/developer-policies) |
| HEC official announcements | Bounded public connector persists verified matching announcements and retains valid records when a refresh temporarily fails. It preserves the official publisher date and any explicitly verified application deadline. | Successful HEC runs recur every 15 minutes. Temporary failures schedule retries. A provider listing expiry does not establish an application deadline. [Education operations](education-updates.md) |
| HEC ETC, NUST, University of the Punjab, and international sources | Registered official sources can be added and reviewed by staff. The curated study directory checks known official programme pages. The existing Harvard CS50, OpenStax, MDN and Microsoft learning materials retain their publisher links. | Automatic discovery depends on a usable authorized feed or the publisher's permission. Staff handle the remaining sources with manual review. |

Provider publication, catalog publication, and the most recent verification date are separate. The recent learning rail covers items first added to the approved catalog in the last 30 days. It uses the stored catalog addition date, including the creation date for curated items inserted as already approved. Its badge refers to that catalog window. No popularity or engagement ranking is inferred.

Public-source verification used the actual provider responses with empty disposable databases. W3C returned 25 accepted article records and freeCodeCamp returned 10. All 35 stayed in draft. The HEC check imported one qualifying current notice. These are verification counts, and approved production publishing is a separate action.

## Delivery guarantees and permissions

Notification events reuse stable inbox identifiers, linked to one user and one channel. Worker scans derive events from real course and account actions, verified notices, and timezone-aware deadline reminders. Transactional claims, bounded leases, per-attempt history, retry backoff, and idempotency keys protect delivery when a worker fails or retries. The worker rechecks current eligibility and consent before a send. Database storage is an in-app delivery. A provider HTTP acceptance is recorded as sent. Email requires a verified signed provider receipt before its status becomes delivered. Browser push acceptance has no independent display receipt.

In-app delivery uses the existing database. Email uses an optional approved Resend configuration and verified account addresses. Browser push uses an optional VAPID configuration and permitted gateways, with explicit browser consent. Push lock-screen text is generic and each account has one active browser subscription. Mobile push needs a separate application integration. Provider credentials belong in server-side deployment settings. [Configuration and retry behavior](notification-delivery.md)

Resend distinguishes acceptance from delivery to the recipient's mail server. The application uses the configured provider event for email confirmation. The reviewed Web Push package is optional and accepts standard browser subscription keys. [Resend event types](https://resend.com/docs/webhooks/event-types) · [pywebpush release documentation](https://pypi.org/project/pywebpush/2.5.0/)

## API and schema

| Surface | Additive change |
| --- | --- |
| Learning admin | `GET /learning/admin/sync` reports state and counts. `PUT /learning/admin/sync/{id}` controls automatic refresh. `POST /learning/admin/sync/{id}` queues a bounded refresh. |
| Learning catalog | Adds `catalog_added_at` for publication-based recency. Student recommendation scoring and Career Match remain independent. |
| Education and universities | `GET /student-updates/education` accepts `location`, `university`, `deadline_from`, `deadline_to`, and `sort=deadline`. Detail includes a separately validated official application link when available. University programme references use stable IDs based on catalog metadata. |
| Notification preferences and attempts | `GET/PUT /student-updates/notification-channels`, `PUT/DELETE /student-updates/notification-channels/push`, `GET /admin/notification-delivery`, `GET /admin/notification-delivery/{id}/attempts`, and `POST /admin/notification-delivery/{id}/retry`. |
| Provider receipts | `POST /notification-webhooks/resend` validates the signed receipt and updates the matching attempt. It stays unavailable unless configured. |

The education sync migration extends existing source and opportunity records and adds a verified-deadline index. The learning sync migration adds source state, leases, and outcome counters. The notification migration adds events, deliveries, attempts, browser subscriptions, and a scan cursor and extends the existing preferences row. New PostgreSQL tables use row-level security. Existing API authentication and account ownership remain in force. Source paths are fixed or approved, publisher links are validated, admin writes require an active administrator, and delivery reports omit recipient addresses, subscription secrets, and raw provider responses.

## Local verification

- The complete backend unittest suite passed 305 tests, and all 19 frontend Node tests passed. The Vite 8.0.10 production build completed. The standard fixtures use private synthetic records, in-memory databases, and stubbed external providers.
- The local browser workflow test passed at widths down to 320 px. It exercised workspace search, official education detail, notification preferences and permission denial, admin source refresh and retry, video resume and error fallback, planner rescheduling, private portfolio actions, and scoped assistant prompts.
- The direct-navigation browser sweep passed all 192 cases across 390, 768, and 1440 px. It covered route content, primary landmarks, horizontal containment, redirects, and access states. The [screen audit](advanced-phase-3-audit.md) records the full inventory.
- The PostgreSQL 18 smoke applied all three advanced migrations twice to a fresh local database. It verified that concurrent workers did not claim the same delivery, provider acceptance remained sent, attempt history was recorded, and an unprivileged database role could not read private notification records. The disposable listener was stopped afterward.
- Delivery regression fixtures cover source and audience eligibility, reminders, course publication and completion, private read markers, duplicate events, expired worker leases, temporary and permanent provider failures, stable retries, signed receipts, email revocation, and rejected browser subscriptions. Firebase and provider responses were simulated for those checks.
- The pinned optional Web Push library produced an authenticated, encrypted payload with synthetic keys. An HTTPX fixture gateway accepted it as sent. The browser test also declined a simulated permission request and exercised email opt-in and opt-out, delivery history, and the admin retry flow. No external notification was sent.

The existing learning-relevance benchmark covered eight labelled profiles and 17 curated catalog records. It produced precision@3 of 0.833, recall@3 of 0.673, nDCG@3 of 0.948, and zero duplicate recommendations. This measures retrieval against fixture labels. It gives no estimate of career prediction accuracy or student outcomes.

## Performance

These are local, single-client FastAPI TestClient measurements with SQLite fixtures and stubbed authentication. Each route ran three warmups and 20 measured requests on Windows using Python 3.13. The timings use a monotonic counter and inclusive p95.

| Local API | Median | p95 |
| --- | ---: | ---: |
| Learning Hub | 49.19 ms | 59.96 ms |
| Learning catalog filtered for Python | 26.87 ms | 38.91 ms |
| Notification inbox | 37.51 ms | 51.54 ms |
| Education feed sorted by deadline | 27.17 ms | 31.95 ms |

The dashboard loads plan and education sections independently. The inbox shares a short in-memory cache scoped to the current account. Search divides results by source and applies bounded batches, and education reads use persisted results. These checks do not establish production latency, concurrent capacity, or third-party playback speed.

## Release instructions

1. Build and test the reviewed revision in an isolated environment. Configure an authorized test Firebase account to verify signed-in flows. Leave optional channels off until the corresponding provider is approved and configured.
2. Apply `20261204_education_updates_sync.sql`, `20261204_learning_content_sync.sql`, and `20261204_notification_delivery.sql` after the existing Phase 3 schema. The long-running FastAPI lifespan can also apply its compatible schema setup. Verify the worker has the expected database access.
3. On staging, check the scheduled source workers, moderation flow, verified deadline filters, private delivery settings, and actual authorized playback. Verify credentials and signed receipts before enabling optional email. Verify consent and device receipt before enabling browser push.
4. Publish through the existing GitHub and Sydney EC2 process after approval. Check public application and database health, authenticated student and admin routes, and the content and delivery dashboards. Existing EC2 automation triggers on a change to GitHub `main`.

Set the public build variable `VITE_SUPPORT_EMAIL` only if an authorized support inbox exists. The approved feeds do not require YouTube credentials. YouTube discovery uses `YOUTUBE_API_KEY` and `LEARNING_YOUTUBE_CHANNEL_IDS`. Optional notification settings are listed in [notification delivery](notification-delivery.md). Production traffic capacity, external notification delivery, and signed-in production playback are separate verification items.
