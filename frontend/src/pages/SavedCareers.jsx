import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FaBookmark, FaCodeBranch, FaTrashAlt } from "react-icons/fa";
import { ShortlistNotice } from "../components/CareerSaveButton";
import StudentUpdateLink from "../components/StudentUpdateLink";
import useCareerShortlist from "../hooks/useCareerShortlist";
import StudentLayout from "../layouts/StudentLayout";
import { getMyRecommendationRanking } from "../services/recommendationService";
import { careerIdOf, compareCareersPath, matchScoreOf } from "../services/careerEvidence.mjs";
import "../styles/workspace-account.css";

function SkillTags({ skills }) {
  if (!skills?.length) return null;
  return <ul className="cc-chip-list" aria-label="Related skills">
    {skills.slice(0, 5).map((skill) => <li key={skill}>{skill}</li>)}
  </ul>;
}

function RemoveButton({ title, pending, onRemove }) {
  return <button type="button" className="cc-btn secondary shortlist-remove" disabled={pending}
    aria-label={`Remove ${title} from shortlist`} onClick={onRemove}>
    <FaTrashAlt aria-hidden="true" /> {pending ? "Removing…" : "Remove"}
  </button>;
}

function SavedDiscoveryCard({ option, shortlist }) {
  const title = option.title || "Unavailable catalog option";
  const discoveryUrl = `/career-discovery?${new URLSearchParams({ query: title })}`;
  return (
    <article className="cc-card shortlist-card">
      <div className="shortlist-card-meta">
        {option.available && <span>{[option.route_type, option.field].filter(Boolean).join(" · ")}</span>}
        {!option.available && <span>Catalog listing unavailable</span>}
      </div>
      <h3>{title}</h3>
      {option.description && <p>{option.description}</p>}
      <SkillTags skills={option.skills} />
      {option.education_requirement && <p><strong>Entry preparation</strong> {option.education_requirement}</p>}
      {option.next_steps?.[0] && <p><strong>First step</strong> {option.next_steps[0]}</p>}
      <div className="cc-actions">
        {option.available && <Link className="cc-btn secondary" to={`/recommendations?${new URLSearchParams({ pathwayId: option.id })}#pathway-explorer`}>Open pathway explorer</Link>}
        {option.available && <Link className="cc-btn secondary" to={discoveryUrl}>Find in Career Discovery</Link>}
        <StudentUpdateLink url={option.source?.url} className="shortlist-source">View source</StudentUpdateLink>
        <RemoveButton title={title} pending={shortlist.pending.has(option.id)} onRemove={() => shortlist.change(option, false)} />
      </div>
    </article>
  );
}

