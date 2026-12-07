import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FaArrowRight, FaExternalLinkAlt, FaSearch } from "react-icons/fa";
import LearningRail, { LearningArtwork, LearningCard, learningFormatLabel } from "../components/LearningRail";
import LearningCollections, { LearningActivity, PracticalLearning } from "../components/LearningCollections";
import YouTubeLearningLibrary from "../components/YouTubeLearningLibrary";
import { auth } from "../firebase/firebase";
import StudentLayout from "../layouts/StudentLayout";
import { discoverLearningOnline, getLearningCatalog, getLearningHome, updateLearningState } from "../services/learningService";
import { webResourceUrl } from "../services/learningLinks";

const catalogLimit = 24;
const catalogFields = ["q", "category", "format", "difficulty", "language", "provider", "academic_level", "duration_max", "is_free", "verification", "featured", "skill", "career", "collection", "sort", "offset"];

function LearningSkeleton({ text }) {
  return (
    <div role="status">
      <span className="sr-only">{text}</span>
      <div className="learning-skeleton-grid" aria-hidden="true"><span /><span /><span /></div>
    </div>
  );
}

function Filter({ name, label, options, filters }) {
  if (!options?.length) return null;
  return (
    <label><span>{label}</span>
      <select className="cc-select" name={name} defaultValue={filters.get(name) || ""}>
        <option value="">Any</option>
        {options.map((value) => <option key={value} value={value}>{name === "format" ? learningFormatLabel(value) : value}</option>)}
      </select>
    </label>
  );
}

function CatalogSearch({ params, catalogMode, catalog, categories, onSubmit }) {
  const facets = catalog?.facets || {};
  const activeFacets = catalogFields.slice(2, -1).some((field) => params.has(field));
  return (
    <form key={params.toString()} className="cc-card learning-search" onSubmit={onSubmit} role="search" aria-label="Learning catalog search">
      {params.has("collection") && <input name="collection" type="hidden" value={params.get("collection")} />}
      <div className="learning-search-field">
        <label><span>Search learning content</span>
          <input className="cc-input" type="search" name="q" maxLength={120} defaultValue={params.get("q") || ""} placeholder="Search courses, skills, videos, subjects, research…" />
        </label>
        <button className="cc-btn" type="submit"><FaSearch aria-hidden="true" /> Search catalog + web</button>
      </div>
      <p className="learning-search-help">Searches this learning catalogue and current results from connected public providers. Live results open on their original sites.</p>
      {catalogMode && (
        <details className="learning-search-options" open={activeFacets || undefined}>
          <summary>Filter and sort</summary>
          <div className="learning-search-grid">
            <Filter name="category" label="Category" options={categories.map(({ name }) => name)} filters={params} />
            <Filter name="format" label="Format" options={facets.formats} filters={params} />
            <Filter name="difficulty" label="Difficulty" options={facets.difficulties} filters={params} />
            <Filter name="academic_level" label="Education stage" options={facets.academic_levels} filters={params} />
            <Filter name="language" label="Language" options={facets.languages} filters={params} />
            <Filter name="provider" label="Provider" options={facets.providers} filters={params} />
            <Filter name="skill" label="Skill" options={facets.skills} filters={params} />
            <Filter name="career" label="Career field" options={facets.career_fields} filters={params} />
            <label><span>Duration</span>
              <select className="cc-select" name="duration_max" defaultValue={params.get("duration_max") || ""}>
                <option value="">Any duration</option><option value="30">30 minutes or less</option>
                <option value="60">1 hour or less</option><option value="180">3 hours or less</option>
              </select>
            </label>
            <label><span>Price</span>
              <select className="cc-select" name="is_free" defaultValue={params.get("is_free") || ""}>
                <option value="">Any verified status</option><option value="true">Free</option><option value="false">Paid</option>
              </select>
            </label>
            <label><span>Sort by</span>
              <select className="cc-select" name="sort" defaultValue={params.get("sort") || "relevant"}>
                <option value="relevant">Most relevant</option><option value="recent">Recently added</option><option value="verified">Recently verified</option><option value="shortest">Shortest duration</option>
                <option value="recommended">Recommended for you</option>
              </select>
            </label>
            <label><span>Source status</span>
              <select className="cc-select" name="verification" defaultValue={params.get("verification") || ""}>
                <option value="">All published sources</option><option value="verified">Provider verified</option><option value="reviewed">Reviewed by an editor</option>
              </select>
            </label>
            <label><span>Featured items</span>
              <select className="cc-select" name="featured" defaultValue={params.get("featured") || ""}>
                <option value="">Show all</option><option value="true">Featured only</option>
              </select>
            </label>
          </div>
        </details>
      )}
    </form>
  );
}

