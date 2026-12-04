import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import StudentLayout from "../layouts/StudentLayout";
import { getCareer, getMyRecommendationRanking } from "../services/recommendationService";
import { getSavedCareers } from "../services/savedCareerService";
import {
  careerIdOf, careerLabels, eligibilityLabel, matchScoreLabel, uniqueCareerIds, uniqueCareerRecords,
} from "../services/careerEvidence.mjs";
import "../styles/career-comparison.css";

const titleOf = (row) => row?.title || row?.career?.title || "Career";
const textOf = (value) => typeof value === "string" && value.trim() ? value : "Unavailable";
const labelsOf = (value) => careerLabels(value).join(", ") || "Unavailable";

const compareRows = [
  ["Match score", ({ recommendation }) => matchScoreLabel(recommendation)],
  ["Field", ({ career }) => textOf(career.field)],
  ["Overview", ({ career }) => textOf(career.overview)],
  ["Academic requirements", ({ career }) => textOf(career.required_education)],
  ["Eligibility estimate", ({ recommendation }) => eligibilityLabel(recommendation)],
  ["Required skills", ({ career }) => labelsOf(career.required_skills)],
  ["Required subjects", ({ career }) => labelsOf(career.required_subjects)],
  ["Related interests", ({ career }) => labelsOf(career.related_interests)],
  ["Matched skills", ({ recommendation }) => labelsOf(recommendation?.matched_skills)],
  ["Required skills not matched", ({ recommendation }) => careerLabels(recommendation?.missing_skills).join(", ") || (recommendation && careerLabels(recommendation.required_skills).length ? "None recorded" : "Unavailable")],
  ["Difficulty", ({ career }) => textOf(career.difficulty_level)],
  ["Suggested next step", ({ recommendation }) => textOf(recommendation?.improvement_advice)],
  ["Future scope", ({ career }) => textOf(career.future_scope)],
];

