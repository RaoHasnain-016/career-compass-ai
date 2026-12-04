import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { LearningCard } from "../components/LearningRail";
import StudentLayout from "../layouts/StudentLayout";
import { getLearningCatalog } from "../services/learningService";
import "../styles/learning-studio.css";

const pageSize = 12;

export default function ProjectLab() {
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const current = result?.offset === offset && result?.attempt === attempt ? result : null;

  useEffect(() => {
    const controller = new AbortController();
    getLearningCatalog({ format: "project", limit: pageSize, offset }, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setResult({ offset, attempt, data });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ offset, attempt, error: true });
    });
    return () => controller.abort();
  }, [offset, attempt]);

  return (
    <StudentLayout className="learning-course studio-lab">
      <header className="cc-page-header">
        <div><h1>Project Lab</h1><p>Practise a skill, work through project instructions, and record evidence of what you built.</p></div>
        <Link className="cc-btn secondary" to="/learning">Learning Hub</Link>
      </header>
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
    </StudentLayout>
  );
}
