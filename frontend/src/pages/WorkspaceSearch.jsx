import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FaArrowRight, FaSearch } from "react-icons/fa";
import StudentLayout from "../layouts/StudentLayout";
import StudentUpdateLink from "../components/StudentUpdateLink";
import { LearningCard, learningFormatLabel } from "../components/LearningRail";
import { get } from "../services/api";
import { discoverLearningOnline, getLearningCatalog } from "../services/learningService";
import { EDUCATION_CATEGORIES, getUniversitySuggestions } from "../services/studentUpdatesService";
import "../styles/workspace-discovery.css";

const areas = { learning: "Learning catalog", career: "Careers and pathways", education: "Education opportunities", study: "Universities and programmes" };
const educationFilters = ["category", "location", "university", "deadline_from", "deadline_to"];
const formats = ["course", "playlist", "video", "article", "path", "project"];
const pageSize = 12;
const educationOffsetLimit = 5000;

function loadArea(area, params, signal, limit, offset) {
  const q = params.get("q") || "";
  if (area === "learning") {
    const filters = { q, limit, offset };
    for (const name of ["category", "format", "difficulty", "duration_max", "language", "provider", "is_free", "academic_level", "skill", "career", "sort"]) {
      if (params.has(name)) filters[name] = params.get(name);
    }
    return getLearningCatalog(filters, { signal });
  }
  if (area === "study") return getUniversitySuggestions({ signal }).then((data) => {
    const options = [...(data.domestic || []), ...(data.international || [])];
    const words = q.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const items = options.filter((option) => {
      const content = [option.institution, option.title, option.level, option.country].join(" ").toLocaleLowerCase();
      return (!params.has("country") || option.country === params.get("country"))
        && (!params.has("level") || option.level === params.get("level"))
        && words.every((word) => content.includes(word));
    });
    return {
      items: items.slice(offset, offset + limit), total: items.length,
      countries: [...new Set(options.map((option) => option.country).filter(Boolean))].sort(),
      levels: [...new Set(options.map((option) => option.level).filter(Boolean))].sort(),
    };
  });
  const query = new URLSearchParams({ limit, offset });
  query.set(area === "career" ? "query" : "q", q);
  if (area === "education") for (const name of educationFilters) {
    if (params.has(name)) query.set(name, params.get(name));
  }
  const endpoint = area === "career" ? "/career-discovery/catalog" : "/student-updates/education";
  return get(`${endpoint}?${query}`, { signal }).then((result) => area === "career"
    ? { items: result.results, total: result.match_count }
    : result);
}

function ResultCard({ area, item }) {
  if (area === "learning") return <LearningCard item={item} />;
  if (area === "study") return <article className="cc-card workspace-search-card">
    <p className="workspace-search-meta">{[item.country, item.level].filter(Boolean).join(" · ")}</p>
    <h3>{item.institution || item.title}</h3>
    {item.title !== item.institution && <p>{item.title}</p>}
    <div className="cc-actions">
      {item.id && <Link className="learning-text-link" to={`/universities?option=${encodeURIComponent(item.id)}`}>Programme details</Link>}
      <StudentUpdateLink className="learning-text-link" url={item.url}>Official source</StudentUpdateLink>
    </div>
  </article>;
  return (
    <article className="cc-card workspace-search-card">
      <p className="workspace-search-meta">{area === "career" ? item.field : [EDUCATION_CATEGORIES[item.category], item.source].filter(Boolean).join(" · ")}</p>
      <h3>{item.title}</h3>
      <p>{item.description || item.summary}</p>
      {area === "career" ? (
        <details><summary>Education and next steps</summary>
          <p>{item.education_requirement}</p>
          {item.next_steps?.length > 0 && <ol>{item.next_steps.map((step) => <li key={step}>{step}</li>)}</ol>}
          <StudentUpdateLink className="learning-text-link" url={item.source?.url}>{item.source?.label || "Reference source"}</StudentUpdateLink>
        </details>
      ) : (
        <div className="cc-actions">
          <StudentUpdateLink className="learning-text-link" url={item.url}>Official source</StudentUpdateLink>
          <Link className="learning-text-link" to={`/education-updates?opportunity=${encodeURIComponent(item.id)}`}>Details</Link>
          <Link className="learning-text-link" to="/chatbot" state={{ educationOpportunityId: item.id, prompt: "Explain this education opportunity." }}>Ask AI</Link>
        </div>
      )}
    </article>
  );
}

function LiveLearningCard({ item }) {
  return <article className="learning-live-card" data-format={item.format}>
    <p className="workspace-search-meta">{item.live_source} · {item.format === "article" ? "Research paper" : "Video"}</p>
    <h3>{item.title}</h3>
    <p>{item.description}</p>
    {item.provider_published_at && <p className="learning-card-meta">Published {new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(Date.parse(item.provider_published_at))}</p>}
    {item.channel_title && <p className="learning-card-meta">Channel: {item.channel_title}</p>}
    <div className="cc-actions"><StudentUpdateLink className="cc-btn secondary" url={item.source_url}>Open original source</StudentUpdateLink></div>
  </article>;
}

