import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FaBookmark, FaGraduationCap, FaRegBookmark } from "react-icons/fa";
import StudentUpdateLink from "../components/StudentUpdateLink";
import { formatUpdateDate } from "../components/NotificationItems";
import StudentLayout from "../layouts/StudentLayout";
import {
  EDUCATION_CATEGORIES, EDUCATION_STAGES, getEducationOpportunity,
  getEducationUpdates, setEducationOpportunitySaved,
} from "../services/studentUpdatesService";
import "../styles/student-updates.css";

function Opportunity({ item, busy, onSave }) {
  const published = formatUpdateDate(item.published_at);
  const verified = formatUpdateDate(item.last_verified_at);
  return (
    <article className="cc-card education-opportunity">
      <div className="student-update-meta">
        <FaGraduationCap aria-hidden="true" />
        <span>{EDUCATION_CATEGORIES[item.category] || item.category}</span>
        {item.country && <span>{item.country}</span>}
        {item.deadline && <span className="education-deadline">Deadline <time dateTime={item.deadline}>{item.deadline}</time></span>}
      </div>
      <h2>{item.title}</h2>
      <p>{item.summary}</p>
      <dl>
        <div><dt>Official source</dt><dd>{item.organization || item.source}</dd></div>
        {item.location && <div><dt>Location</dt><dd>{item.location}</dd></div>}
        {published && <div><dt>Published</dt><dd><time dateTime={item.published_at}>{published}</time></dd></div>}
        {verified && <div><dt>Verified</dt><dd><time dateTime={item.last_verified_at}>{verified}</time></dd></div>}
        {item.eligibility && <div><dt>Eligibility</dt><dd>{item.eligibility}</dd></div>}
      </dl>
      {item.match_reason && <p className="student-update-source">{item.match_reason}</p>}
      <div className="cc-actions">
        <StudentUpdateLink url={item.url} className="cc-btn">Open official notice</StudentUpdateLink>
        <button type="button" className="cc-btn secondary" aria-pressed={item.saved} disabled={busy}
          onClick={() => { void onSave(item); }}>
          {item.saved ? <FaBookmark aria-hidden="true" /> : <FaRegBookmark aria-hidden="true" />}
          {item.saved ? "Saved" : "Save"}
        </button>
        <Link to="/chatbot" className="cc-btn secondary"
          state={{ educationOpportunityId: item.id, prompt: "Explain this education opportunity." }}>Ask AI</Link>
      </div>
    </article>
  );
}

export default function EducationUpdates() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") || "";
  const category = params.get("category") || "";
  const saved = params.get("saved") === "true";
  const opportunity = params.get("opportunity") || "";
  const offset = Math.max(0, Number(params.get("offset")) || 0);
  const [query, setQuery] = useState(q);
  const [data, setData] = useState(null);
  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => setQuery(q), [q]);

  const load = useCallback(async (signal) => {
    setPending(true);
    setError("");
    try {
      const result = opportunity
        ? { items: [await getEducationOpportunity(opportunity, { signal })] }
        : await getEducationUpdates({ q, category, offset, saved }, { signal });
      if (!signal?.aborted) setData(result);
    } catch (failure) {
      if (!signal?.aborted) {
        setData(null);
        setError(failure.message || "Education updates could not be loaded.");
      }
    } finally {
      if (!signal?.aborted) setPending(false);
    }
  }, [q, category, offset, saved, opportunity]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  function navigate(filters) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(filters)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next);
  }

  async function onSave(item) {
    setBusy(item.id);
    setError("");
    try {
      await setEducationOpportunitySaved(item.id, !item.saved);
      await load();
    } catch (failure) {
      setError(failure.message || "Your saved opportunities could not be updated.");
    } finally {
      setBusy("");
    }
  }

  return (
    <StudentLayout className="student-updates-page">
      <header className="cc-page-header">
        <div>
          <h1>Education Updates</h1>
          <p>Find verified admissions, scholarships and academic opportunities that fit your profile.</p>
        </div>
        <Link className="cc-btn secondary" to="/notifications">Notifications</Link>
      </header>
      {opportunity
        ? <Link className="cc-btn secondary" to="/education-updates">All education updates</Link>
        : (
          <section className="cc-card education-filter-panel" aria-label="Education update filters">
            <form className="education-filters" onSubmit={(event) => {
              event.preventDefault();
              navigate({ q: query.trim(), offset: 0 });
            }}>
              <label>Search updates<input type="search" value={query} maxLength={100} onChange={(event) => setQuery(event.target.value)} /></label>
              <label>Category<select value={category} onChange={(event) => navigate({ category: event.target.value, offset: 0 })}>
                <option value="">All categories</option>
                {Object.entries(data?.categories || EDUCATION_CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select></label>
              <button className="cc-btn" type="submit">Search</button>
            </form>
            <div className="student-inbox-filter" role="group" aria-label="Education feeds">
              <button type="button" aria-pressed={!saved} onClick={() => navigate({ saved: null, offset: 0 })}>For you</button>
              <button type="button" aria-pressed={saved} onClick={() => navigate({ saved: "true", offset: 0 })}>Saved</button>
            </div>
          </section>
        )}
      {error && <p className="student-updates-status warning" role="alert">{error}</p>}
      {pending && <p className="student-updates-status" role="status">Loading education updates…</p>}
      {!pending && data?.source_status === "profile_needed" && (
        <p className="student-updates-status">Add your education level and country in <Link to="/profile-setup" className="student-update-link">Profile setup</Link> to find matching updates.</p>
      )}
      {!pending && ["stale", "unavailable"].includes(data?.source_status) && (
        <p className="student-updates-status">The official feed could not be refreshed. Recently verified notices are shown when available.</p>
      )}
      {!pending && data && data.items.length === 0 && data.source_status !== "profile_needed" && (
        <p className="student-updates-status">{saved ? "You have no active saved updates that match these filters." : "No verified updates match these filters."}</p>
      )}
      {!pending && !opportunity && data?.total > 0 && (
        <p className="student-update-source">{data.total} matching updates {EDUCATION_STAGES[data.stage] && `· ${EDUCATION_STAGES[data.stage]}`}</p>
      )}
      {!pending && data?.items.length > 0 && (
        <div className="education-feed">
          {data.items.map((item) => <Opportunity key={item.id} item={item} onSave={onSave} busy={busy === item.id} />)}
        </div>
      )}
      {!pending && !opportunity && data && (offset > 0 || offset + data.limit < data.total) && (
        <nav aria-label="Education update pages" className="cc-actions">
          <button className="cc-btn secondary" onClick={() => navigate({ offset: Math.max(0, offset - data.limit) })} disabled={offset === 0}>Previous</button>
          <button className="cc-btn secondary" onClick={() => navigate({ offset: offset + data.limit })} disabled={offset + data.limit >= data.total}>Next</button>
        </nav>
      )}
    </StudentLayout>
  );
}
