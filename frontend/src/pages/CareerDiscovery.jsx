import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FaArrowLeft, FaArrowRight, FaCompass, FaGraduationCap, FaSearch } from "react-icons/fa";
import StudentUpdateLink from "../components/StudentUpdateLink";
import CareerSaveButton, { ShortlistNotice } from "../components/CareerSaveButton";
import StudentLayout from "../layouts/StudentLayout";
import useCareerShortlist from "../hooks/useCareerShortlist";
import { get } from "../services/api";
import "../styles/career-discovery.css";

const emptyFilters = { query: "", field: "", kind: "", offset: 0 };
const pageSize = 12;
const comparisonLimit = 3;
const stageLabels = {
  school: "Matric / Secondary school",
  senior_secondary: "Intermediate / Senior secondary",
  diploma: "Diploma / Vocational education",
  undergraduate: "Bachelor’s / Undergraduate",
  postgraduate: "Postgraduate",
  exploring: "Exploring education options",
};
const kindLabels = { pathway: "Study pathway", occupation: "Occupation" };
const evidenceLabels = {
  subject: "Subject",
  skill: "Skill",
  interest: "Interest",
  direction: "Study direction",
  related: "Related profile term",
};

function countryLabel(country) {
  if (!country) return "Global options";
  if (!/^[a-z]{2}$/i.test(country)) return country;
  return new Intl.DisplayNames(["en"], { type: "region" }).of(country.toUpperCase());
}

function displayLabel(value) {
  return String(value ?? "").replaceAll("_", " ").replaceAll("-", " ").replace(/^./, (letter) => letter.toUpperCase());
}

function MatchEvidence({ evidence }) {
  return (
    <ul className="discovery-evidence" aria-label="Profile evidence">
      {evidence.map(({ type, value, matched_term }) => (
        <li key={`${type}:${value}`}>
          <span>{evidenceLabels[type] || displayLabel(type)}</span> {value}
          {matched_term && matched_term.toLowerCase() !== value.toLowerCase() && ` → ${matched_term}`}
        </li>
      ))}
    </ul>
  );
}

function MatchAnalysis({ analysis, method }) {
  if (!analysis?.summary && !method?.status) return null;

  return (
    <section className="discovery-analysis" aria-labelledby="discovery-analysis-title">
      <h3 id="discovery-analysis-title">Profile analysis</h3>
      {analysis?.summary && <p>{analysis.summary}</p>}
      {!analysis?.summary && method?.status === "unavailable" && <p>You can browse options for your education stage while the ranking model is unavailable.</p>}
      {analysis?.route_types?.length > 0 && (
        <ul className="discovery-route-list" aria-label="Route types in your analysis">
          {analysis.route_types.map((route) => <li key={route}>{route}</li>)}
        </ul>
      )}
      {method?.summary && (
        <details className="discovery-details discovery-method">
          <summary>How the analysis works</summary>
          <p>{method.summary}</p>
          {method.model_version && <p>Model version {method.model_version}</p>}
          {method.status === "trained" && <p>Model fit estimates how closely an option matches your profile. Check the source and confirm entry requirements with the institution.</p>}
        </details>
      )}
    </section>
  );
}

