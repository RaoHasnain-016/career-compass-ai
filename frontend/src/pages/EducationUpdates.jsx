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

const filterNames = ["q", "category", "location", "university", "deadline_from", "deadline_to", "sort"];

function Opportunity({ item, detail, detailLink, busy, onSave }) {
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
      {!detail && <h2><Link to={detailLink} className="education-detail-link">{item.title}</Link></h2>}
      <p>{item.summary}</p>
      <dl>
        <div><dt>Official source</dt><dd>{item.organization || item.source}</dd></div>
        {item.location && <div><dt>Location</dt><dd>{item.location}</dd></div>}
        {published && <div><dt>Published</dt><dd><time dateTime={item.published_at}>{published}</time></dd></div>}
        {verified && <div><dt>Verified</dt><dd><time dateTime={item.last_verified_at}>{verified}</time></dd></div>}
        {item.eligibility && <div><dt>Eligibility</dt><dd>{item.eligibility}</dd></div>}
        {detail && Boolean(item.academic_levels?.length) && <div><dt>Eligible stages</dt><dd>{item.academic_levels.map((stage) => EDUCATION_STAGES[stage] || stage).join(", ")}</dd></div>}
        {detail && Boolean(item.qualifications?.length) && <div><dt>Required qualifications</dt><dd>{item.qualifications.join(", ")}</dd></div>}
      </dl>
      {item.match_reason && <p className="student-update-source">{item.match_reason}</p>}
      <div className="cc-actions">
        {detail && item.application_url && <StudentUpdateLink url={item.application_url} className="cc-btn">Apply on official website</StudentUpdateLink>}
        <StudentUpdateLink url={item.url} className={detail && item.application_url ? "cc-btn secondary" : "cc-btn"}>Open official notice</StudentUpdateLink>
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
  const location = params.get("location") || "";
  const university = params.get("university") || "";
  const deadlineFrom = params.get("deadline_from") || "";
  const deadlineTo = params.get("deadline_to") || "";
  const sort = params.get("sort") || "recent";
  const saved = params.get("saved") === "true";
  const opportunity = params.get("opportunity") || "";
  const offset = Math.min(5000, Math.max(0, Number.parseInt(params.get("offset"), 10) || 0));
  const [data, setData] = useState(null);
  const [pending, setPending] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [filterError, setFilterError] = useState("");
  const [retry, setRetry] = useState(0);

  const load = useCallback(async (signal) => {
    setPending(true);
    setError("");
    try {
      const result = opportunity
        ? { items: [await getEducationOpportunity(opportunity, { signal })] }
        : await getEducationUpdates({
          q, category, location, university, deadline_from: deadlineFrom, deadline_to: deadlineTo, sort, offset, saved,
        }, { signal });
      if (!signal?.aborted) setData(result);
    } catch (failure) {
      if (!signal?.aborted) {
        setData(null);
        setError(failure.message || "Education updates could not be loaded.");
      }
    } finally {
      if (!signal?.aborted) setPending(false);
    }
  }, [q, category, location, university, deadlineFrom, deadlineTo, sort, offset, saved, opportunity]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, retry]);

  function navigate(filters) {
    setFilterError("");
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
      setRetry((version) => version + 1);
    } catch (failure) {
      setError(failure.message || "Your saved opportunities could not be updated.");
    } finally {
      setBusy("");
    }
  }

  const listing = new URLSearchParams(params);
  listing.delete("opportunity");
  const detailTitle = opportunity ? data?.items?.[0]?.title : null;
  const filterKey = JSON.stringify([q, category, location, university, deadlineFrom, deadlineTo, sort]);

  function submitFilters(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = Object.fromEntries(filterNames.map((key) => [key, String(form.get(key) || "").trim()]));
    if (values.deadline_from && values.deadline_to && values.deadline_from > values.deadline_to) {
      setFilterError("Choose an end date on or after the start date.");
      return;
    }
    if (values.sort === "recent") values.sort = null;
    navigate({ ...values, offset: 0 });
  }

  return (
    <StudentLayout className="student-updates-page">
      <header className="cc-page-header">
        <div>
          <h1>{detailTitle || (opportunity ? "Opportunity details" : "Education Updates")}</h1>
          {!opportunity && <p>Find verified admissions, scholarships and academic opportunities that fit your profile.</p>}
        </div>
        <Link className="cc-btn secondary" to="/notifications">Notifications</Link>
      </header>
      {opportunity
        ? <Link className="cc-btn secondary" to={{ pathname: "/education-updates", search: listing.toString() }}>Back to education updates</Link>
        : (
          <section className="cc-card education-filter-panel" aria-label="Education update filters">
            <form className="education-filters" key={filterKey} onSubmit={submitFilters}>
              <label>Search updates<input type="search" name="q" defaultValue={q} maxLength={100} /></label>
              <label>Category<select name="category" defaultValue={category}>
                <option value="">All categories</option>
                {Object.entries(data?.categories || EDUCATION_CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select></label>
              <label>Order<select name="sort" defaultValue={sort}>
                <option value="recent">Recently published</option>
                <option value="deadline">Soonest known deadline</option>
              </select></label>
              <details className="education-form-wide education-more-filters" open={Boolean(location || university || deadlineFrom || deadlineTo)}>
                <summary>Location, university and deadlines</summary>
                <div className="education-filters">
                  <label>Location<input name="location" defaultValue={location} maxLength={120} placeholder="City, country or online" /></label>
                  <label>University or publisher<input name="university" defaultValue={university} maxLength={160} /></label>
                  <label>Deadline from<input type="date" name="deadline_from" defaultValue={deadlineFrom} /></label>
                  <label>Deadline through<input type="date" name="deadline_to" defaultValue={deadlineTo} /></label>
                </div>
              </details>
              <div className="cc-actions education-form-wide">
                <button className="cc-btn" type="submit">Search</button>
                {filterNames.some((key) => params.has(key)) && <button className="cc-btn secondary" type="button"
                  onClick={() => navigate({ ...Object.fromEntries(filterNames.map((key) => [key, null])), offset: 0 })}>Clear filters</button>}
              </div>
              {filterError && <p className="student-updates-status warning education-form-wide" role="alert">{filterError}</p>}
            </form>
            <div className="student-inbox-filter" role="group" aria-label="Education feeds">
              <button type="button" aria-pressed={!saved} onClick={() => navigate({ saved: null, offset: 0 })}>For you</button>
              <button type="button" aria-pressed={saved} onClick={() => navigate({ saved: "true", offset: 0 })}>Saved</button>
            </div>
          </section>
        )}
      {error && <div className="student-updates-status warning"><p role="alert">{error}</p>
        <button className="cc-btn secondary" type="button" onClick={() => setRetry((version) => version + 1)}>Try again</button></div>}
      {pending && <p className="student-updates-status" role="status">Loading education updates…</p>}
      {!pending && data?.source_status === "profile_needed" && (
        <p className="student-updates-status">Add your education level and country in <Link to="/profile-setup" className="student-update-link">Profile setup</Link> to find matching updates.</p>
      )}
      {!pending && ["stale", "unavailable"].includes(data?.source_status) && (
        <p className="student-updates-status">The HEC feed could not be refreshed. Available verified notices are shown below.</p>
      )}
      {!pending && data?.source_status === "waiting" && <p className="student-updates-status">The first scheduled HEC refresh is pending.</p>}
      {!pending && data && data.items.length === 0 && data.source_status !== "profile_needed" && (
        <p className="student-updates-status">{saved ? "You have no active saved notices that match these filters." : "No verified updates match these filters."}</p>
      )}
      {!pending && !opportunity && data?.total > 0 && (
        <p className="student-update-source">{data.total} matching updates {EDUCATION_STAGES[data.stage] && `· ${EDUCATION_STAGES[data.stage]}`}
          {data.refreshed_at && <> · HEC last refreshed <time dateTime={data.refreshed_at}>{formatUpdateDate(data.refreshed_at)}</time></>}
        </p>
      )}
      {!pending && data?.items.length > 0 && (
        <div className={opportunity ? "education-opportunity-detail" : "education-feed"}>
          {data.items.map((item) => {
            const detailParams = new URLSearchParams(listing);
            detailParams.set("opportunity", item.id);
            return <Opportunity key={item.id} item={item} detail={Boolean(opportunity)}
              detailLink={{ pathname: "/education-updates", search: detailParams.toString() }}
              onSave={onSave} busy={busy === item.id} />;
          })}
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
