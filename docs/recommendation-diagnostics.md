# Career match calculation and dashboard states

## Pipeline

The dashboard reads stored results from `GET /recommendations/me`. Saving a profile records the student's inputs and an update notification. The application calculates a new set of career matches through the explicit `POST /recommendations/generate` action. A completed profile can therefore have no saved matches. Retiring all previously matched careers can also leave a student with no visible matches.

The generator still uses `generate_recommendation_analysis` with the existing academic, interests, skills, subjects, and preference components. It persists the evidence and scores for the signed-in student in the recommendations table. Reads filter for active careers and keep the newest result for each career. The dashboard identifies the highest valid saved score and retains the selected career separately. Zero is a valid recorded score.

School students are routed to study pathways at both the read and generation endpoints. This is a distinct education-stage outcome, so the dashboard offers study pathways in the metric rather than a percentage. For other students, a profile, an active career catalog, and a successful calculation are distinct conditions. Missing profile inputs can reduce the evidence used by the existing scorer. The profile completion indicator describes saved fields.

## Student states

`GET /recommendations/me` adds a `match_status` object while retaining existing ranking fields. Its states are:

| State | Meaning |
| --- | --- |
| `available` | The server has saved matches for active careers. `generated_at` reports the most recent listed result when its timestamp is known. |
| `study_pathways` | The school-stage account uses the existing pathway workflow. |
| `profile_required` | There is no existing student profile or current result. |
| `awaiting_calculation` | The profile and active catalog exist and no current matches are stored. |
| `catalog_empty` | The catalog has no active careers to calculate. |

An empty result includes missing evidence fields where a profile exists. These are guidance for a stronger calculation. A successful calculation returns the new saved rows and metadata. The dashboard uses that response immediately, offers recalculation for existing results, and keeps the last successful score visible in the career card if a recalculation fails. Loading failures get a retry action and leave independent dashboard sections available. Match responses are private and use `no-store`.

## Administrator diagnostics

The Reports page requests `GET /admin/recommendation-diagnostics`. The endpoint requires an active administrator. It returns total active careers and four aggregate student counts for missing profiles, school pathways, current stored matches, and profiles without current matches. Archived careers and inactive users do not count. Multiple rows for one career cannot inflate the student totals. The response contains no student identifiers or profile values.

Diagnostics reflect current records. The schema has no persistent generation failure log or profile-version field. The date provides the generation time when it was recorded. Students can explicitly recalculate after changing their profile. No migration is required for these changes.

## Verification

The 41 recommendation-focused backend tests passed against synthetic fixtures. These include the generated-score response and commit, school routing, empty catalog, missing profile, and restricted aggregate diagnostics. The eight focused Node tests passed, including unavailable and zero-valued scores. The frontend production build passed.