export default function CompareCareers() {
  const [params, setParams] = useSearchParams();
  const [source, setSource] = useState(null);
  const [retry, setRetry] = useState(0);
  const [loaded, setLoaded] = useState(null);
  const [picker, setPicker] = useState("");

  useEffect(() => {
    let active = true;
    Promise.allSettled([getMyRecommendationRanking(), getSavedCareers()]).then(([ranking, saved]) => {
      if (!active) return;
      setSource({
        recommendations: uniqueCareerRecords(ranking.status === "fulfilled" ? ranking.value.recommendations : []),
        saved: saved.status === "fulfilled" ? uniqueCareerRecords(saved.value) : [],
        discoveryPath: ranking.status === "fulfilled" ? ranking.value.discoveryPath : null,
        warning: ranking.status === "rejected" || saved.status === "rejected",
      });
    });
    return () => { active = false; };
  }, [retry]);

  // Empty parameter values represent an intentionally cleared comparison.
  const entered = params.getAll("careerId");
  const selected = uniqueCareerIds(entered.length ? entered : (source?.recommendations || []).slice(0, 3).map(careerIdOf));
  const selectionKey = selected.join(",");
  const current = loaded?.key === selectionKey && loaded.attempt === retry ? loaded : null;
  const careers = current?.items || [];
  const failed = current?.failed || [];
  const options = uniqueCareerRecords([...(source?.recommendations || []), ...(source?.saved || [])])
    .filter((career) => !selected.includes(careerIdOf(career)))
    .sort((first, second) => titleOf(first).localeCompare(titleOf(second)));

  useEffect(() => {
    if (!selectionKey) return;
    let active = true;
    const ids = selectionKey.split(",");
    Promise.allSettled(ids.map((id) => getCareer(id))).then((results) => {
      if (!active) return;
      const items = [];
      const unavailable = [];
      results.forEach((result, index) => {
        const career = result.status === "fulfilled" ? (result.value?.career ?? result.value) : null;
        if (careerIdOf(career) === ids[index] && career.status !== false) items.push(career);
        else unavailable.push(ids[index]);
      });
      setLoaded({ key: selectionKey, attempt: retry, items, failed: unavailable });
    });
    return () => { active = false; };
  }, [selectionKey, retry]);

  function updateSelection(ids) {
    const next = new URLSearchParams();
    for (const id of ids.length ? ids : [""]) next.append("careerId", id);
    setParams(next);
    setPicker("");
  }

  const compiling = !source || Boolean(selectionKey && !current);
  const rows = careers.map((career) => ({
    career,
    recommendation: source?.recommendations.find((record) => careerIdOf(record) === careerIdOf(career)),
  }));
  const hasInvalidSelection = entered.some(Boolean) && entered.filter(Boolean).length !== selected.length;

  return (
    <StudentLayout className="career-comparison-page">
      <header className="cc-page-header">
        <div><h1>Compare Careers</h1><p>Choose up to three careers to compare requirements, skills, and your saved match scores.</p></div>
        <Link className="cc-btn secondary" to="/recommendations">Back to recommendations</Link>
      </header>
      <section className="cc-card compare-picker" aria-labelledby="compare-picker-heading">
        <h2 id="compare-picker-heading">Your comparison</h2>
        {!source && <p role="status">Loading your matches and saved careers…</p>}
        {source?.warning && <p role="status">Some saved career or recommendation data could not load. <button type="button" className="cc-btn secondary" onClick={() => setRetry((value) => value + 1)}>Retry</button></p>}
        {hasInvalidSelection && <p role="status">Some selections were invalid, duplicated, or beyond the three-career limit.</p>}
        {selected.length > 0 && <ul className="compare-selection" aria-label="Selected careers">
          {selected.map((id, index) => {
            const known = careers.find((career) => careerIdOf(career) === id);
            const label = known?.title || (failed.includes(id) ? "Unavailable career" : `Selection ${index + 1}`);
            return <li key={id}><span>{label}</span><button type="button" className="cc-btn secondary" aria-label={`Remove ${label}`} onClick={() => updateSelection(selected.filter((selectedId) => selectedId !== id))}>Remove</button></li>;
          })}
        </ul>}
        {source && selected.length < 3 && options.length > 0 && (
          <form onSubmit={(event) => { event.preventDefault(); if (picker && options.some((career) => careerIdOf(career) === picker)) updateSelection([...selected, picker]); }}>
            <label>Add a recommended or saved career
              <select value={picker} onChange={(event) => setPicker(event.target.value)}>
                <option value="">Select a career</option>
                {options.map((career) => <option value={careerIdOf(career)} key={careerIdOf(career)}>{titleOf(career)}</option>)}
              </select>
            </label>
            <button type="submit" className="cc-btn" disabled={!picker}>Add to comparison</button>
          </form>
        )}
        {failed.length > 0 && <p role="status">One or more careers could not be loaded. Remove unavailable selections or <button className="cc-btn secondary" type="button" onClick={() => setRetry((value) => value + 1)}>retry</button>.</p>}
      </section>
      {compiling ? <p className="cc-card" role="status">Loading career details…</p> : rows.length < 2 ? (
        <div className="cc-empty">
          <h2>Select two or three careers</h2>
          <p>Choose careers from your recommendations or saved shortlist.</p>
          <div className="cc-actions">
            <Link className="cc-btn secondary" to="/saved-careers">Saved careers</Link>
            <Link className="cc-btn secondary" to={source?.discoveryPath || "/career-discovery"}>Compare study pathways in Career Discovery</Link>
          </div>
        </div>
      ) : (
        <section className="cc-card compare-results">
          <h2>Career details side by side</h2>
          <p>Match scores come from your saved profile-based recommendations.</p>
          <div className="table-scroll" role="region" aria-label="Career comparison" tabIndex={0}>
            <table className="table">
              <thead><tr><th scope="col">Criteria</th>{rows.map(({ career }) => <th key={career.career_id} scope="col"><Link to={`/career/${career.career_id}`}>{career.title}</Link></th>)}</tr></thead>
              <tbody>
                {compareRows.map(([label, value]) => <tr key={label}><th scope="row">{label}</th>{rows.map((row) => <td key={row.career.career_id}>{value(row)}</td>)}</tr>)}
                <tr><th scope="row">Plan and resources</th>{rows.map(({ career }) => <td key={career.career_id}><Link to={`/roadmap?careerId=${career.career_id}`}>Roadmap</Link><br /><Link to={`/resources?careerId=${career.career_id}`}>Learning resources</Link></td>)}</tr>
              </tbody>
            </table>
          </div>
        </section>
      )}
    </StudentLayout>
  );
}