function SearchFilters({ params, scope, result }) {
  if (scope === "education") return <>
    <label>Category<select className="cc-select" name="category" defaultValue={params.get("category") || ""}>
      <option value="">Any category</option>
      {Object.entries(result?.categories || EDUCATION_CATEGORIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></label>
    <label>Location<input className="cc-input" name="location" maxLength={100} defaultValue={params.get("location") || ""} /></label>
    <label>University<input className="cc-input" name="university" maxLength={100} defaultValue={params.get("university") || ""} /></label>
    <label>Deadline from<input className="cc-input" name="deadline_from" type="date" defaultValue={params.get("deadline_from") || ""} /></label>
    <label>Deadline to<input className="cc-input" name="deadline_to" type="date" defaultValue={params.get("deadline_to") || ""} /></label>
  </>;
  if (scope === "study") return <>
    {[["country", "Country", result?.countries], ["level", "Study level", result?.levels]].map(([name, label, values]) =>
      <label key={name}>{label}<select className="cc-select" name={name} defaultValue={params.get(name) || ""}>
        <option value="">Any</option>
        {[...new Set([params.get(name), ...(values || [])].filter(Boolean))].map((value) => <option key={value}>{value}</option>)}
      </select></label>
    )}
  </>;
  if (scope !== "learning") return null;
  const facets = result?.facets;
  const options = [
    ["category", "Category", result?.categories?.map(({ name }) => name)],
    ["format", "Format", formats], ["difficulty", "Difficulty", facets?.difficulties || ["beginner", "intermediate", "advanced"]],
    ["academic_level", "Education stage", facets?.academic_levels], ["language", "Language", facets?.languages],
    ["provider", "Provider", facets?.providers], ["skill", "Skill", facets?.skills], ["career", "Career field", facets?.career_fields],
  ];
  return <>
    {options.filter(([name, , choices]) => choices?.length || params.has(name)).map(([name, label, choices]) => (
      <label key={name}>{label}<select className="cc-select" name={name} defaultValue={params.get(name) || ""}>
        <option value="">Any</option>
        {[...new Set([...(choices || []), params.get(name)].filter(Boolean))].map((choice) => <option key={choice} value={choice}>{name === "format" ? learningFormatLabel(choice) : choice}</option>)}
      </select></label>
    ))}
    <label>Maximum minutes<input className="cc-input" type="number" name="duration_max" min={1} max={100000} defaultValue={params.get("duration_max") || ""} /></label>
    <label>Price<select className="cc-select" name="is_free" defaultValue={params.get("is_free") || ""}><option value="">Any</option><option value="true">Verified free</option><option value="false">Verified paid</option></select></label>
    <label>Sort<select className="cc-select" name="sort" defaultValue={params.get("sort") || "relevant"}><option value="relevant">Most relevant</option><option value="recommended">Recommended</option><option value="recent">Recently added</option><option value="verified">Recently verified</option><option value="shortest">Shortest duration</option></select></label>
  </>;
}

export default function WorkspaceSearch() {
  const [params, setParams] = useSearchParams();
  const selected = params.get("scope");
  const scope = Object.hasOwn(areas, selected) ? selected : "all";
  const submitted = params.has("scope") || params.has("q");
  const key = params.toString();
  const offsetLimit = scope === "education" ? educationOffsetLimit : 10000;
  const offset = Math.min(offsetLimit, Math.max(0, Math.trunc(Number(params.get("offset")) || 0)));
  const [state, setState] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const results = state?.key === key && state.attempt === attempt ? state.results : {};
  const selectedAreas = scope === "all" ? Object.keys(areas) : [scope];

  useEffect(() => {
    if (!submitted) return;
    const controller = new AbortController();
    const search = new URLSearchParams(key);
    const selectedAreas = scope === "all" ? Object.keys(areas) : [scope];
    function showResult(area, result) {
      if (controller.signal.aborted) return;
      setState((current) => ({
        key, attempt,
        results: { ...(current?.key === key && current.attempt === attempt ? current.results : {}), [area]: result },
      }));
    }
    selectedAreas.forEach((area) => {
      loadArea(area, search, controller.signal, scope === "all" ? 4 : pageSize, scope === "all" ? 0 : offset)
        .then((result) => showResult(area, result))
        .catch(() => showResult(area, { error: true }));
    });
    const term = (search.get("q") || "").trim();
    if (term.length >= 3) {
      discoverLearningOnline(term, { signal: controller.signal })
        .then((result) => showResult("live", result))
        .catch(() => showResult("live", { error: true }));
    } else {
      showResult("live", { items: [], providers: [] });
    }
    return () => controller.abort();
  }, [key, submitted, attempt, offset, scope]);

  function search(event) {
    event.preventDefault();
    const next = new URLSearchParams();
    for (const [name, value] of new FormData(event.currentTarget)) if (value.trim()) next.set(name, value.trim());
    setParams(next);
  }

  function changeScope(event) {
    const next = new URLSearchParams();
    const term = new FormData(event.currentTarget.form).get("q").trim();
    if (term) next.set("q", term);
    next.set("scope", event.currentTarget.value);
    setParams(next);
  }

  function showArea(area) {
    const next = new URLSearchParams();
    if (params.get("q")) next.set("q", params.get("q"));
    next.set("scope", area);
    return `/search?${next}`;
  }

  function page(nextOffset) {
    const next = new URLSearchParams(params);
    next.set("offset", nextOffset);
    setParams(next);
  }

  return (
    <StudentLayout className="workspace-discovery">
      <header className="cc-page-header"><div><h1>Search workspace</h1><p>Find courses, careers, university programmes, and verified education opportunities.</p></div></header>
      <form className="cc-card workspace-search-form" role="search" onSubmit={search} key={key}>
        <label className="workspace-search-field">Search term<input type="search" className="cc-input" name="q" defaultValue={params.get("q") || ""} maxLength={100} placeholder="For example, Python or scholarships" /></label>
        <label>Search in<select name="scope" className="cc-select" defaultValue={scope} onChange={changeScope}><option value="all">Everywhere</option>{Object.entries(areas).map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select></label>
        <button type="submit" className="cc-btn"><FaSearch aria-hidden="true" /> Search</button>
        {submitted && scope !== "all" && <div className="workspace-search-filters"><SearchFilters scope={scope} params={params} result={results[scope]} /></div>}
      </form>
      {submitted && params.has("q") && <section className="learning-live-discovery" aria-labelledby="workspace-live-title">
        <header className="learning-section-heading">
          <div><h2 id="workspace-live-title">Live internet learning results</h2><p className="learning-section-description">Current public research and video metadata. Original provider pages show access and availability.</p></div>
          <span className="learning-live-badge">LIVE SEARCH</span>
        </header>
        {(params.get("q") || "").trim().length < 3 ? <p className="cc-status">Enter at least 3 characters to search live providers.</p>
          : !results.live ? <p className="cc-status" role="status">Searching live providers…</p>
          : results.live.error ? <p className="cc-status" role="status">Live providers are unavailable right now. Your workspace results remain below.</p>
            : <>
              <ul className="learning-live-providers" aria-label="Live search providers">
                {(results.live.providers || []).map((provider) => <li key={provider.id} data-state={provider.status}>
                  <strong>{provider.name}</strong><span>{provider.status === "setup_required" ? "Video search needs an API key" : provider.status === "unavailable" ? "Temporarily unavailable" : `${provider.count} found`}</span>
                </li>)}
              </ul>
              {results.live.items?.length ? <div className="learning-result-grid learning-live-grid">{results.live.items.map((item) => <LiveLearningCard item={item} key={item.id} />)}</div>
                : <p className="cc-status">No live matches from connected providers. Try a broader search; catalogue and official opportunity results appear below.</p>}
              <p className="learning-live-disclaimer">Live links are not saved to your account. Access, pricing, and availability vary by provider.</p>
            </>}
      </section>}
      {submitted && selectedAreas.map((area) => {
        const { items, total, error } = results[area] || {};
        return (
        <section className="workspace-search-section" key={area} aria-labelledby={`workspace-search-${area}`}>
          <div className="learning-section-heading">
            <h2 id={`workspace-search-${area}`}>{areas[area]}</h2>
            {scope === "all" && total > items?.length && <Link className="learning-text-link" to={showArea(area)}>Show all {total} results <FaArrowRight aria-hidden="true" /></Link>}
          </div>
          {!results[area] ? <p className="cc-status" role="status">Searching {areas[area].toLowerCase()}…</p>
            : error ? <div className="cc-status" role="alert">Results could not load. <button type="button" className="cc-btn secondary" onClick={() => setAttempt(attempt + 1)}>Retry search</button></div>
            : items?.length ? <div className="learning-result-grid">{items.map((item) => <ResultCard key={item.id} area={area} item={item} />)}</div>
              : <p className="cc-status">No matching results in this area.</p>}
          {scope !== "all" && !error && (offset > 0 || total > offset + pageSize) && <nav className="learning-pagination" aria-label="Search result pages">
            <button type="button" className="cc-btn secondary" onClick={() => page(Math.max(0, offset - pageSize))} disabled={!offset}>Previous</button>
            <button type="button" className="cc-btn secondary" onClick={() => page(offset + pageSize)} disabled={!total || offset + pageSize >= total || offset + pageSize > offsetLimit}>Next</button>
          </nav>}
        </section>
        );
      })}
    </StudentLayout>
  );
}
