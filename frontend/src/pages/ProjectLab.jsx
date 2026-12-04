import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { LearningCard } from "../components/LearningRail";
import StudentLayout from "../layouts/StudentLayout";
import { getLearningCatalog, learningItemPath } from "../services/learningService";
import { getLearningPortfolio, setProjectPortfolio } from "../services/learningStudioService";
import StudentUpdateLink from "../components/StudentUpdateLink";
import "../styles/learning-studio.css";

const pageSize = 12;

function Portfolio() {
  const [projects, setProjects] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    getLearningPortfolio({ signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setProjects(data.projects);
    }).catch(() => {
      if (!controller.signal.aborted) setError("Your portfolio could not be loaded.");
    });
    return () => controller.abort();
  }, [attempt]);

  async function remove(id) {
    setBusy(id);
    setError("");
    try {
      await setProjectPortfolio(id, false);
      setProjects((items) => items.filter((item) => item.id !== id));
    } catch {
      setError("That project could not be removed. Try again.");
    } finally {
      setBusy("");
    }
  }

  return <section aria-labelledby="portfolio-title">
    <header className="learning-section-heading"><h2 id="portfolio-title">Private portfolio</h2></header>
    {error && <p className="cc-status" role="alert">{error} <button className="cc-btn secondary" type="button" onClick={() => { setError(""); setAttempt(attempt + 1); }}>Reload portfolio</button></p>}
    {!error && !projects && <p className="cc-status" role="status">Loading portfolio…</p>}
    {projects?.length === 0 && <div className="cc-empty"><h3>Your portfolio is empty</h3><p>Complete a project and save your evidence, then add it from the project page.</p><Link className="cc-btn" to="/learning/projects">Browse projects</Link></div>}
    {projects?.length > 0 && <div className="learning-result-grid">{projects.map((item) => (
      <article className="cc-card studio-panel" key={item.id}>
        <p className="studio-hint">{item.category} · Self-reported evidence</p>
        <h3>{item.title}</h3>
        <p>{item.project.summary}</p>
        {item.project.reflection && <p>{item.project.reflection}</p>}
        {item.available === false && <p className="studio-hint">The project is no longer in the published catalog.</p>}
        <div className="cc-actions">
          {item.available && <Link className="cc-btn secondary" to={learningItemPath(item.id)}>Open project</Link>}
          <StudentUpdateLink url={item.project.evidence_url} className="learning-text-link">View evidence</StudentUpdateLink>
          <button className="cc-btn secondary" type="button" disabled={Boolean(busy)} onClick={() => remove(item.id)}>Remove from portfolio</button>
        </div>
      </article>
    ))}</div>}
  </section>;
}

export default function ProjectLab() {
  const [params] = useSearchParams();
  const isPortfolio = params.get("view") === "portfolio";
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const current = result?.offset === offset && result?.attempt === attempt ? result : null;

  useEffect(() => {
    if (isPortfolio) return;
    const controller = new AbortController();
    getLearningCatalog({ format: "project", limit: pageSize, offset }, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setResult({ offset, attempt, data });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ offset, attempt, error: true });
    });
    return () => controller.abort();
  }, [offset, attempt, isPortfolio]);

  return (
    <StudentLayout className="learning-course studio-lab">
      <header className="cc-page-header">
        <div><h1>Project Lab</h1><p>Practise a skill, work through project instructions, and record evidence of what you built.</p></div>
        <div className="cc-actions">
          <Link className="cc-btn secondary" to={isPortfolio ? "/learning/projects" : "/learning/projects?view=portfolio"}>{isPortfolio ? "Browse projects" : "Private portfolio"}</Link>
          <Link className="cc-btn secondary" to="/learning">Learning Hub</Link>
        </div>
      </header>
      {isPortfolio ? <Portfolio /> : <>
      {!current && <div role="status"><span className="sr-only">Loading projects</span><div className="learning-skeleton-grid" aria-hidden="true"><span /><span /><span /></div></div>}
      {current?.error && <div className="cc-error" role="alert"><h2>Projects could not be loaded</h2><button className="cc-btn secondary" type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button></div>}
      {current?.data?.items?.length === 0 && <div className="cc-empty"><h2>No projects available yet</h2><Link to="/learning?browse=1" className="cc-btn secondary">Browse learning</Link></div>}
      {current?.data?.items?.length > 0 && <>
        <div className="learning-result-grid" aria-label="Practical projects">
          {current.data.items.map((item) => <LearningCard key={item.id} item={item} />)}
        </div>
        {current.data.total > pageSize && <nav className="learning-pagination" aria-label="Project pages">
          <button className="cc-btn secondary" type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - pageSize))}>Previous page</button>
          <span role="status">{offset + 1}–{offset + current.data.items.length} of {current.data.total}</span>
          <button className="cc-btn secondary" type="button" disabled={offset + pageSize >= current.data.total} onClick={() => setOffset(offset + pageSize)}>Next page</button>
        </nav>}
      </>}
      </>}
    </StudentLayout>
  );
}
