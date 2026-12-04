import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import StudentLayout from "../layouts/StudentLayout";
import { getCareer, getMyRecommendationRanking } from "../services/recommendationService";
import { getSavedCareers, removeSavedCareer, saveCareer } from "../services/savedCareerService";
import { careerIdOf, careerLabels, compareCareersPath, eligibilityLabel, matchScoreLabel } from "../services/careerEvidence.mjs";
import "../styles/career-detail-page.css";

function LabelList({ title, values, empty }) {
  const labels = careerLabels(values);
  return <div><h3>{title}</h3>{labels.length ? (
    <ul>{labels.map((label) => <li key={label}>{label}</li>)}</ul>
  ) : <p>{empty}</p>}</div>;
}

export default function CareerDetail() {
  const { id } = useParams();
  const careerId = careerIdOf({ career_id: id });
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [savedOverride, setSavedOverride] = useState(null);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    if (!careerId) return;
    let active = true;
    Promise.allSettled([getCareer(careerId), getMyRecommendationRanking(), getSavedCareers()]).then(([detail, ranking, savedCareers]) => {
      if (!active) return;
      const catalogCareer = detail.status === "fulfilled" ? detail.value?.career ?? detail.value : null;
      setResult({
        id: careerId, attempt: retry,
        career: careerIdOf(catalogCareer) === careerId && catalogCareer.status !== false ? catalogCareer : null,
        recommendation: ranking.status === "fulfilled"
          ? ranking.value.recommendations.find((item) => careerIdOf(item) === careerId)
          : null,
        matchLoadFailed: ranking.status === "rejected",
        saved: savedCareers.status === "fulfilled" ? savedCareers.value.some((item) => careerIdOf(item) === careerId) : null,
        issue: detail.status === "rejected" ? detail.reason : null,
      });
    });
    return () => { active = false; };
  }, [careerId, retry]);

  const current = result?.id === careerId && result.attempt === retry ? result : null;
  const saved = savedOverride?.id === careerId ? savedOverride.value : current?.saved;
  const message = feedback?.id === careerId ? feedback : null;

  async function toggleSaved() {
    setSaving(true);
    setFeedback(null);
    try {
      if (saved) await removeSavedCareer(careerId);
      else await saveCareer(careerId);
      setSavedOverride({ id: careerId, value: !saved });
      setFeedback({ id: careerId, text: saved ? "Removed from your shortlist." : "Added to your shortlist." });
    } catch (failure) {
      setFeedback({ id: careerId, error: true, text: failure.message || "The shortlist could not be updated." });
    } finally {
      setSaving(false);
    }
  }

  if (careerId && !current) {
    return <StudentLayout><div className="cc-loading" role="status">Loading career details…</div></StudentLayout>;
  }

  const career = current?.career;
  if (!career) {
    return <StudentLayout><div className="cc-empty">
      <h1>Career unavailable</h1>
      <p>{current?.issue?.status && current.issue.status !== 404 ? "Career details could not load." : "This career is no longer available or the link is incorrect."}</p>
      <div className="cc-actions">
        {current?.issue?.status !== 404 && careerId && <button type="button" className="cc-btn secondary" onClick={() => setRetry((value) => value + 1)}>Retry</button>}
        <Link className="cc-btn" to="/recommendations">Open recommendations</Link>
      </div>
    </div></StudentLayout>;
  }

  const { recommendation } = current;
  const title = career.title;

  return (
    <StudentLayout className="career-detail-page">
      <header className="cc-page-header">
        <div><p className="career-detail-field">{career.field}</p><h1>{title}</h1><p>{career.overview}</p></div>
        <div className="cc-actions">
          <button className="cc-btn secondary" type="button" onClick={toggleSaved} disabled={saving}>{saving ? "Saving…" : saved ? "Remove from saved careers" : "Save career"}</button>
          <Link className="cc-btn secondary" to={compareCareersPath(careerId)}>Compare</Link>
          <Link className="cc-btn" to="/chatbot" state={{ careerId, careerTitle: title }}>Ask AI</Link>
        </div>
      </header>
      {message && <p className="cc-card" role={message.error ? "alert" : "status"}>{message.text}</p>}
      <div className="cc-grid two">
        <section className="cc-card">
          <h2>Career requirements</h2>
          <dl className="career-details-facts">
            <div><dt>Academic requirements</dt><dd>{career.required_education || "Details unavailable"}</dd></div>
            <div><dt>Difficulty</dt><dd>{career.difficulty_level || "Unavailable"}</dd></div>
            {career.future_scope && <div><dt>Future scope</dt><dd>{career.future_scope}</dd></div>}
          </dl>
          <LabelList title="Required skills" values={career.required_skills} empty="Skill requirements unavailable." />
          <LabelList title="Required subjects" values={career.required_subjects} empty="Subject requirements unavailable." />
          <LabelList title="Related interests" values={career.related_interests} empty="Related interests unavailable." />
        </section>
        <section className="cc-card">
          <h2>Your match evidence</h2>
          {!recommendation ? (
            <p>{current.matchLoadFailed ? "Your saved recommendation data could not load." : "You do not have a saved match score for this career."}</p>
          ) : (
            <>
              <dl className="career-details-facts">
                <div><dt>Match score</dt><dd>{matchScoreLabel(recommendation)}</dd></div>
                <div><dt>Eligibility estimate</dt><dd>{eligibilityLabel(recommendation)}</dd></div>
              </dl>
              {recommendation.explanation && <p>{recommendation.explanation}</p>}
              <LabelList title="Matched skills" values={recommendation.matched_skills} empty="No matching skills recorded." />
              <LabelList title="Required skills not matched" values={recommendation.missing_skills} empty={careerLabels(career.required_skills).length ? "No unmatched skills recorded." : "Skill requirements unavailable."} />
              <LabelList title="Matched subjects" values={recommendation.matched_subjects} empty="No matching subjects recorded." />
              <LabelList title="Matched interests" values={recommendation.matched_interests} empty="No matching interests recorded." />
            </>
          )}
        </section>
      </div>
      <section className="cc-card career-details-plan">
        <h2>Plan your next step</h2>
        {recommendation?.improvement_advice && <p>{recommendation.improvement_advice}</p>}
        <div className="cc-actions">
          <Link className="cc-btn" to={`/roadmap?careerId=${careerId}`}>View roadmap</Link>
          <Link className="cc-btn secondary" to={`/resources?careerId=${careerId}`}>Learning resources</Link>
          <Link className="cc-btn secondary" to="/universities">Your study options</Link>
        </div>
      </section>
    </StudentLayout>
  );
}
