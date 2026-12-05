# Career recommendation engine audit

## Audit finding

The pathway explorer already reads a student's stage, country, profile signals, and a curated progression graph. This was separate from individual career matches, which stored each career's ranking at calculation time. The dashboard and chatbot could reuse an older selected career, and the Learning Hub could rank material from several older career rows. Subject matching used phrase containment, which let a broad subject such as science match a narrower topic such as computer science. A weak subject could contribute six ranking points, more than a direct subject match. Shared skills such as communication and teamwork could carry learning recommendations from unrelated pathways. Missing course stage metadata was treated as suitable for every stage.

The supplied Pakistan Matric health profile now produces two primary study routes, Allied Health HSSC and FSc Pre-Medical. Its matched dashboard resources are Biology Foundations and Introduction to Anatomy and Physiology. Their catalog entries are beginner resources tagged for school study. Weak computer science, mathematics, arts, and social studies do not introduce courses from those domains.

## Ranking behavior and safeguards

The versioned strategy context-gates-v2 retains the existing individual career score components. They are grade and education stage, 20 points; interests, 25; existing skills, 25; favorite subjects, 20; and recorded preferences, 10. The maximum is capped at 100. The earlier unrestricted calculation could let generic skill overlap increase an unrelated career's score. The versioned stage and domain filter now limits which careers enter that calculation. A skill-only model fit is not accepted as career evidence.

Pathway options continue to use the installed MatchMesh ranker and its existing catalog features. Before ranking, the system applies stage, country, and profile-domain gates. Missing academic context produces an empty provisional state with a prompt to add profile information. Mixed domain interests produce a clarification prompt. Clearly named interdisciplinary pathways require evidence for both domains.

Grade conversion recognizes the profile's stated GPA scale. Missing grades no longer become evidence that a stated minimum has been met. Catalog rows without a stated grade threshold do not claim the student's grades meet an admission requirement. Career match scores remain profile-fit scores, not probabilities or validated career aptitude.

Learning recommendations use a separate ranking function. Profile-specific courses must have reviewed or verified metadata, an education stage, topic skills, and a matching profile domain, pathway gap, or assessment direction. Advanced learning requires declared prerequisites that the student has recorded. Weak subjects provide a small supporting signal and cannot establish relevance by themselves. Profile-specific recommendations with missing stage metadata are held out. The general learning catalog remains available from Learning Hub browsing.

Assessment answers are three short interest and scenario questions. The first question lists the domains inferred from the student's profile first. Later questions depend on the chosen domain and ask about a stage-appropriate task and self-reported experience. This instrument records exploration preferences. It is not a validated aptitude test. Answers are stored under the student's existing profile record, scoped to stage, country, and qualification. Existing editable preferences remain visible without the private answer payload.

## Pathway, resource, and chatbot connections

The existing progression graph still connects the student's current stage to next qualifications, later study branches, and career outcomes. Pathway resource requests now use the first matched path for the student's stage. Dashboard learning uses that same path. Chatbot career results now filter stale career rows against the current profile domain and education stage.

Learning videos still come from the existing verified stored-video catalog, configured starter lessons, and optional live YouTube retrieval for an uncovered skill. Live retrieval still depends on its existing environment configuration and network access. The synthetic profile tests validate domain and pathway selection. They do not measure the relevance or freshness of live YouTube search results.

Students can report relevant, not interested, already known, too easy, too advanced, wrong stage, or explore on a learning item. Feedback is stored in the existing per-user course state, can be cleared, and remains private. Existing recommendation feedback values and data tables are unchanged.

## Regression profile results

All tests use synthetic profiles and local catalog data.

| Case | Expected route or state | Observed |
| --- | --- | --- |
| A, Pakistan Matric health and science | Health study routes, beginner biology and anatomy resources | Allied Health HSSC and FSc Pre-Medical. Biology Foundations and introductory anatomy |
| B, FSc Pre-Medical | Health pathways and senior-secondary learning | Senior health/allied route. Biology foundations |
| C, FSc Pre-Engineering | Engineering pathway and relevant technical learning | Engineering entry route. Circuits reference |
| D, ICS | Computing pathway and introductory computing learning | Computing entry route. Introductory Python resource |
| E, ICom | Finance pathway and accounting learning | Finance/logistics route. Accounting foundations |
| F, undergraduate Computer Science | Degree-level computing options and technical resources | Software development route. SQL and programming learning |
| G, undergraduate Business | Business options and finance or analytics resources | Fraud operations and procurement routes. Budget project and business learning |
| H, conflicting health and computing interests | Preserve both options and request clarification | Health and computing routes retained. Assessment offered |
| I, incomplete profile | Request profile details and withhold personalized rankings | No ranked pathways or personal learning recommendations |

## Files changed for this work

- backend/app/services/recommendation_profile.py defines normalized student context, education stage, country, and domain gates.
- backend/app/services/career_assessment_service.py selects, scopes, stores, and interprets assessment answers.
- backend/app/services/marketplace_matching_service.py applies pathway eligibility and profile-domain constraints before learned ranking.
- backend/app/services/recommendation_service.py uses normalized academic stage and grade scales.
- backend/app/services/learning_service.py filters and ranks personal learning against profile context, resource metadata, prerequisites, and feedback.
- backend/app/routes/recommendation_routes.py, profile_routes.py, and chatbot_routes.py connect assessment, filtered matches, and current context.
- frontend/src/pages/CareerAssessment.jsx and frontend/src/styles/career-assessment.css implement the student assessment screen.
- Dashboard, pathway, resource, and recommendation components use the same current context.
- backend/tests/test_contextual_recommendations.py and focused existing test files cover the synthetic cases.

## Verification boundary

The verification run uses a local in-memory SQLite database, no API credentials, synthetic profiles, the committed pathway graph, and the existing curated learning catalog. It does not use production student records, contact production services, verify current admissions rules, validate the aptitude quality of assessment questions, or confirm remote deployment. Country-specific pathways should be checked with the linked local institution and regulator sources before students make admissions decisions. The resource catalog is still small, so an empty personalized shelf can be more accurate than a large generic one.
