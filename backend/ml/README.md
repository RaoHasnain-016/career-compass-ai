# Career recommendation models

## MatchMesh career discovery

The Career Discovery screen (`/career-discovery`) uses the bundled [MatchMesh model](models/matchmesh_ranker.json) and [pathway knowledge base](data/marketplace_pathways.json). It builds a local text index and ranks eligible options with coefficients trained offline from graded profile–pathway judgments. The text features measure links to favorite subjects, skills, interests and study direction. The same feature extractor is used for training and inference, with additional coefficients learned for school-stage profiles.

- `GET /career-discovery/matches` compares a student's saved subjects, skills, interests and study direction with curriculum and occupation knowledge. Results include model fit, supporting profile evidence, skills to explore, source-backed considerations and next steps. For school-stage students, relevant Intermediate streams, portfolios, certificates, technical routes and other pathways compete for the same rankings.
- `GET /career-discovery/catalog` browses or searches the same stage-appropriate options. Search uses the catalog text and the explicit search query.
- Both endpoints apply stage and country constraints before ranking. School-stage results are study or training pathways. Entries link to reference sources. Admission and licensing requirements must be checked with the relevant institution or regulator.

From `backend`, regenerate the artifact and run the tests after updating the catalog or the [judgment dataset](data/matchmesh_judgments.json).

```powershell
python -m ml.train_matchmesh
python -m unittest discover -s tests -p "test_marketplace*.py" -v
```

The trainer fits regularized coefficients on the training families. It selects hyperparameters and the minimum model-fit threshold on the validation families. The artifact records the data and catalog hashes, model coefficients, split counts, and held-out comparison with the earlier catalog-text rank. Hosted inference needs the bundled artifact and matching catalog, and a backend restart after an update. When an artifact is unavailable, Career Discovery remains browsable.

Fit scores estimate relevance to the profile. Reported metrics measure agreement with authored synthetic judgments on explicitly rated options. Counselor-reviewed evaluation and student outcomes are still needed to assess real-world accuracy. The MatchMesh model is independent of the legacy ranking pilot below.

## Supervised ranking pilot

The trainer reads the offline seed catalog and the judged pairs in `data/pilot_profiles.json`. The pilot is synthetic. Its results describe agreement with the pilot labels. Use a separate reviewed evaluation set before enabling model ranking for students.

Run inside the project's backend Python environment from the repository root.

```powershell
cd backend
python -m ml.train_career_ranker
python -m unittest tests.test_career_ranker -v
```

The default artifact directory `backend/ml/artifacts/career-ranker` contains the learned linear weights in JSON, metadata, and evaluation report. The linear trainer and loader use Python's standard library. For a subsequent run, pass `--out ml/artifacts/career-ranker-v2`. Add `--dataset <path>` for a separate dataset with the same schema.

The default model learns pairwise preferences from careers with different ratings for the same student. Training uses normalized grades, academic stage/readiness, subject and skill overlap, career interests, and study preferences. It splits entire scenario groups into training, validation, and held-out testing. The report includes NDCG@3 and Recall@3 for the rule baseline, the raw ranker, and the ranker with the eligibility constraint. Metrics cover the explicitly judged careers only. Per-profile results and split counts help identify stages and countries with limited coverage.

Optional LightGBM experiment

```powershell
python -m pip install -r ml/requirements-ranker.txt
python -m ml.train_career_ranker --algorithm lightgbm --out ml/artifacts/career-ranker-lgbm
```

This writes a native LightGBM text model and requires LightGBM on the inference host too.

On a test backend, enable the supervised ranking pilot with `CAREER_RANKER_DIR` pointed at the artifact directory. Use an absolute path when running outside `backend`.

```powershell
$env:CAREER_RANKER_DIR = (Resolve-Path ml/artifacts/career-ranker).Path
```

Restart the backend after changing the artifact. Use **Preview Trained Ranking** in Recommendations to try the pilot. The endpoints `/recommendations/generate?ranking=model` and `/recommendations/me?ranking=model` return `ranking_source: "trained"` and `model_rank` positions when inference succeeds. Rule-derived percentages and explanations remain available. The eligibility policy keeps careers with unmet prerequisites after immediately actionable paths. A missing or incompatible model uses the rule order. After changing profile details, generate new recommendations to refresh their stored explanations and eligibility.

**Personalized Order** uses bookmarks immediately to prioritize eligible or nearly eligible paths for that student. Bookmarks stay scoped to the student and influence the ordering at request time. Training the model requires a separate reviewed and versioned dataset.

To improve the model, collect explicitly rated paths from reviewers with consent and limit records to necessary profile features and anonymous IDs. Retrain and evaluate a new artifact offline. Profile edits, the current career catalog, and official source refreshes are available at inference time. Stored feedback only affects learned weights after it has been reviewed and added to a versioned training set.
