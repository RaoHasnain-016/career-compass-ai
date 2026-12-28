# Global occupation catalog

Career Discovery now has two separate evidence layers:

1. **Verified study pathways** come from `backend/ml/data/marketplace_pathways.json`. The existing MatchMesh logic applies profile stage, country, domain, and evidence gates to these pathways.
2. **Global occupation exploration** comes from the ESCO occupation taxonomy. It broadens the occupation vocabulary and exposes associated skills, but it does not state that a student can enter a course or practise a regulated occupation in their country.

ESCO publishes machine-readable occupation and skill information and an API. The official English v1.2.1 CSV archive is downloaded only by the operator import command; user page requests read the local database. See [ESCO download](https://esco.ec.europa.eu/en/use-esco/download) and [ESCO API](https://esco.ec.europa.eu/en/use-esco/use-esco-services-api/esco-web-service-api). ESCO is a European taxonomy with international use; it is not a country admissions authority.

## Local import

Apply `database/migrations/20261226_global_occupations.sql` to the intended local or staging database first. From the `backend` directory, run a dry run:

```powershell
python -m ml.sync_global_occupations
```

Then, only after checking that the backend environment points at the intended non-production database, run:

```powershell
python -m ml.sync_global_occupations --apply
```

The command validates the versioned archive checksum, joins occupations to ISCO groups and associated skills, and upserts records in one database transaction. It does not delete records if an API page is absent. It does not update MatchMesh weights or claim to train itself.

## Trained profile ranking

Career Discovery → Analyze my profile puts the highest-ranked ESCO occupation first in a separate long-term exploration section. The model uses saved subjects, interests and skills. It learns how much weight to give title, alias, description and associated skill signals, including exact skill labels. Blank profiles do not get personalized matches. The relevance score is a relative signal, not a probability.

The bundled `backend/ml/models/esco_ranker.json.gz` was trained on the English ESCO 1.2.1 release, without student records. The split holds out entire occupation IDs: 2,148 for fitting, 306 for blend selection and 585 for testing, with 77,328 pairwise training comparisons. The comparison asks whether the source occupation is retrieved among 3,039 entries, using synthetic three-label profiles and the same query and candidate set for both methods. In the mixed cohort (two listed skills and one removed), top-1 rose from 25.6% to 32.5% and top-3 from 45.5% to 57.3%. In the listed cohort, top-3 rose from 81.5% to 83.6%; in the removed cohort, from 3.9% to 6.7%. Related interests not expressed as known skills remain difficult to match, and these results do not establish accuracy on real students or identify the only suitable career.

To reproduce, use the same pinned ESCO archive and run from `backend` with NumPy installed:

```powershell
python -m ml.train_esco_ranker --archive PATH_TO_ESCO_ZIP
python -m unittest tests.test_occupation_ranker tests.test_career_discovery_api
```

The backend uses the bundled artifact without NumPy at request time. If the artifact isn't available, browsing remains available without personalized scores.

## Recommendation boundaries

- The global ranker only scores matching-version ESCO records. The verified study pathway ranker remains independent.
- The school-stage MatchMesh gate remains in place for actionable pathway recommendations. A global occupation suggestion is a possible longer-term destination, not the student's next qualification.
- Local admission requirements, subject combinations, professional registration, legal practice, clinical practice, and licensing must be attached to a country-specific official source before they can be presented as verified. Do not infer these from a global taxonomy record.
- Existing curated country pathways remain the only country-scoped study routes until each additional country pack has been reviewed against official education and regulator sources. An occupation record alone cannot activate a route.
- Profile similarity and new occupation data do not retrain the offline MatchMesh ranker. Any model training requires a versioned, reviewed dataset and offline evaluation.

## Extending country coverage safely

For each country and education stage, maintain a reviewed route record with: country code, current stage, next qualification, accepted prior qualifications, subject prerequisites, marks/grade criteria, institution or regulator, primary source URL, date checked, reviewer, and scope/limitations. Keep unknown requirements as unknown. Activate routes only after a human review of the official source and preserve the source version/date for later re-checking.

Useful complementary datasets include [ILO ISCO-08](https://www.ilo.org/publications/international-standard-classification-occupations-2008-isco-08-structure) for a global occupation hierarchy and [O*NET](https://www.onetcenter.org/database.html) for detailed US-specific occupation and worker-skill data. These should be added as separate provenance-aware adapters, not blended as if their country scope were interchangeable.