function CareerCard({ item, showingMatches, scoreLabel, compared, compareFull, onCompare, onViewComparison, shortlist }) {
  const evidence = showingMatches ? item.evidence || [] : [];
  const skills = showingMatches ? item.skills_to_explore || [] : item.skills || [];
  const nextSteps = item.next_steps || [];
  const considerations = Array.isArray(item.considerations) ? item.considerations : item.considerations ? [item.considerations] : [];
  const why = showingMatches ? item.why : null;
  const score = showingMatches && Number.isFinite(item.match_score) ? Math.round(item.match_score) : null;

  return (
    <article className="discovery-card">
      <div className="discovery-card-meta">
        <span>{item.route_type || kindLabels[item.kind] || displayLabel(item.kind)}</span>
        {score !== null && <strong>{score}/100 {scoreLabel}</strong>}
      </div>
      <h3>{item.title}</h3>
      {item.field && <p className="discovery-field">{displayLabel(item.field)}</p>}
      <p className="discovery-description">{item.description}</p>
      {item.education_requirement && (
        <p className="discovery-education"><FaGraduationCap aria-hidden="true" /><span>{item.education_requirement}</span></p>
      )}

      {(why || evidence.length > 0 || skills.length > 0 || item.skills?.length || item.subjects?.length || nextSteps.length > 0 || considerations.length > 0 || item.source?.url) && (
        <details className="discovery-details">
          <summary>View pathway and career details</summary>
          {why && <p className="discovery-explanation">{why}</p>}
          {evidence.length > 0 && <MatchEvidence evidence={evidence} />}
          {showingMatches && item.skills?.length > 0 && (
            <p className="discovery-skills"><strong>Skills associated with this option</strong> {item.skills.join(", ")}</p>
          )}
          {skills.length > 0 && (
            <p className="discovery-skills"><strong>{showingMatches ? "Skills to explore" : "Related skills"}</strong> {skills.join(", ")}</p>
          )}
          {item.subjects?.length > 0 && <p><strong>Related subjects</strong> {item.subjects.join(", ")}</p>}
          {item.interests?.length > 0 && <p><strong>Related interests</strong> {item.interests.join(", ")}</p>}
          {considerations.length > 0 && (
            <div className="discovery-considerations">
              <strong>What to check</strong>
              <ul>{considerations.map((item, index) => <li key={index}>{item}</li>)}</ul>
            </div>
          )}
          {nextSteps.length > 0 && <ol>{nextSteps.map((step, index) => <li key={index}>{step}</li>)}</ol>}
          <StudentUpdateLink url={item.source?.url} className="discovery-source">
            {item.source?.label || "View source"}
          </StudentUpdateLink>
          {item.source?.scope && <p className="discovery-source-scope">{item.source.scope}</p>}
        </details>
      )}
      <div className="discovery-card-actions">
        <CareerSaveButton id={item.id} item={item} title={item.title} shortlist={shortlist}
          pathway={item.kind === "pathway"} className="discovery-action neutral" />
        <button
          type="button"
          className="discovery-action neutral"
          aria-label={`Compare ${item.title}`}
          aria-pressed={compared}
          disabled={!compared && compareFull}
          onClick={() => onCompare(item)}
        >
          {compared ? "Selected" : "Compare"}
        </button>
        {compared && <button type="button" className="discovery-text-button" onClick={onViewComparison}>View comparison</button>}
      </div>
    </article>
  );
}

function CareerComparison({ options, headingRef, showingMatches, scoreLabel, onRemove }) {
  if (!options.length) return null;

  return (
    <section className="discovery-comparison" aria-labelledby="discovery-comparison-title">
      <h3 id="discovery-comparison-title" ref={headingRef} tabIndex={-1}>Compare your options</h3>
      <p className="discovery-comparison-note">
        {options.length === 1 ? "Select another option to compare." : "Compare entry requirements, evidence, and first steps."}
      </p>
      <div className="discovery-comparison-grid">
        {options.map((item) => (
          <article className="discovery-comparison-option" key={item.id}>
            <p className="discovery-field">{item.route_type || kindLabels[item.kind] || displayLabel(item.kind)}</p>
            <h4>{item.title}</h4>
            {showingMatches && <p className="discovery-comparison-score">{Number.isFinite(item.match_score) ? `${Math.round(item.match_score)}/100 ${scoreLabel}` : "Model fit unavailable"}</p>}
            <dl>
              {item.description && <><dt>Overview</dt><dd>{item.description}</dd></>}
              {item.education_requirement && <><dt>Entry requirements</dt><dd>{item.education_requirement}</dd></>}
              {item.skills?.length > 0 && <><dt>Related skills</dt><dd>{item.skills.join(", ")}</dd></>}
              {item.subjects?.length > 0 && <><dt>Related subjects</dt><dd>{item.subjects.join(", ")}</dd></>}
              {showingMatches && item.why && <><dt>Why it matches</dt><dd>{item.why}</dd></>}
              {showingMatches && !item.why && item.evidence?.length > 0 && (
                <><dt>Profile evidence</dt><dd><MatchEvidence evidence={item.evidence.slice(0, 2)} /></dd></>
              )}
              {item.next_steps?.length > 0 && <><dt>First step</dt><dd>{item.next_steps[0]}</dd></>}
            </dl>
            <StudentUpdateLink url={item.source?.url} className="discovery-source">{item.source?.label || "View source"}</StudentUpdateLink>
            <button type="button" className="discovery-text-button" aria-label={`Remove ${item.title} from comparison`} onClick={() => onRemove(item.id)}>Remove</button>
          </article>
        ))}
      </div>
    </section>
  );
}