export default function SavedCareers() {
  const careers = useCareerShortlist("career");
  const discovery = useCareerShortlist("discovery");
  const [matches, setMatches] = useState([]);
  const [chosen, setChosen] = useState([]);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    let active = true;
    getMyRecommendationRanking().then(({ recommendations }) => { if (active) setMatches(recommendations); })
      .catch(() => { if (active) setMatches([]); });
    return () => { active = false; };
  }, []);

  const matchById = new Map(matches.map((row) => [careerIdOf(row), row]));
  const careerRows = careers.items || [];
  const discoveryRows = discovery.items || [];
  const selected = chosen.filter((id) => careerRows.some((career) => careerIdOf(career) === id && career.available !== false));
  const search = query.trim().toLowerCase();
  const matchesQuery = (item) => !search || [item.title, item.field, item.route_type, ...(item.required_skills || item.skills || [])]
    .some((value) => value && value.toLowerCase().includes(search));
  const visibleCareers = filter !== "discovery" ? careerRows.filter(matchesQuery) : [];
  const visibleDiscovery = filter !== "careers" ? discoveryRows.filter(matchesQuery) : [];
  const hasSaves = careerRows.length > 0 || discoveryRows.length > 0;
  const isLoading = (!careers.items && !careers.loadError) || (!discovery.items && !discovery.loadError);

  function toggle(id) {
    setChosen((items) => items.includes(id) ? items.filter((value) => value !== id) : [...selected, id].slice(0, 3));
  }

  async function remove(career) {
    if (await careers.change(career, false)) setChosen((items) => items.filter((id) => id !== careerIdOf(career)));
  }

  return (
    <StudentLayout className="workspace-account">
      <header className="cc-page-header">
        <div><h1>Saved Careers</h1><p>Review your saved careers and study options. Compare careers and revisit the requirements for each pathway.</p></div>
        <div className="cc-actions">
          <Link className="cc-btn" to="/career-discovery">Explore careers</Link>
          <Link className="cc-btn secondary" to="/recommendations">View recommendations</Link>
        </div>
      </header>
      <ShortlistNotice shortlist={careers} label="Saved careers" />
      <ShortlistNotice shortlist={discovery} label="Saved discovery options" />
      {isLoading && <p className="cc-status" role="status">Loading your shortlist…</p>}
      {!isLoading && careers.items && discovery.items && !hasSaves && (
        <section className="cc-empty"><FaBookmark aria-hidden="true" /><h2>Your shortlist is empty</h2>
          <p>Save a career or pathway from Recommendations or Career Discovery to find it here.</p>
          <Link className="cc-btn" to="/career-discovery">Browse career options</Link>
        </section>
      )}
      {hasSaves && <>
        <section className="cc-card shortlist-filters" aria-label="Filter your shortlist">
          <div className="shortlist-tabs" role="group" aria-label="Saved item type">
            {[["all", "All saved", careerRows.length + discoveryRows.length], ["careers", "Individual careers", careerRows.length],
              ["discovery", "Discovery options", discoveryRows.length]].map(([value, label, count]) => (
              <button className="cc-btn secondary" type="button" key={value} aria-pressed={filter === value}
                onClick={() => setFilter(value)}>{label} <span>{count}</span></button>
            ))}
          </div>
          <label>Search shortlist<input className="cc-input" type="search" placeholder="Name, field, or skill" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        </section>

        {!visibleCareers.length && !visibleDiscovery.length && <p className="cc-status" role="status">No saved items match these filters.</p>}
        {visibleCareers.length > 0 && <section className="shortlist-section" aria-labelledby="shortlist-careers">
          <section className="cc-card shortlist-toolbar" aria-label="Compare saved careers">
            <div><h2 id="shortlist-careers">Individual careers</h2><p>Choose two or three careers to compare their requirements and skills.</p></div>
            <div className="cc-actions">
              <span className="shortlist-count" aria-live="polite">{selected.length} selected</span>
              {selected.length >= 2
                ? <Link className="cc-btn" to={compareCareersPath(...selected)}><FaCodeBranch aria-hidden="true" /> Compare careers</Link>
                : <button className="cc-btn" type="button" disabled><FaCodeBranch aria-hidden="true" /> Compare careers</button>}
            </div>
          </section>
          <div className="shortlist-grid">
            {visibleCareers.map((career) => {
              const id = careerIdOf(career);
              const score = matchScoreOf(matchById.get(id));
              const available = career.available !== false;
              const checked = selected.includes(id);
              return (
                <article className="cc-card shortlist-card" key={id}>
                  <div className="shortlist-card-meta">
                    {career.field && <span>{career.field}</span>}
                    {available && score !== null && <strong>{score.toLocaleString("en", { maximumFractionDigits: 2 })}% profile match</strong>}
                    {!available && <span>Career unavailable</span>}
                  </div>
                  <h3>{available ? <Link to={`/career/${id}`}>{career.title}</Link> : career.title}</h3>
                  {career.overview && <p>{career.overview}</p>}
                  <SkillTags skills={career.required_skills} />
                  {available && <label className="shortlist-select">
                    <input type="checkbox" checked={checked} disabled={!checked && selected.length === 3} onChange={() => toggle(id)} />
                    Select {career.title} for comparison
                  </label>}
                  <div className="cc-actions">
                    {available && <Link className="cc-btn secondary" to={`/career/${id}`}>View career</Link>}
                    <RemoveButton title={career.title} pending={careers.pending.has(id)} onRemove={() => remove(career)} />
                  </div>
                </article>
              );
            })}
          </div>
        </section>}
        {visibleDiscovery.length > 0 && <section className="shortlist-section" aria-labelledby="shortlist-discovery">
          <header className="shortlist-section-heading"><h2 id="shortlist-discovery">Discovery options</h2><p>Review study routes, occupations, and practical next steps you saved from the catalog.</p></header>
          <div className="shortlist-grid">
            {visibleDiscovery.map((option) => <SavedDiscoveryCard key={option.id} option={option} shortlist={discovery} />)}
          </div>
        </section>}
      </>}
    </StudentLayout>
  );
}
