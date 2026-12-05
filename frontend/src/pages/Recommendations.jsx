import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { FaArrowsRotate, FaCompass, FaDownload, FaWandMagicSparkles } from "react-icons/fa6";
import CareerPathways from "../components/CareerPathways";
import CareerSaveButton, { ShortlistNotice } from "../components/CareerSaveButton";
import StudentLayout from "../layouts/StudentLayout";
import useCareerShortlist from "../hooks/useCareerShortlist";
import { auth } from "../firebase/firebase";
import { profileFieldCompletion } from "../data/dashboardInsights.mjs";
import { studentStageFor } from "../data/educationCatalog";
import {
  generateCareerRecommendations,
  getMyRecommendationRanking,
  normalizeRecommendationRanking,
  recommendationCalculationError,
  updateRecommendationFeedback,
} from "../services/recommendationService";
import { getStudentProfile, selectCareer } from "../services/profileService";
import { learningPriorities, profileItems, readProfilePreferences } from "../services/profileDetails";
import { downloadCareerReport } from "../services/reportService";
import {
  careerIdOf, careerLabels, compareCareersPath, eligibilityLabel, matchScoreLabel,
  matchScoreOf, uniqueCareerRecords,
} from "../services/careerEvidence.mjs";
import "../styles/recommendations-page.css";

const rankingModes = { model: "model", personalized: "personalized" };
const personalizationLabels = {
  saved_career: "Saved by you",
  saved_field: "Related to a saved career",
  feedback_helpful: "You marked this career helpful",
  feedback_less_relevant: "You marked this career less relevant",
  feedback_field_helpful: "Related to a career you marked helpful",
  feedback_field_less_relevant: "Related to a career you marked less relevant",
};
const titleOf = (career) => career.title || career.career?.title || "Career";
const fieldOf = (career) => career.field || career.career?.field || "Field unavailable";
const stageNames = {
  school: "Secondary school", senior_secondary: "Senior secondary", diploma: "Diploma or vocational training",
  undergraduate: "Undergraduate study", postgraduate: "Postgraduate study", exploring: "Exploring education options",
};

function Evidence({ title, values, empty }) {
  const labels = careerLabels(values);
  return <div><h4>{title}</h4>{labels.length ? <ul className="cc-chip-list">{labels.map((label) => <li key={label}>{label}</li>)}</ul> : <p>{empty}</p>}</div>;
}