export default function CareerDiscovery() {
  const [searchParams, setSearchParams] = useSearchParams();
  const mode = searchParams.get("view") === "matches" ? "matches" : "catalog";
  const initialQuery = searchParams.get("query")?.slice(0, 160) || "";
  const [filters, setFilters] = useState({ mode, ...emptyFilters, query: initialQuery });
  const [draft, setDraft] = useState({ mode, value: initialQuery });
  const shortlist = useCareerShortlist("discovery");
  const [response, setResponse] = useState(null);
  const [context, setContext] = useState(null);
  const [globalOffset, setGlobalOffset] = useState(0);
  const [globalAttempt, setGlobalAttempt] = useState(0);
  const [globalCatalog, setGlobalCatalog] = useState({ key: "", loading: false, data: null, error: false });
  const [comparison, setComparison] = useState({ mode, items: [] });
  const resultHeading = useRef(null);
  const comparisonHeading = useRef(null);
  const request = useMemo(() => filters.mode === mode ? filters : { mode, ...emptyFilters }, [filters, mode]);
  const queryInput = draft.mode === mode ? draft.value : "";
  const showingMatches = mode === "matches";
  const showGlobal = !request.field && request.kind !== "pathway";
  const current = response?.request === request ? response : null;
  const data = current?.data;
  const loading = !current;
  const comparedOptions = comparison.mode === mode ? comparison.items : [];
  const compareFull = comparedOptions.length >= comparisonLimit;

  useEffect(() => {
    let active = true;
    const { mode, query, field, kind, offset } = request;
    const params = new URLSearchParams({ offset: String(offset), limit: String(pageSize) });
    if (query) params.set("query", query);
    if (field) params.set("field", field);
    if (kind) params.set("kind", kind);

    async function load() {
      try {
        const result = await get(`/career-discovery/${mode}?${params}`);
        if (!Array.isArray(result?.results) || !Array.isArray(result?.fields)) {
          throw new Error("Invalid career discovery response");
        }
        if (active) {
          setContext(result);
          setResponse({ request, data: result });
        }
      } catch (error) {
        if (active) setResponse({ request, errorStatus: error.status || true });
      }
    }

    void load();
    return () => { active = false; };
  }, [request]);

  useEffect(() => {
    if (!showGlobal) {
      setGlobalCatalog({ key: "", loading: false, data: null, error: false });
      return undefined;
    }
    const query = request.query.trim();
    const key = `${mode}|${query}|${globalOffset}|${globalAttempt}`;
    let active = true;
    setGlobalCatalog({ key, loading: true, data: null, error: false });
    const params = new URLSearchParams({ limit: String(pageSize), offset: String(globalOffset) });
    if (mode === "matches") params.set("matches_only", "true");
    if (query) params.set("query", query);
    get(`/career-discovery/global-occupations?${params}`)
      .then((data) => {
        if (!Array.isArray(data?.results)) throw new Error("Invalid global occupation response");
        if (active) setGlobalCatalog({ key, loading: false, data, error: false });
      })
      .catch(() => {
        if (active) setGlobalCatalog({ key, loading: false, data: null, error: true });
      });
    return () => { active = false; };
  }, [mode, request.query, globalOffset, globalAttempt, showGlobal]);

  function changeMode(nextMode) {
    setGlobalOffset(0);
    if (nextMode === mode) setGlobalAttempt((attempt) => attempt + 1);
    setDraft({ mode: nextMode, value: "" });
    setFilters({ mode: nextMode, ...emptyFilters });
    setComparison({ mode: nextMode, items: [] });
    if (nextMode !== mode) {
      setSearchParams(nextMode === "matches" ? { view: "matches" } : {}, { replace: true });
    }
  }

  function changeFilters(changes) {
    if ("query" in changes) setGlobalOffset(0);
    setFilters({ ...request, offset: 0, ...changes });
  }

  function setQueryInput(value) {
    setDraft({ mode, value });
  }

  function changePage(offset) {
    changeFilters({ offset });
    resultHeading.current?.focus();
  }

  function submitSearch(event) {
    event.preventDefault();
    const query = queryInput.trim();
    if (query === request.query && request.offset === 0 && !current?.errorStatus) return;
    changeFilters({ query });
  }

  function toggleComparison(item) {
    setComparison((previous) => {
      const items = previous.mode === mode ? previous.items : [];
      if (items.some((option) => option.id === item.id)) {
        return { mode, items: items.filter((option) => option.id !== item.id) };
      }
      return items.length < comparisonLimit ? { mode, items: [...items, item] } : previous;
    });
  }

  function removeComparedOption(id) {
    const heading = comparedOptions.length === 1 ? resultHeading.current : comparisonHeading.current;
    heading?.focus();
    setComparison({ mode, items: comparedOptions.filter((option) => option.id !== id) });
  }

  const resultCount = data?.match_count ?? 0;
  const hasFilters = Boolean(request.query || request.field || request.kind);
  const availableFields = context?.fields ?? [];
  const hasSelectedField = !request.field || availableFields.some(({ value }) => value === request.field);
  const pathwaysOnly = ["school", "exploring"].includes(context?.education_stage);
  const globalState = globalCatalog.key === `${mode}|${request.query.trim()}|${globalOffset}|${globalAttempt}` ? globalCatalog : null;
  const globalData = globalState?.data;
  const scoreLabel = context?.method?.score_label || "profile similarity";

  return (
    <StudentLayout className="discovery-page">
      <div className="discovery-content">
        <header className="discovery-intro">
          <div>
            <h1>Career Discovery</h1>
            <p>Explore study pathways and occupations that suit your education stage. Compare requirements, useful skills, and first steps.</p>
            <div className="discovery-actions">
              <button type="button" className="discovery-action primary" onClick={() => changeMode("matches")} disabled={showingMatches && loading}>
                <FaCompass aria-hidden="true" /> {showingMatches && loading ? "Analyzing profile…" : showingMatches ? "Run analysis again" : "Analyze my profile"}
              </button>
              {showingMatches && (
                <button type="button" className="discovery-action secondary" onClick={() => changeMode("catalog")}><FaSearch aria-hidden="true" /> Browse catalog</button>
              )}
              <Link className="discovery-action secondary" to="/saved-careers">Saved careers</Link>
            </div>
          </div>

          <div className="discovery-profile">
            <h2>Profile used for discovery</h2>
            <dl>
              <div><dt>Education stage</dt><dd>{context ? stageLabels[context.education_stage] || displayLabel(context.education_stage) : "—"}</dd></div>
              <div><dt>Education system</dt><dd>{context ? countryLabel(context.country) : "—"}</dd></div>
              <div><dt>Options for this stage</dt><dd>{context ? context.eligible_count.toLocaleString() : "—"}</dd></div>
            </dl>
            <Link to="/profile-setup">Update profile <FaArrowRight aria-hidden="true" /></Link>
          </div>
        </header>
        <ShortlistNotice shortlist={shortlist} label="Saved discovery options" />

        <section className="discovery-results" aria-labelledby="discovery-results-heading">
          <div className="discovery-results-heading">
            <div>
              <h2 id="discovery-results-heading" ref={resultHeading} tabIndex={-1}>{showingMatches ? "Your career matches" : "Career catalog"}</h2>
              {showingMatches && request.query && <p>Search results are ordered by relevance to your query.</p>}
              {!showingMatches && context && <p>{context.catalog_count.toLocaleString()} options in the full catalog. Your education stage determines which options appear here.</p>}
            </div>
            <Link to="/universities" className="discovery-study-link"><FaGraduationCap aria-hidden="true" /> Study options</Link>
          </div>

          <div className={`discovery-controls${pathwaysOnly ? " pathways-only" : ""}`}>
            <form className="discovery-search" onSubmit={submitSearch} role="search" aria-label="Search career options">
              <label htmlFor="discovery-query">Search careers and pathways</label>
              <div>
                <input id="discovery-query" type="search" maxLength={160} value={queryInput} onChange={(event) => setQueryInput(event.target.value)} placeholder="Search by title, subject, or skill" />
                <button type="submit" aria-label="Search career options"><FaSearch aria-hidden="true" /></button>
              </div>
            </form>
            <label className="discovery-filter">
              Field
              <select value={request.field} onChange={(event) => changeFilters({ field: event.target.value })}>
                <option value="">All fields</option>
                {!hasSelectedField && <option value={request.field}>{displayLabel(request.field)} (0)</option>}
                {availableFields.map(({ value, count }) => <option key={value} value={value}>{displayLabel(value)} ({count})</option>)}
              </select>
            </label>
            {context && !pathwaysOnly && (
              <label className="discovery-filter">
                Type
                <select value={request.kind} onChange={(event) => changeFilters({ kind: event.target.value })}>
                  <option value="">All types</option>
                  <option value="pathway">Study pathways</option>
                  <option value="occupation">Occupations</option>
                </select>
              </label>
            )}
          </div>

          {loading && <p className="discovery-state" role="status">{showingMatches ? "Analyzing your profile…" : "Loading the career catalog…"}</p>}
          {current?.errorStatus && (
            <div className="discovery-state error" role="alert">
              <p>{current.errorStatus === 401 || current.errorStatus === 403 ? "Career Discovery requires a signed-in student account." : "Career Discovery could not load these options. Try again."}</p>
              <button type="button" className="discovery-action neutral" onClick={() => setFilters({ ...request })}>Retry</button>
            </div>
          )}

          {data && (
            <>
              {showingMatches && <MatchAnalysis analysis={data.analysis} method={data.method} />}
              {data.needs_profile && (
                <div className="discovery-note">
                  <span>Add your education stage, subjects, skills, and interests to get personalized matches.</span>
                  <Link to="/profile-setup">Complete profile</Link>
                </div>
              )}
              <CareerComparison options={comparedOptions} headingRef={comparisonHeading} showingMatches={showingMatches} scoreLabel={scoreLabel} onRemove={removeComparedOption} />
              <div className="discovery-list-heading">
                <span role="status">{resultCount.toLocaleString()} {resultCount === 1 ? "option" : "options"}{showingMatches && data.scored_count > 0 && data.scored_count < resultCount && ` · ${data.scored_count.toLocaleString()} scored`}</span>
                {hasFilters && <button type="button" onClick={() => { setQueryInput(""); changeFilters(emptyFilters); }}>Clear filters</button>}
              </div>
              {compareFull && <p className="discovery-comparison-limit" role="status">Remove one of the {comparisonLimit} selected options to compare another.</p>}
              {data.results.length > 0 ? (
                <div className="discovery-grid">
                  {data.results.map((item) => (
                    <CareerCard
                      key={item.id}
                      item={item}
                      showingMatches={showingMatches}
                      scoreLabel={scoreLabel}
                      compared={comparedOptions.some((option) => option.id === item.id)}
                      compareFull={compareFull}
                      shortlist={shortlist}
                      onCompare={toggleComparison}
                      onViewComparison={() => comparisonHeading.current?.focus()}
                    />
                  ))}
                </div>
              ) : (
                <div className="discovery-state">
                  {hasFilters ? "No options match these filters. Clear filters or try a different search." : showingMatches ? "Browse the catalog for options available at your education stage." : "There are no catalog options for this profile yet."}
                  {showingMatches && !hasFilters && <button type="button" className="discovery-action neutral" onClick={() => changeMode("catalog")}>Browse catalog</button>}
                </div>
              )}

              {resultCount > data.limit && (
                <nav className="discovery-pagination" aria-label="Career result pages">
                  <button type="button" disabled={data.offset === 0} aria-label="Previous result page" onClick={() => changePage(Math.max(0, data.offset - data.limit))}><FaArrowLeft aria-hidden="true" /> Previous</button>
                  <span>{data.results.length ? data.offset + 1 : 0}–{data.offset + data.results.length} of {resultCount}</span>
                  <button type="button" disabled={data.offset + data.limit >= resultCount} aria-label="Next result page" onClick={() => changePage(data.offset + data.limit)}>Next <FaArrowRight aria-hidden="true" /></button>
                </nav>
              )}
            </>
          )}
        </section>
        {showGlobal && (
          <section className="discovery-global-catalog" aria-labelledby="global-occupation-heading">
            <div className="discovery-results-heading">
              <div>
                <h2 id="global-occupation-heading">{showingMatches ? "Long-term careers related to your profile" : "Explore global occupations"}</h2>
                <p>Your subjects, interests and skills help rank these career ideas. Relevance reflects shared profile signals, not a prediction of success. Use the study pathways above to plan your next education step.</p>
              </div>
            </div>
            {(!globalState || globalState.loading) && <p className="discovery-state" role="status">Searching the global occupation catalog…</p>}
            {globalState?.error && <div className="discovery-state">
              <p>The global occupation catalog could not be loaded.</p>
              <button type="button" className="discovery-action neutral" onClick={() => setGlobalAttempt((attempt) => attempt + 1)}>Try again</button>
            </div>}
            {globalData?.results?.length > 0 && (
              <>
                <div className="discovery-grid">
                  {globalData.results.map((item, index) => (
                    <article className="discovery-card" key={item.id}>
                      <div className="discovery-card-meta">
                        <span>{showingMatches && globalData.offset === 0 && index === 0 ? "Top global match" : item.route_type}</span>
                        {item.match_score != null && <strong>{item.match_score}/100 relevance</strong>}
                      </div>
                      <h3>{item.title}</h3>
                      {item.isco_code && <p className="discovery-field">ISCO-08 {item.isco_code}</p>}
                      <p className="discovery-description">{item.description || "Occupation entry from the ESCO global taxonomy."}</p>
                      {item.why && <p className="discovery-explanation">{item.why}</p>}
                      {item.skills?.length > 0 && <p className="discovery-skills"><strong>Associated skills</strong> {item.skills.slice(0, 10).join(", ")}</p>}
                      <p className="discovery-source-scope">Not a local eligibility decision. Confirm course, admission and licensing requirements in your country.</p>
                      <div className="discovery-card-actions">
                        <CareerSaveButton id={item.id} item={item} title={item.title} shortlist={shortlist} className="discovery-action neutral" />
                        <StudentUpdateLink url={item.source?.url} className="discovery-action neutral">ESCO source</StudentUpdateLink>
                      </div>
                    </article>
                  ))}
                </div>
                {globalData.match_count > globalData.limit && (
                  <nav className="discovery-pagination" aria-label="Global occupation results">
                    <button type="button" disabled={globalData.offset === 0} onClick={() => setGlobalOffset(Math.max(0, globalData.offset - globalData.limit))}><FaArrowLeft aria-hidden="true" /> Previous</button>
                    <span>{globalData.offset + 1}–{Math.min(globalData.offset + globalData.results.length, globalData.match_count)} of {globalData.match_count}</span>
                    <button type="button" disabled={globalData.offset + globalData.limit >= globalData.match_count} onClick={() => setGlobalOffset(globalData.offset + globalData.limit)}>Next <FaArrowRight aria-hidden="true" /></button>
                  </nav>
                )}
              </>
            )}
            {globalData?.ranking_unavailable && <p className="discovery-state" role="status">Personalized global ranking is temporarily unavailable. You can still browse the catalogue.</p>}
            {globalData && !globalData.results?.length && !globalData.ranking_unavailable && <p className="discovery-state">{showingMatches ? "No related global careers found. Add specific skills or interests to your profile, or broaden your search." : "No global occupations match this search."}</p>}
          </section>
        )}
      </div>
    </StudentLayout>
  );
}
