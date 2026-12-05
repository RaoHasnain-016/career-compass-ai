# Education Updates and Notifications

The student [Education Updates](/education-updates) page offers a profile-scoped feed with category, location, university and inclusive deadline filters. The default order is recent publication. `GET /student-updates/education?sort=deadline` selects verified active notices with known deadlines and orders them by the nearest date. Selecting a title opens its shareable detail view. The page links to the original publisher and shows a separate application action when an administrator has recorded a registered official portal link. The backend applies the same availability checks when opening a bookmarked link or grounding a Copilot answer. Saved and archived state belongs to the signed-in student.

## Official sources

| Registry entry | Access method |
|---|---|
| Higher Education Commission Pakistan | Existing public announcements feed through the career-news service. [HEC Announcements](https://www.hec.gov.pk/english/HECAnnouncements/Pages/Announcements.aspx) |
| HEC Education Testing Council | Manual source review. [ETC Announcements](https://www.hec.gov.pk/english/services/students/etc/Pages/Announcements.aspx) |
| NUST Undergraduate Admissions | Manual source review. [NUST Admissions](https://ugadmissions.nust.edu.pk/) |
| University of the Punjab | Manual source review. [Official Admissions Notices](https://pu.edu.pk/home/admission_notices) |

The source registry seeds publisher links. The HEC connector reads the existing public SharePoint listing with bounded requests, no redirects or logins, and a 24-hour maximum cached age. HEC listing expiry is kept separate from the application deadline. The ETC, NUST and Punjab University URLs were confirmed on the publishers' own sites. Their admissions and notice links use manual review because an approved automated feed for this integration was unavailable. [HEC Announcements](https://www.hec.gov.pk/english/HECAnnouncements/Pages/Announcements.aspx) · [SharePoint REST lists](https://learn.microsoft.com/en-us/sharepoint/dev/sp-add-ins/working-with-lists-and-list-items-with-rest)

## Refresh and source health

The existing FastAPI service checks persisted HEC work every minute, starts the initial refresh at startup and schedules another run 15 minutes after success. Temporary failures retry after two minutes and back off up to 15 minutes. The scheduler takes a database lease before calling the provider. Other app processes skip claimed work, and a stale worker cannot replace the result of a newer claim. The Education Updates list reads the database without waiting for the source network request.

The Sources admin tab shows the last verified refresh, last failure, next attempt, and counts from the last successful run. The manual refresh uses the same lease and rate limit. A failed attempt preserves previously verified data for its remaining verification window. Active sources with a last successful refresh older than 24 hours need a new publisher response before their automatically imported notices reappear. Deployments without a long-running FastAPI process can use the authorized manual refresh.

On 4 December 2026 at 11:16 PM Pakistan time, one direct request to the public HEC connector returned one qualifying notice. An empty disposable SQLite database imported that record with zero duplicate or rejected candidates. This count reflects the isolated check.

## Admin workflow and expiry

At `/admin/education`, register the publisher and add a draft with its official link, summary, eligibility and any explicitly published dates. The optional application URL must use an enabled registered publisher host. Register a separate portal source if the admission form uses a different host. Use the student stages of eligible applicants. For example, an undergraduate admissions offer may target current higher-secondary or diploma applicants if the notice confirms they can apply. A country on a notice is an audience restriction. Leave it empty for an international opportunity that accepts students from any supported country. Enter institution and qualifications only when the notice restricts applicants to those groups.

Open the notice, confirm that the publication and eligibility details are accurate and save a review note. Review actions publish, reject, mark a broken link or return an item to draft. Edits also return the notice to draft. Verified manual notices require review every 30 days. The URL is normalized to suppress tracking variants. Reachability checks use the built-in publisher host list without following redirects, while admins can open additional registered publishers in a browser. A successful reachability check still requires a human content review.

An application deadline is an optional calendar date. Pakistan publisher opportunities expire at the end of that date in Asia/Karachi. Other publisher dates use UTC until publisher-specific timezone configuration is available. In-app reminders use each student's IANA timezone and selected intervals, initially seven, three and one days before the stated date. The inbox only creates a reminder while the opportunity is active and verified. The reminder identity includes the date and interval so reading or archiving it persists across refreshes.

## Notification sources

- Verified education opportunities, including admissions, scholarships, entry tests, events and official deadlines.
- Published career news matched to academic level, selected career, interest and country where applicable.
- Profile activity, recommendation activity, platform releases and recently published learning recommendations.
- Verified course completions and skill-gap learning suggestions backed by the Learning Hub catalogue.

An explicit roadmap check creates one private notice for the authenticated student and active milestone. The dashboard's roadmap checkmarks still use device storage. New lesson alerts require a reviewed curated or manual course republished after adding the lesson and pre-existing student activity on that course. Legacy lessons and imported provider changes have no publication alerts. External email and push delivery need separately authorized services. In-app delivery is evaluated when the workspace requests the inbox.

## Schema and verification

Apply `database/migrations/20261204_education_updates.sql` and then `database/migrations/20261204_education_updates_sync.sql` on installations that skip startup schema setup. The second migration adds source health and schedule fields, a nullable official application URL, and a partial deadline index. The regular PostgreSQL startup path applies the same additive changes.

Run `python -B -m unittest discover -s tests -p test_student_updates.py` and `python -B -m unittest discover -s tests -p test_education_maintenance.py` from `backend`. The focused suites passed 23 tests covering scoped filtering with known and unknown deadlines, a provider-free list request, registered application links, draft publication, saved-item ownership, maintenance leases, persisted retries and last-known-good data. A disposable PostgreSQL 18 instance also verified repeatable migration, startup schema setup, row-level security, the partial deadline index, filtered reads and refresh claims.