function LiveDiscovery({ query, state, retry }) {
  if (!query) return null;
  if (query.length < 3) return <p className="cc-status">Enter at least 3 characters to search live providers.</p>;
  if (!state || state.query !== query || state.loading) return (
    <section className="learning-live-discovery" aria-busy="true" aria-labelledby="learning-live-title">
      <h2 id="learning-live-title">Searching the web now</h2>
      <p role="status">Checking Crossref research and configured video providers for “{query}”…</p>
    </section>
  );
  if (state.error) return (
    <section className="learning-live-discovery" aria-labelledby="learning-live-title">
      <h2 id="learning-live-title">Live internet search</h2>
      <p>Live sources could not be reached. Your Career Compass catalogue results remain available.</p>
      <button className="cc-btn secondary" type="button" onClick={retry}>Try live search again</button>
    </section>
  );
  const items = state.data?.items || [];
  const providers = state.data?.providers || [];
  return (
    <section className="learning-live-discovery" aria-labelledby="learning-live-title">
      <header className="learning-section-heading">
        <div><h2 id="learning-live-title">Live internet results</h2><p className="learning-section-description">Fresh provider metadata for “{query}”. Open each source to confirm access and details.</p></div>
        <span className="learning-live-badge">LIVE SEARCH</span>
      </header>
      <ul className="learning-live-providers" aria-label="Live search providers">
        {providers.map((provider) => <li key={provider.id} data-state={provider.status}>
          <strong>{provider.name}</strong>
          <span>{provider.status === "setup_required" ? "Video search needs an API key" : provider.status === "unavailable" ? "Temporarily unavailable" : `${provider.count} found`}</span>
        </li>)}
      </ul>
      {items.length ? <div className="learning-result-grid learning-live-grid">
        {items.map((item) => {
          const href = webResourceUrl(item.source_url);
          return <article className="learning-live-card" key={item.id} data-format={item.format}>
            <p className="learning-card-provider">{item.live_source} · {item.format === "article" ? "Research paper" : "Video"}</p>
            <h3>{item.title}</h3>
            <p className="learning-card-description">{item.description}</p>
            {item.provider_published_at && <p className="learning-card-meta"><time dateTime={item.provider_published_at}>{new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(Date.parse(item.provider_published_at))}</time></p>}
            {item.channel_title && <p className="learning-card-meta">Channel: {item.channel_title}</p>}
            <a className="cc-btn secondary" href={href || undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!href}>
              Open original source <FaExternalLinkAlt aria-hidden="true" />
            </a>
          </article>;
        })}
      </div> : <p className="cc-status">No live matches were returned. Try a broader subject or use the catalogue results below.</p>}
      <p className="learning-live-disclaimer">Live results are not stored in your account. Publisher access, price, and availability may vary.</p>
    </section>
  );
}

function HubStatus({ message, retry }) {
  return (
    <div className="cc-error" role="alert">
      <p>{message}</p>
      <button className="cc-btn secondary" type="button" onClick={retry}>Try again</button>
    </div>
  );
}