export default function Recommendations() {
  const [ranking, setRanking] = useState(null);
  const shortlist = useCareerShortlist("career");
  const [profile, setProfile] = useState(null);
  const [sort, setSort] = useState("recommended");
  const [query, setQuery] = useState("");
  const [field, setField] = useState("");
  const [highMatch, setHighMatch] = useState(false);
  const [busy, setBusy] = useState("loading");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pathwayRevision, setPathwayRevision] = useState(0);
  const activeId = careerIdOf({ career_id: profile?.selected_career_id });
  const recommendations = useMemo(() => uniqueCareerRecords(ranking?.recommendations || []), [ranking]);

  async function load() {
    setBusy("loading");
    setError("");
    const [result, student] = await Promise.allSettled([
      getMyRecommendationRanking(),
      getStudentProfile(),
    ]);
    if (result.status === "fulfilled") setRanking(result.value);
    if (student.status === "fulfilled") setProfile(student.value);
    const failure = [result, student].find(({ status, reason }) => status === "rejected" && reason?.status !== 404);
    if (failure) setError(failure.reason.message || "Some recommendation information could not be loaded.");
    setBusy("");
  }

  useEffect(() => { void load(); }, []);

  async function perform(action, operation) {
    setBusy(action);
    setError("");
    setNotice("");
    try { await operation(); }
    catch (failure) { setError(failure.message || "This action could not be completed."); }
    finally { setBusy(""); }
  }

  async function changeSort(next) {
    const mode = rankingModes[next] || "rules";
    if (mode === (rankingModes[sort] || "rules")) {
      setSort(next);
      return;
    }
    await perform("ranking", async () => {
      const result = await getMyRecommendationRanking(mode);
      if (mode === "model" && result.rankingSource !== "trained") {
        throw new Error("The trained ranking is unavailable. The current order is still displayed.");
      }
      setRanking(result);
      setSort(next);
    });
  }

  async function regenerate() {
    setPathwayRevision((value) => value + 1);
    if (!ranking || ranking.discoveryPath || !canCalculate) return;
    await perform("generate", async () => {
      const generated = await generateCareerRecommendations().catch((error) => {
        throw new Error(recommendationCalculationError(error));
      });
      const mode = rankingModes[sort];
      const result = mode ? await getMyRecommendationRanking(mode) : normalizeRecommendationRanking(generated);
      setRanking(result);
      if (sort === "model" && result.rankingSource !== "trained") setSort("recommended");
      if (result.recommendations.length) setNotice("Profile-based matches were refreshed.");
    });
  }

  async function refreshPersonalizedRanking() {
    if (sort !== "personalized") return;
    await perform("ranking", async () => {
      try {
        setRanking(await getMyRecommendationRanking("personalized"));
      } catch {
        throw new Error("Your shortlist was updated. Personalized order could not refresh.");
      }
    });
  }

  async function rate(id, value) {
    await perform(id, async () => {
      const response = await updateRecommendationFeedback(id, value);
      setRanking((previous) => ({
        ...previous,
        recommendations: previous.recommendations.map((row) => careerIdOf(row) === id ? { ...row, feedback: response.feedback } : row),
      }));
      if (sort === "personalized") setRanking(await getMyRecommendationRanking("personalized"));
      setNotice(value ? "Feedback saved." : "Feedback cleared.");
    });
  }

  async function choose(id) {
    await perform(id, async () => {
      await selectCareer(id);
      setProfile((previous) => ({ ...previous, selected_career_id: id }));
      setNotice("Active career updated. Your roadmap and learning priorities will use this career.");
    });
  }

  const fields = [...new Set(recommendations.map(fieldOf))].sort((a, b) => a.localeCompare(b));
  const fieldCounts = recommendations.reduce((counts, career) => {
    const value = fieldOf(career);
    counts.set(value, (counts.get(value) || 0) + 1);
    return counts;
  }, new Map());
  const scoreOrder = [...recommendations].filter((career) => matchScoreOf(career) !== null)
    .sort((a, b) => matchScoreOf(b) - matchScoreOf(a));
  const top = recommendations[0];
  const preferences = readProfilePreferences(profile?.study_preference);
  const profileBasis = profile && [
    ["Education level", [profile.academic_level, profile.class_degree]],
    ["Academic stage", [stageNames[studentStageFor(profile.academic_level)]]],
    ["Country and education system", [profile.country || preferences.country, preferences.education_stream]],
    ["Career direction", [preferences.career_direction]],
    ["Subjects", profileItems(profile.favorite_subjects)],
    ["Interests", profileItems(profile.interests)],
    ["Skills", profileItems(profile.skills)],
  ].map(([label, values]) => [label, values.filter(Boolean).join(", ")]);
  const completion = profile ? profileFieldCompletion(profile) : null;
  const generatedAt = ranking?.matchStatus?.generated_at;
  const updatedAt = generatedAt ? new Date(generatedAt) : null;
  const updateLabel = updatedAt && Number.isFinite(updatedAt.getTime())
    ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(updatedAt)
    : "";
  const matchState = ranking?.matchStatus?.state;
  const canCalculate = !["profile_required", "catalog_empty", "insufficient_profile"].includes(matchState);
  const search = query.trim().toLocaleLowerCase();
  const filtered = recommendations.filter((career) => (
    (!field || fieldOf(career) === field) &&
    (!highMatch || matchScoreOf(career) >= 80) &&
    (!search || [titleOf(career), fieldOf(career), ...careerLabels(career.required_skills)]
      .some((label) => label.toLocaleLowerCase().includes(search)))
  ));
  if (sort === "match_score") filtered.sort((a, b) => (matchScoreOf(b) ?? -1) - (matchScoreOf(a) ?? -1));
  if (sort === "field") filtered.sort((a, b) => fieldOf(a).localeCompare(fieldOf(b)));
  if (sort === "difficulty") filtered.sort((a, b) => (a.difficulty_level || "").localeCompare(b.difficulty_level || ""));

  function report() {
    downloadCareerReport({
      profile, recommendations, selectedCareerId: activeId,
      name: auth.currentUser?.displayName || "Student",
    });
  }

  return (
    <StudentLayout className="recommendations-page">
      <header className="rec-hero">
        <div>
          <h1>Your Career Recommendations</h1>
          <p>Discover study pathways and career opportunities based on your academic background, interests and skills.</p>
          <div className="cc-actions">
            <button className="cc-btn" type="button" onClick={regenerate} disabled={Boolean(busy)}>
              <FaArrowsRotate aria-hidden="true" />{busy === "generate" ? "Refreshing…" : "Refresh recommendations"}
            </button>
            <Link className="cc-btn secondary" to="/profile-setup?step=academic">Review Profile</Link>
            <Link className="cc-btn secondary" to="/career-assessment">{ranking?.matchStatus?.clarification_suggested ? "Clarify career interests" : "Career assessment"}</Link>
            <Link className="cc-btn secondary" to="/chatbot" state={{
              prompt: "Help me understand my career recommendations and decide what to do next.",
            }}><FaWandMagicSparkles aria-hidden="true" /> AI Career Assistant</Link>
          </div>
        </div>
        <div className="rec-hero-status">
          {completion !== null && <div><span>Profile completion</span><strong>{completion}%</strong>
            <progress aria-label="Profile completion" value={completion} max={100} /></div>}
          {updateLabel && <div><span>Career matches updated</span><time dateTime={generatedAt}>{updateLabel}</time></div>}
          <a href="#recommendation-pathways"><FaCompass aria-hidden="true" /> Explore pathways</a>
        </div>
      </header>
      {error && <div className="cc-error" role="alert"><p>{error}</p><button type="button" className="cc-btn secondary" onClick={load} disabled={Boolean(busy)}>Reload recommendations</button></div>}
      {notice && <p className="rec-notice" role="status">{notice}</p>}
      {profileBasis && (
        <section className="cc-card rec-profile-basis" aria-labelledby="rec-profile-basis">
          <div className="rec-heading">
            <div><h2 id="rec-profile-basis">Your Profile at a Glance</h2>
              <p>Education stage and country guide which study routes appear. Subjects, interests, and skills help rank eligible options.</p></div>
            {preferences.learning_priority && <span className="rec-focus">{learningPriorities[preferences.learning_priority] || learningPriorities.balanced}</span>}
          </div>
          <dl>
            {profileBasis.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || "Not added"}</dd></div>)}
          </dl>
        </section>
      )}
      <div id="recommendation-pathways"><CareerPathways profile={profile} revision={pathwayRevision} /></div>
      <ShortlistNotice shortlist={shortlist} label="Saved careers" />
      {busy === "loading" && <p role="status" className="cc-card">Loading individual matches…</p>}
      {ranking && !ranking.discoveryPath && <>
        <section className="rec-heading" aria-labelledby="individual-matches">
          <div><h2 id="individual-matches">Individual career matches</h2><p>Match scores reflect the saved profile used when these matches were generated.</p></div>
          <div className="cc-actions">
            {canCalculate && <button className="cc-btn" type="button" onClick={regenerate} disabled={Boolean(busy)}>
              <FaArrowsRotate aria-hidden="true" />{busy === "generate" ? "Calculating…" : recommendations.length ? "Recalculate matches" : "Calculate matches"}
            </button>}
            {recommendations.length > 0 && <>
              <Link className="cc-btn secondary" to={compareCareersPath(...recommendations.slice(0, 3).map(careerIdOf))}>Compare careers</Link>
              <button className="cc-btn secondary" type="button" onClick={report} disabled={Boolean(busy)}><FaDownload aria-hidden="true" /> Download report</button>
            </>}
          </div>
        </section>

        {recommendations.length === 0 ? (
          <div className="cc-empty">
            <h2>{matchState === "catalog_empty" ? "Career catalog empty" : "No career matches yet"}</h2>
            <p>{matchState === "catalog_empty" ? "Career matches become available when careers are published."
              : matchState === "profile_required" ? "Save a student profile to calculate career matches."
              : matchState === "insufficient_profile" ? "Add your current qualification and subjects or career interests to calculate matches."
                : "Calculate matches using your saved academic details, interests and skills."}</p>
            {matchState !== "catalog_empty" && <Link className="cc-btn secondary" to="/profile-setup">Open profile setup</Link>}
          </div>
        ) : <>
          <div className="cc-card rec-summary">
            <div><small>{ranking.rankingSource === "trained" ? "Trained rank 1" : ranking.rankingSource === "personalized" ? "First in personalized order" : "Top recommended career"}</small><strong>{titleOf(top)}</strong><span>{matchScoreLabel(top)} match score</span></div>
            <div><small>Highest match score</small><strong>{scoreOrder.length ? matchScoreLabel(scoreOrder[0]) : "Unavailable"}</strong>{scoreOrder.length > 0 && <span>{titleOf(scoreOrder[0])}</span>}</div>
            <div><small>Careers in this list</small><strong>{recommendations.length}</strong><span>{fields.length} career fields</span></div>
          </div>
          <div className="cc-grid two rec-analysis" aria-label="Recommendation insights">
            <section className="cc-card">
              <h3>Highest profile match scores</h3>
              {scoreOrder.length ? <ul className="rec-score-list">
                {scoreOrder.slice(0, 5).map((career) => <li key={careerIdOf(career)}>
                  <div><Link to={`/career/${careerIdOf(career)}`}>{titleOf(career)}</Link><strong>{matchScoreLabel(career)}</strong></div>
                  <meter min="0" max="100" value={matchScoreOf(career)} aria-label={`${titleOf(career)} match score`} />
                </li>)}
              </ul> : <p>Match scores are unavailable.</p>}
            </section>
            <section className="cc-card">
              <h3>Career fields in these matches</h3>
              <ul className="rec-field-counts">
                {fields.map((value) => <li key={value}><span>{value}</span><strong>{fieldCounts.get(value)}</strong></li>)}
              </ul>
              {top?.improvement_advice && <>
                <h3>Next step for {titleOf(top)}</h3>
                <p>{top.improvement_advice}</p>
                <Link to={`/resources?careerId=${careerIdOf(top)}`}>Explore learning resources</Link>
              </>}
            </section>
          </div>
          <div className="cc-card rec-filters">
            <label>Search matches<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Career, field or skill" /></label>
            <label>Field<select value={field} onChange={(event) => setField(event.target.value)}>
              <option value="">All fields</option>{fields.map((value) => <option key={value}>{value}</option>)}
            </select></label>
            <label>Order<select value={sort} disabled={Boolean(busy)} onChange={(event) => changeSort(event.target.value)}>
              <option value="recommended">Recommended order</option><option value="personalized">Personalized order</option>
              {ranking.modelRankingAvailable && <option value="model">Preview trained ranking</option>}
              <option value="match_score">Match score</option><option value="field">Field</option><option value="difficulty">Difficulty</option>
            </select></label>
            <label className="rec-check"><input type="checkbox" checked={highMatch} onChange={(event) => setHighMatch(event.target.checked)} /> Scores 80% and up</label>
          </div>
          {sort === "personalized" && <p>Personalized order uses your saved careers and feedback. The match scores stay based on your profile.</p>}
          {sort === "model" && <p>Trained rank changes the order. The displayed match score still comes from the profile-based calculation.</p>}
          <p className="rec-result-count" role="status">{filtered.length} of {recommendations.length} careers shown</p>
          {filtered.length === 0 && <div className="cc-empty"><h3>No matching careers</h3><button className="cc-btn secondary" type="button" onClick={() => { setQuery(""); setField(""); setHighMatch(false); }}>Clear filters</button></div>}
          <div className="rec-cards">
            {filtered.map((career) => {
              const id = careerIdOf(career);
              const title = titleOf(career);
              const active = id === activeId;
              return <article className="cc-card rec-career" key={id}>
                <header>
                  <div><span className="rec-field">{fieldOf(career)}</span><h3><Link to={`/career/${id}`}>{title}</Link></h3></div>
                  <div className="rec-score"><strong>{matchScoreLabel(career)}</strong><small>Match score</small></div>
                </header>
                <div className="cc-chip-list">
                  {career.confidence_level && <span>{career.confidence_level}</span>}
                  <span>{eligibilityLabel(career)}</span>
                  {career.difficulty_level && <span>{career.difficulty_level}</span>}
                  {career.model_rank && <span>Trained rank {career.model_rank}</span>}
                  {career.personalization_reason && <span>{personalizationLabels[career.personalization_reason]}</span>}
                  {active && <span>Active career</span>}
                </div>
                {career.overview && <p>{career.overview}</p>}
                <details>
                  <summary>Match evidence and next steps</summary>
                  {career.explanation && <p>{career.explanation}</p>}
                  <div className="rec-evidence">
                    <Evidence title="Matched skills" values={career.matched_skills} empty="No matching skills recorded." />
                    <Evidence title="Required skills not matched" values={career.missing_skills} empty={careerLabels(career.required_skills).length ? "No unmatched skills recorded." : "Requirements unavailable."} />
                    <Evidence title="Matched interests" values={career.matched_interests} empty="No matching interests recorded." />
                    <Evidence title="Matched subjects" values={career.matched_subjects} empty="No matching subjects recorded." />
                    <Evidence title="Required subjects not matched" values={career.missing_subjects} empty={careerLabels(career.required_subjects).length ? "No unmatched subjects recorded." : "Requirements unavailable."} />
                  </div>
                  {career.required_education && <p><strong>Academic requirement</strong> {career.required_education}</p>}
                  {career.improvement_advice && <p><strong>Suggested next step</strong> {career.improvement_advice}</p>}
                </details>
                <div className="cc-actions">
                  <Link className="cc-btn" to={`/career/${id}`}>View details</Link>
                  <Link className="cc-btn secondary" to={compareCareersPath(id)}>Compare</Link>
                  <Link className="cc-btn secondary" to={`/roadmap?careerId=${id}`}>Roadmap</Link>
                  <Link className="cc-btn secondary" to="/chatbot" state={{ careerId: id, careerTitle: title }}>Ask AI</Link>
                  <button className="cc-btn secondary" type="button" disabled={Boolean(busy) || active} onClick={() => choose(id)}>{active ? "Active career" : "Choose career"}</button>
                  <CareerSaveButton id={id} item={career} title={title} shortlist={shortlist} disabled={Boolean(busy)} onSavedChange={refreshPersonalizedRanking} />
                </div>
                <div className="rec-feedback" role="group" aria-label={`Feedback for ${title}`}>
                  {["helpful", "less_relevant"].map((value) => <button key={value} disabled={Boolean(busy)} aria-pressed={career.feedback === value} onClick={() => rate(id, career.feedback === value ? null : value)} type="button">{value === "helpful" ? "Helpful" : "Less relevant"}</button>)}
                </div>
              </article>;
            })}
          </div>
        </>}
      </>}
    </StudentLayout>
  );
}
