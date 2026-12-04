# Education Updates and Notifications

The student [Education Updates](/education-updates) page offers a profile-scoped feed, filters, private saved notices and a Copilot link that sends the opportunity ID. The backend applies the same availability checks when opening a bookmarked link or grounding a Copilot answer. The [Notifications](/notifications) page uses the same authenticated inbox as the dashboard bell. Students can mark items read, archive or restore them, choose categories and set in-app deadline reminders. Saved and archived state belongs to the signed-in student.

## Official sources

| Registry entry | Access method |
|---|---|
| Higher Education Commission Pakistan | Existing public announcements feed through the career-news service. [HEC Announcements](https://www.hec.gov.pk/english/HECAnnouncements/Pages/Announcements.aspx) |
| HEC Education Testing Council | Manual source review. [ETC Announcements](https://www.hec.gov.pk/english/services/students/etc/Pages/Announcements.aspx) |
| NUST Undergraduate Admissions | Manual source review. [NUST Admissions](https://ugadmissions.nust.edu.pk/) |
| University of the Punjab | Manual source review. [Official Admissions Notices](https://pu.edu.pk/home/admission_notices) |

The source registry seeds the official links without seeding notices or dates. HEC imports require a successful source response and a checked timestamp within 24 hours. The career-news service reuses its bounded cache and reports source failures. If the source is unavailable, previously verified entries remain eligible until their cache lifetime or official listing expiry. HEC listing expiry is kept separate from the application deadline.

## Admin workflow and expiry

At `/admin/education`, register the publisher and add a draft with its official link, summary, eligibility and any explicitly published dates. Use the student stages of eligible applicants. For example, an undergraduate admissions offer may target current higher-secondary or diploma applicants if the notice confirms they can apply. A country on a notice is an audience restriction. Leave it empty for an international opportunity that accepts students from any supported country. Enter institution and qualifications only when the notice restricts applicants to those groups.

Open the notice, confirm that the publication and eligibility details are accurate and save a review note. Review actions publish, reject, mark a broken link or return an item to draft. Edits also return the notice to draft. Verified manual notices require review every 30 days. The URL is normalized to suppress tracking variants. Reachability checks use the built-in publisher host list without following redirects, while admins can open additional registered publishers in a browser. A successful reachability check still requires a human content review.

An application deadline is an optional calendar date. Pakistan publisher opportunities expire at the end of that date in Asia/Karachi. Other publisher dates use UTC until publisher-specific timezone configuration is available. In-app reminders use each student's IANA timezone and selected intervals, initially seven, three and one days before the stated date. The inbox only creates a reminder while the opportunity is active and verified. The reminder identity includes the date and interval so reading or archiving it persists across refreshes.

## Notification sources

- Verified education opportunities, including admissions, scholarships, entry tests, events and official deadlines.
- Published career news matched to academic level, selected career, interest and country where applicable.
- Profile activity, recommendation activity, platform releases and recently published learning recommendations.
- Verified course completions and skill-gap learning suggestions backed by the Learning Hub catalogue.

An explicit roadmap check creates one private notice for the authenticated student and active milestone. The dashboard's roadmap checkmarks still use device storage. New lesson alerts require a reviewed curated or manual course republished after adding the lesson and pre-existing student activity on that course. Legacy lessons and imported provider changes have no publication alerts. External email and push delivery need separately authorized services. In-app delivery is evaluated when the workspace requests the inbox.

## Schema and verification

The additive migration is `database/migrations/20261204_education_updates.sql`. The app initializes the same tables in its regular PostgreSQL startup path. Deployments that skip startup schema setup should apply the migration first.

Run the focused suite from `backend` with `python -B -m unittest discover -s tests -p test_student_updates.py`. The API tests use SQLite, synthetic records, mocked Firebase authentication and mocked feed responses. They cover stage and expiry filtering, archive and saved-item ownership, deadlines and timezone settings, admin permissions, draft publication, URL deduplication and broken-link removal.