export default function LearningHub() {
  const [params, setParams] = useSearchParams();
  const [home, setHome] = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [retry, setRetry] = useState(0);
  const [liveRetry, setLiveRetry] = useState(0);
  const [liveSearch, setLiveSearch] = useState(null);
  const [updates, setUpdates] = useState({});
  const [busy, setBusy] = useState("");
  const [status, setStatus] = useState({ text: "", error: false });

  const catalogMode = params.has("browse") || catalogFields.some((field) => params.has(field));
  const savedMode = params.get("view") === "saved" && !catalogMode;
  const catalogKey = catalogMode ? params.toString() : null;
  const liveQuery = catalogMode ? (params.get("q") || "").trim() : "";
  const currentCatalog = catalog?.key === catalogKey && catalog.attempt === retry ? catalog : null;

  useEffect(() => {
    if (catalogMode) return;
    let active = true;
    getLearningHome().then((data) => {
      if (active) setHome({ data, attempt: retry });
    }).catch(() => { if (active) setHome({ error: true, attempt: retry }); });
    return () => { active = false; };
  }, [catalogMode, retry]);

  useEffect(() => {
    if (catalogKey == null) return;
    let active = true;
    const incoming = new URLSearchParams(catalogKey);
    const query = { limit: catalogLimit };
    for (const name of catalogFields) if (incoming.has(name)) query[name] = incoming.get(name);
    getLearningCatalog(query).then((data) => {
      if (active) setCatalog({ key: catalogKey, data, attempt: retry });
    }).catch(() => { if (active) setCatalog({ key: catalogKey, error: true, attempt: retry }); });
    return () => { active = false; };
  }, [catalogKey, retry]);

  useEffect(() => {
    if (!catalogMode || liveQuery.length < 3) {
      setLiveSearch(null);
      return undefined;
    }
    let active = true;
    setLiveSearch({ query: liveQuery, loading: true });
    discoverLearningOnline(liveQuery).then((data) => {
      if (active) setLiveSearch({ query: liveQuery, data });
    }).catch(() => {
      if (active) setLiveSearch({ query: liveQuery, error: true });
    });
    return () => { active = false; };
  }, [catalogMode, liveQuery, liveRetry]);

  function refresh() {
    setRetry((value) => value + 1);
  }

  function search(event) {
    event.preventDefault();
    const next = new URLSearchParams({ browse: "1" });
    for (const [key, value] of new FormData(event.currentTarget)) {
      if (value.trim() && !(key === "sort" && value === "relevant")) next.set(key, value.trim());
    }
    setParams(next);
  }

  function changePage(offset) {
    const next = new URLSearchParams(params);
    next.set("offset", offset);
    setParams(next);
    requestAnimationFrame(() => document.getElementById("learning-catalog-title")?.focus());
  }

  async function updateItem(item, values, message) {
    if (busy) return;
    setBusy(item.id);
    setStatus({ text: "", error: false });
    try {
      const result = await updateLearningState(item.id, values);
      setUpdates((current) => ({ ...current, [item.id]: { ...item, progress: result.progress } }));
      setStatus({ text: message, error: false, dismissed: values.dismissed ? item : null });
    } catch {
      setStatus({ text: "Your learning preference could not be saved. Try again.", error: true });
    } finally {
      setBusy("");
    }
  }

  const visibleHome = home?.attempt === retry ? home : null;
  const hub = catalogMode ? null : visibleHome?.data;
  const results = currentCatalog?.data;
  const categories = catalogMode ? results?.categories || [] : hub?.categories || [];
  const collection = params.get("collection");
  const catalogTitle = params.get("category") || (collection === "practical" ? "Build skills for paid work"
    : collection === "profile" ? "Matched to your profile" : liveQuery ? "Career Compass catalogue results" : "Catalog results");
  const withUpdate = (items = []) => items.map((item) => updates[item.id] ? { ...item, progress: updates[item.id].progress } : item);
  const savedItems = [...new Map([...(hub?.saved || []), ...Object.values(updates)].map((item) => [item.id, item])).values()]
    .filter((item) => item.progress?.saved);
  const homeCollections = hub && {
    ...hub,
    ...Object.fromEntries(["recommendations", "recently_added", "recently_verified", "foundations", "featured"].map((key) => [key, withUpdate(hub[key])])),
    recommendation_groups: Object.fromEntries(Object.entries(hub.recommendation_groups || {}).map(([key, items]) => [key, withUpdate(items)])),
    skill_gap_courses: (hub.skill_gap_courses || []).map(({ skill, items }) => ({ skill, items: withUpdate(items) })),
  };
  const context = hub?.learner_context;
  const profileLabels = [...new Set([context?.qualification || context?.academic_level, context?.academic_field, context?.country].filter(Boolean))];
  const learner = auth.currentUser?.displayName?.trim().split(/\s+/)[0];
  const cover = hub?.featured?.[0] || hub?.recommendations?.[0] || hub?.foundations?.[0];
  const saveToggle = (item) => updateItem(item, { saved: !item.progress?.saved }, item.progress?.saved ? "Removed from saved learning." : "Added to saved learning.");
  const dismiss = (item) => updateItem(item, { dismissed: true }, "Removed from your suggestions.");
  const railProps = { onSave: saveToggle, busy };
  const offset = results?.offset || 0;

  return (
    <StudentLayout className="learning-hub">
      <header className="learning-hero">
        <div>
          <h1>Your Personal Learning Universe</h1>
          <p>{context?.career_goal ? `${learner ? learner + ", build" : "Build"} the skills for your goal of ${context.career_goal}.`
            : `${learner ? learner + ", choose" : "Choose"} a course, playlist, or project for your next step.`}</p>
          {profileLabels.length > 0 && (
            <ul className="learning-profile-context" aria-label="Your academic context">
              {profileLabels.map((label) => <li key={label}>{label}</li>)}
            </ul>
          )}
          <div className="cc-actions">
            {catalogMode || savedMode ? <Link className="cc-btn" to="/learning">See your learning</Link> : <Link className="cc-btn" to="/learning?browse=1">Browse catalog <FaArrowRight aria-hidden="true" /></Link>}
            <Link className="cc-btn secondary" to="/learning-plan">Learning planner</Link>
            {!savedMode && <Link className="cc-btn secondary" to="/learning?view=saved">Saved learning</Link>}
          </div>
        </div>
        {cover && <LearningArtwork item={cover} hideLabel decorative priority />}
      </header>
      {status.text && (
        <div className="cc-status" role={status.error ? "alert" : "status"}>
          {status.text}
          {status.dismissed && <button type="button" className="learning-subtle-button" disabled={Boolean(busy)}
            onClick={() => updateItem(status.dismissed, { dismissed: false }, "Suggestion restored.")}>Undo dismissal</button>}
        </div>
      )}
      <CatalogSearch params={params} catalogMode={catalogMode} catalog={results} categories={categories} onSubmit={search} />
      {catalogMode && liveQuery && <LiveDiscovery query={liveQuery} state={liveSearch} retry={() => setLiveRetry((value) => value + 1)} />}
      {catalogMode && categories.length > 0 && (
        <nav aria-label="Learning categories">
          <ul className="learning-categories">
            {categories.map(({ name, count }) => {
              const next = new URLSearchParams(params);
              next.set("category", name);
              next.delete("offset");
              return <li key={name}><Link aria-current={params.get("category") === name ? "page" : undefined} to={"/learning?" + next.toString()}>{name} {Number.isFinite(count) && <small>{count}</small>}</Link></li>;
            })}
          </ul>
        </nav>
      )}

      {savedMode ? (
        <section aria-labelledby="saved-learning-heading">
          <header className="learning-section-heading"><h2 id="saved-learning-heading">Saved learning</h2></header>
          {!visibleHome && <LearningSkeleton text="Loading saved resources" />}
          {visibleHome?.error && <HubStatus message="Saved resources could not be loaded." retry={refresh} />}
          {hub && !savedItems.length && <div className="cc-empty"><h3>No saved resources yet</h3><p>Save a course, video, or article to return to it here.</p><Link className="cc-btn secondary" to="/learning?browse=1">Browse learning</Link></div>}
          {savedItems.length > 0 && <div className="learning-result-grid">{savedItems.map((item) => <LearningCard key={item.id} item={item} {...railProps} />)}</div>}
        </section>
      ) : catalogMode ? (
        <section aria-labelledby="learning-catalog-title">
          <header className="learning-section-heading">
            <h2 id="learning-catalog-title" tabIndex={-1}>{catalogTitle}</h2>
            <Link className="cc-btn secondary" to="/learning?browse=1">Clear filters</Link>
          </header>
          {!currentCatalog && <LearningSkeleton text="Loading the learning catalog" />}
          {currentCatalog?.error && <HubStatus message="The learning catalog could not be loaded." retry={refresh} />}
          {results?.items?.length === 0 && <p className="cc-status">No learning content matches these filters.</p>}
          {results?.items?.length > 0 && <>
            <p role="status">{offset + 1}–{offset + results.items.length} of {results.total} results</p>
            <div className="learning-result-grid">{withUpdate(results.items).map((item) => <LearningCard key={item.id} item={item} showOutcome={collection === "practical"} {...railProps} />)}</div>
            {(offset > 0 || offset + results.items.length < results.total) && (
              <nav className="learning-pagination" aria-label="Catalog pages">
                <button className="cc-btn secondary" type="button" disabled={!offset} onClick={() => changePage(Math.max(0, offset - catalogLimit))}>Previous page</button>
                <button className="cc-btn secondary" type="button" disabled={offset + results.items.length >= results.total} onClick={() => changePage(offset + catalogLimit)}>Next page</button>
              </nav>
            )}
          </>}
        </section>
      ) : (
        <>
          {!visibleHome && <LearningSkeleton text="Loading your learning workspace" />}
          {visibleHome?.error && <HubStatus message="Your learning workspace could not be loaded." retry={refresh} />}
          {hub && <>
            <LearningRail title="Continue learning" description="Pick up where you last opened a lesson." items={withUpdate(hub.continue_learning)} {...railProps} />
            {!hub.personalized && <p className="cc-status">Explore the foundation materials below. <Link className="learning-text-link" to="/profile-setup">Add subjects, interests, and skills for personal suggestions</Link>.</p>}
            <LearningCollections home={homeCollections} excluded={(hub.continue_learning || []).map(({ id }) => id)} onDismiss={dismiss} {...railProps} />
            <PracticalLearning items={withUpdate(hub.practical_courses)} {...railProps} />
            <YouTubeLearningLibrary />
            <LearningActivity stats={hub.stats} achievements={hub.achievements} assessment={hub.assessment_summary} />
            <LearningRail title="Saved learning" items={savedItems} compact {...railProps} />
            <LearningRail title="Recently viewed" items={withUpdate(hub.recently_viewed)} compact {...railProps} />
            <LearningRail title="Completed learning" items={withUpdate(hub.completed)} compact {...railProps} />
          </>}
        </>
      )}
    </StudentLayout>
  );
}
