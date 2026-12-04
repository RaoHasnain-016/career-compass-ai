import { useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { FaExternalLinkAlt } from "react-icons/fa";
import StudentLayout from "../layouts/StudentLayout";
import { getRoadmap } from "../services/roadmapService";
import { resourcesPath, webResourceUrl } from "../services/learningLinks.js";
import "../styles/roadmap-page.css";

export default function RoadmapStageDetail() {
  const [params] = useSearchParams();
  const { state } = useLocation();
  const cachedStage = state?.stage;
  const careerId = params.get("careerId") || cachedStage?.career_id || "";
  const stageId = params.get("stageId") || cachedStage?.stage_id || "";
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({ status: "loading" });

  useEffect(() => {
    let active = true;
    if (cachedStage && cachedStage.stage_id === stageId && (!careerId || cachedStage.career_id === careerId)) {
      setResult({ status: "ready", stage: cachedStage });
    } else if (!careerId || !stageId) {
      setResult({ status: "missing" });
    } else {
      setResult({ status: "loading" });
      getRoadmap(careerId).then(({ roadmap }) => {
        if (!active) return;
        const stage = roadmap.find((item) => item.stage_id === stageId);
        setResult(stage ? { status: "ready", stage } : { status: "missing" });
      }).catch((error) => {
        if (active) setResult({ status: error.status === 404 ? "missing" : "error" });
      });
    }
    return () => { active = false; };
  }, [careerId, stageId, cachedStage, attempt]);

  const { stage, status } = result;
  const skills = stage?.required_skills || [];
  const resources = stage?.suggested_resources || [];
  const roadmapPath = careerId ? `/roadmap?careerId=${encodeURIComponent(careerId)}` : "/roadmap";

  return (
    <StudentLayout className="roadmap-page">
      <header className="cc-page-header">
        <div>
          <h1>{stage?.title || "Roadmap milestone"}</h1>
          {stage?.description && <p>{stage.description}</p>}
        </div>
        <Link className="cc-btn secondary" to={roadmapPath}>Back to roadmap</Link>
      </header>
      {status === "loading" && <p className="cc-card" role="status">Loading milestone…</p>}
      {status === "missing" && <div className="cc-empty"><h2>Milestone unavailable</h2><p>Open your career roadmap to choose a listed milestone.</p></div>}
      {status === "error" && (
        <div className="cc-error" role="alert">
          <h2>Milestone could not be loaded</h2>
          <button className="cc-btn secondary" type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button>
        </div>
      )}
      {stage && (
        <div className="cc-grid two">
          <section className="cc-card">
            <h2>Skills to practise</h2>
            {skills.length > 0 ? (
              <ul className="roadmap-skills">
                {skills.map((skill) => <li key={skill}><Link to={resourcesPath({ careerId, skill })}>{skill}</Link></li>)}
              </ul>
            ) : <p>No skills are listed for this milestone.</p>}
          </section>
          <section className="cc-card">
            <h2>Suggested resources</h2>
            {resources.length > 0 ? (
              <ul className="roadmap-resource-list">
                {resources.map((resource) => {
                  const url = webResourceUrl(resource);
                  return (
                    <li key={resource}>
                      {url ? <a href={url} target="_blank" rel="noreferrer">{resource} <FaExternalLinkAlt aria-hidden="true" /></a> : resource}
                    </li>
                  );
                })}
              </ul>
            ) : <p>No specific resources are listed for this milestone.</p>}
            <Link className="cc-btn secondary" to={resourcesPath({ careerId })}>Browse career resources</Link>
          </section>
        </div>
      )}
    </StudentLayout>
  );
}
