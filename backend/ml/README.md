# Career recommendation models

## MatchMesh career discovery

The Career Discovery screen (`/career-discovery`) uses the bundled [MatchMesh model](models/matchmesh_ranker.json) and [pathway knowledge base](data/marketplace_pathways.json). It builds a local text index and ranks eligible options with coefficients trained offline from graded profile–pathway judgments. The text features measure links to favorite subjects, skills, interests and study direction. The same feature extractor is used for training and inference, with additional coefficients learned for school-stage profiles.

- `GET /career-discovery/matches` compares a student's saved subjects, skills, interests and study direction with curriculum and occupation knowledge. Results include model fit, supporting profile evidence, skills to explore, source-backed considerations and next steps. For school-stage students, relevant Intermediate streams, portfolios, certificates, technical routes and other pathways compete for the same rankings.
- `GET /career-discovery/catalog` browses or searches the same stage-appropriate options. Search uses the catalog text and the explicit search query.
- Both endpoints apply stage and country constraints before ranking. School-stage results are study or training pathways. Entries link to reference sources. Admission and licensing requirements must be checked with the relevant institution or regulator.

The Recommendations screen uses `GET /recommendations/pathways` for the signed-in student's ranked starting points. [Pathway progressions](data/pathway_progressions.json) link these catalog entries to later study and career outcomes. The API orders branches by their connection to the student's profile, omits listed skills from learning gaps, and keeps conditional scenarios separate. Progression links can be revised independently of the ranking catalog and model artifact. Run `test_pathway_recommendations.py` after changing links or conditions.

From `backend`, train and evaluate a candidate when the [judgment dataset](data/matchmesh_judgments.json) changes.

```powershell
python -m ml.train_matchmesh --output ml/artifacts/matchmesh-v1.1.0.json --reference ml/models/matchmesh_ranker.json
python -m unittest discover -s tests -p "test_matchmesh*.py" -v
python -m unittest discover -s tests -p "test_marketplace*.py" -v
```

The trainer fits regularized coefficients on the training families. It selects regularization, pairwise loss weight, stage balancing and the minimum model-fit threshold on the validation families. The artifact records the data and catalog hashes, coefficients, split counts, and held-out comparisons. Hosted inference needs a bundled artifact that matches the catalog. If the catalog changes, retrain before replacing the runtime artifact and restart the backend to load it. When a compatible reference artifact is unavailable, omit `--reference`. Career Discovery remains browsable when the ranking model is unavailable.

### Candidate evaluation

Version 1.1.0 was trained on 70 scenario families and selected from 24 settings on 18 validation families. The selected candidate used L2 regularization of 0.08, pointwise loss, and a minimum fit of 0.32. The comparison uses the same evidence requirement and ranked-list evaluation for both models. Each model uses its saved fit threshold.

| Held-out benchmark | Metric | Shipped model 1.0.0 | Candidate 1.1.0 |
| --- | --- | ---: | ---: |
| All 32 profiles | nDCG@3 | 0.87577 | 0.87545 |
| All 32 profiles | Best judged label at rank 1 | 27 / 32 | 27 / 32 |
| All 32 profiles | Recall@3 | 0.70298 | 0.70298 |
| All 32 profiles | Precision@3 | 0.85417 | 0.85417 |
| 15 school profiles | nDCG@3 | 0.82868 | 0.82868 |

The shipped model remains the runtime choice. The expanded benchmark measured a tie on most metrics and a small lead for the shipped model on overall nDCG@3.

Fit scores estimate relevance to the profile. Reported metrics measure agreement with authored synthetic judgments on explicitly rated options. Counselor-reviewed evaluation and student outcomes are still needed to assess real-world accuracy. The MatchMesh model is independent of the legacy ranking pilot below.

## Multilingual chat routing model

The local chatbot uses a [trained intent and language model](models/chat_intent.json) to recognize common conversational, career and learning-resource requests in English, Urdu and Roman Urdu. The training script fits TF-IDF vectors and class centroids for intent and language. Validation selects how much to use character fragments, how strongly to discount terms common to competing intents, and the minimum similarity and lead over the second choice. The model supplies a routing hint. The chatbot still checks context and sources before answering about a pathway, current requirements or learning resources.

Train the model in the backend environment. It uses the Python standard library.

```powershell
python -m ml.train_chat_intent
python -m unittest discover -s tests -p "test_chat_intent_service.py" -v
```

The [dataset](data/chat_intents.json) contains 420 fictional messages in 140 scenario groups. Training used 288 messages and validation used 66. The grouped test split contains 66 messages.

| Held-out routing measurement | Word-only reference | Bundled model |
| --- | ---: | ---: |
| Intent agreement, including expected abstentions | 38 / 66 | 45 / 66 |
| Correct intent among accepted hints | 32 / 33 | 39 / 41 |
| Out-of-scope examples correctly left to other handlers | 6 / 6 | 6 / 6 |
| Language agreement | 64 / 66 | 64 / 66 |

The intent model abstained on 25 test messages, six of which were expected to take another handler. The language head abstained on two. These results measure agreement with authored examples. Evaluating generated replies and performance on students' messages requires a separate benchmark. The language model that writes replies is configured separately from this classifier.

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
