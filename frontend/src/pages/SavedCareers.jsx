import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FaBookmark, FaCodeBranch, FaTrashAlt } from "react-icons/fa";
import StudentLayout from "../layouts/StudentLayout";
import { getSavedCareers, removeSavedCareer } from "../services/savedCareerService";
import { getMyRecommendationRanking } from "../services/recommendationService";
import { dashboardCareerId, storedMatchScore } from "../data/dashboardInsights.mjs";
import "../styles/workspace-account.css";

export default function SavedCareers() {
  const [careers, setCareers] = useState(null);
  const [matches, setMatches] = useState([]);
  const [chosen, setChosen] = useState([]);
  const [attempt, setAttempt] = useState(0);
  const [removingId, setRemovingId] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    let active = true;
    setLoadError(false);
    getSavedCareers().then((rows) => { if (active) setCareers(rows); })
      .catch(() => { if (active) setLoadError(true); });
    getMyRecommendationRanking().then(({ recommendations }) => { if (active) setMatches(recommendations); })
      .catch(() => { if (active) setMatches([]); });
    return () => { active = false; };
  }, [attempt]);

  const matchById = new Map(matches.map((row) => [dashboardCareerId(row), row]));
  const query = new URLSearchParams();
  chosen.forEach((id) => query.append("careerId", id));

  async function remove(career) {
    setRemovingId(career.career_id);
    setNotice(null);
    try {
      await removeSavedCareer(career.career_id);
      setCareers((rows) => rows.filter((row) => row.career_id !== career.career_id));
      setChosen((items) => items.filter((id) => id !== career.career_id));
      setNotice({ text: `${career.title} removed from your shortlist.` });
    } catch {
      setNotice({ text: "The career could not be removed. Try again.", error: true });
    } finally {
      setRemovingId("");
    }
  }

  function toggle(id) {
    setChosen((items) => items.includes(id) ? items.filter((value) => value !== id) : [...items, id].slice(0, 3));
  }

  return (
    <StudentLayout className="workspace-account">
      <header className="cc-page-header">
        <div><h1>Saved Careers</h1><p>Revisit your shortlist and compare the options you are considering.</p></div>
        <Link className="cc-btn" to="/career-discovery">Explore careers</Link>
      </header>
      {notice && <p className="cc-status" role={notice.error ? "alert" : "status"}>{notice.text}</p>}
      {loadError ? (
        <section className="cc-error" role="alert"><h2>Your shortlist could not be loaded</h2>
          <button type="button" className="cc-btn" onClick={() => setAttempt((value) => value + 1)}>Try again</button>
        </section>
      ) : !careers ? <p className="cc-status" role="status">Loading your shortlist…</p> : !careers.length ? (
        <section className="cc-empty"><FaBookmark aria-hidden="true" /><h2>Your shortlist is empty</h2>
          <p>Save an option from Recommendations or a career detail page.</p>
          <Link className="cc-btn" to="/recommendations">View recommendations</Link>
        </section>
      ) : (
        <>
          <section className="cc-card shortlist-toolbar" aria-label="Compare saved careers">
            <div><h2>Compare your shortlist</h2><p>Choose two or three careers to review side by side.</p></div>
            <div className="cc-actions">
              <span className="shortlist-count" aria-live="polite">{chosen.length} selected</span>
              {chosen.length >= 2
                ? <Link className="cc-btn" to={`/compare-careers?${query}`}><FaCodeBranch aria-hidden="true" /> Compare careers</Link>
                : <button className="cc-btn" type="button" disabled><FaCodeBranch aria-hidden="true" /> Compare careers</button>}
            </div>
          </section>
          <div className="shortlist-grid">
            {careers.map((career) => {
              const match = matchById.get(career.career_id);
              const score = storedMatchScore(match);
              const checked = chosen.includes(career.career_id);
              return (
                <article className="cc-card shortlist-card" key={career.saved_id || career.career_id}>
                  <div className="shortlist-card-meta">
                    {career.field && <span>{career.field}</span>}
                    {score !== null && <strong>{score.toLocaleString("en", { maximumFractionDigits: 2 })}% match</strong>}
                  </div>
                  <h2><Link to={`/career/${career.career_id}`}>{career.title}</Link></h2>
                  {career.overview && <p>{career.overview}</p>}
                  {career.required_skills?.length > 0 && (
                    <div className="cc-chip-list">{career.required_skills.slice(0, 4).map((skill) => <span key={skill}>{skill}</span>)}</div>
                  )}
                  <label className="shortlist-select">
                    <input type="checkbox" checked={checked} disabled={!checked && chosen.length === 3} onChange={() => toggle(career.career_id)} />
                    Select {career.title} for comparison
                  </label>
                  <div className="cc-actions">
                    <Link className="cc-btn secondary" to={`/career/${career.career_id}`}>View career</Link>
                    <button type="button" className="cc-btn danger" disabled={Boolean(removingId)} onClick={() => remove(career)}>
                      <FaTrashAlt aria-hidden="true" /> {removingId === career.career_id ? "Removing…" : "Remove"}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </StudentLayout>
  );
}
