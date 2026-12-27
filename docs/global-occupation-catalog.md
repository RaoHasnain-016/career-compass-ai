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

## Recommendation boundaries

- The global search ranks imported occupation records by normalized profile-term overlap for exploration. This is a transparent retrieval signal, not a trained probability, prediction accuracy, or eligibility score.
- The school-stage MatchMesh gate remains in place for actionable pathway recommendations. A global occupation suggestion is a possible longer-term destination, not the student's next qualification.
- Local admission requirements, subject combinations, professional registration, legal practice, clinical practice, and licensing must be attached to a country-specific official source before they can be presented as verified. Do not infer these from a global taxonomy record.
- Existing curated country pathways remain the only country-scoped study routes until each additional country pack has been reviewed against official education and regulator sources. An occupation record alone cannot activate a route.
- Profile similarity and new occupation data do not retrain the offline MatchMesh ranker. Any model training requires a versioned, reviewed dataset and offline evaluation.

## Extending country coverage safely

For each country and education stage, maintain a reviewed route record with: country code, current stage, next qualification, accepted prior qualifications, subject prerequisites, marks/grade criteria, institution or regulator, primary source URL, date checked, reviewer, and scope/limitations. Keep unknown requirements as unknown. Activate routes only after a human review of the official source and preserve the source version/date for later re-checking.

Useful complementary datasets include [ILO ISCO-08](https://www.ilo.org/publications/international-standard-classification-occupations-2008-isco-08-structure) for a global occupation hierarchy and [O*NET](https://www.onetcenter.org/database.html) for detailed US-specific occupation and worker-skill data. These should be added as separate provenance-aware adapters, not blended as if their country scope were interchangeable.

