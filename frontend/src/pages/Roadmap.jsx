import { useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { FaCheck, FaRoute } from "react-icons/fa";
import StudentLayout from "../layouts/StudentLayout";
import CareerPathways from "../components/CareerPathways";
import { auth } from "../firebase/firebase";
import { getRoadmap, getTopRecommendedCareerId } from "../services/roadmapService";
import { readRoadmapCompletion, roadmapCompletionCount, writeRoadmapCompletion } from "../services/roadmapProgress.js";
import { resourcesPath, roadmapStagePath } from "../services/learningLinks.js";
import { notifyStudentNotificationsChanged, recordRoadmapCheck } from "../services/studentUpdatesService";
import "../styles/roadmap-page.css";

export default function Roadmap() {
  const [params] = useSearchParams();
  if (params.get("pathwayId")) {
    return <StudentLayout className="roadmap-page">
      <header className="cc-page-header">
        <div><h1>Study roadmap</h1><p>Review the stages and branches of your selected study route.</p></div>
        <Link className="cc-btn secondary" to={`/recommendations?${params}#pathway-explorer`}>Back to recommendations</Link>
      </header>
      <CareerPathways roadmapView />
    </StudentLayout>;
  }
  return <CareerRoadmap />;
}

function CareerRoadmap() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const requestedCareerId = searchParams.get("careerId") || location.state?.careerId || "";
  const uid = auth.currentUser?.uid;
  const [result, setResult] = useState({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [completedStages, setCompletedStages] = useState([]);
  const [storageError, setStorageError] = useState(false);
  const [noticeFailed, setNoticeFailed] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      setResult({ status: "loading" });
      setStorageError(false);
      try {
        const careerId = requestedCareerId || await getTopRecommendedCareerId();
        if (!active) return;
        if (!careerId) {
          setResult({ status: "needsPath" });
          return;
        }
        const { career, roadmap } = await getRoadmap(careerId);
        if (active) {
          setCompletedStages(readRoadmapCompletion(uid, careerId));
          setResult({ status: "ready", careerId, career, stages: roadmap });
        }
      } catch {
        if (active) setResult({ status: "error" });
      }
    }
    void load();
    return () => { active = false; };
  }, [requestedCareerId, uid, attempt]);

  const { status, careerId, career, stages = [] } = result;
  const checked = new Set(completedStages);
  const completedCount = roadmapCompletionCount(stages, completedStages);
  const progress = stages.length ? Math.round(completedCount / stages.length * 100) : 0;
  const nextStage = stages.find((stage) => !checked.has(stage.stage_id));

  async function sendMilestoneNotice(stageId) {
    setNoticeFailed((failed) => failed === stageId ? "" : failed);
    try {
      await recordRoadmapCheck(stageId);
      notifyStudentNotificationsChanged();
    } catch {
      setNoticeFailed(stageId);
    }
  }

  function toggleStage(stageId) {
    const checking = !checked.has(stageId);
    const updated = !checking
      ? completedStages.filter((id) => id !== stageId)
      : [...completedStages, stageId];
    setCompletedStages(updated);
    setStorageError(!writeRoadmapCompletion(uid, careerId, updated));
    if (checking) void sendMilestoneNotice(stageId);
  }

  return (
    <StudentLayout className="roadmap-page">
      <header className="cc-page-header">
        <div>
          <h1>Career roadmap</h1>
          <p>{career?.title ? `Milestones for ${career.title}` : "Review the milestones for a career you are considering."}</p>
        </div>
        <Link className="cc-btn secondary" to="/recommendations">Choose another path</Link>
      </header>

      {status === "loading" && <p className="cc-card" role="status">Loading roadmap…</p>}
      {status === "error" && (
        <div className="cc-error" role="alert">
          <h2>Roadmap unavailable</h2>
          <p>This roadmap could not be loaded.</p>
          <button type="button" className="cc-btn secondary" onClick={() => setAttempt((value) => value + 1)}>Try again</button>
        </div>
      )}
      {status === "needsPath" && (
        <div className="cc-empty">
          <FaRoute aria-hidden="true" />
          <h2>Find a path for your education stage</h2>
          <p>Open your recommendations to see study branches, learning priorities, or career roadmaps available for your profile.</p>
          <Link className="cc-btn" to="/recommendations">View my pathways</Link>
        </div>
      )}
      {status === "ready" && !stages.length && (
        <div className="cc-empty">
          <h2>No milestones listed</h2>
          <p>{career?.title || "This career"} does not have an authored roadmap yet. Explore its learning resources while you plan a next step.</p>
          <Link className="cc-btn" to={resourcesPath({ careerId })}>Find learning resources</Link>
        </div>
      )}
      {status === "ready" && stages.length > 0 && (
        <>
          <section className="cc-card roadmap-progress-card" aria-labelledby="roadmap-progress-title">
            <div>
              <h2 id="roadmap-progress-title">Milestone progress</h2>
              <strong>{completedCount} of {stages.length} checked</strong>
            </div>
            <progress value={progress} max="100" aria-label="Checked milestones" />
            <p>Checkmarks are saved on this device. They do not sync to your account.</p>
            {storageError && <p role="status">This browser could not save your checkmarks. They are available until you leave this page.</p>}
            {noticeFailed && checked.has(noticeFailed) && <p role="status">
              The milestone notice could not be saved to your inbox.{" "}
              <button type="button" className="cc-btn secondary" onClick={() => { void sendMilestoneNotice(noticeFailed); }}>Retry notice</button>
            </p>}
          </section>

          {nextStage && (
            <section className="cc-card roadmap-next">
              <div><h2>Your next milestone</h2><p>{nextStage.title}</p></div>
              <a className="cc-btn secondary" href={`#stage-${nextStage.stage_id}`}>Go to milestone</a>
            </section>
          )}
          <ol className="roadmap-stage-list" aria-label="Career milestones">
            {stages.map((stage, index) => {
              const completed = checked.has(stage.stage_id);
              const skills = stage.required_skills || [];
              return (
                <li key={stage.stage_id} className="roadmap-stage-item" id={`stage-${stage.stage_id}`}>
                  <span className={completed ? "roadmap-stage-marker checked" : "roadmap-stage-marker"} aria-hidden="true">
                    {completed ? <FaCheck /> : index + 1}
                  </span>
                  <article className="cc-card roadmap-stage-card">
                    <header>
                      <div>
                        <p className="roadmap-stage-status">{completed ? "Checked" : stage.stage_id === nextStage?.stage_id ? "Next milestone" : "Upcoming"}</p>
                        <h2>{stage.title}</h2>
                      </div>
                      <button type="button" className="cc-btn secondary" aria-pressed={completed} onClick={() => toggleStage(stage.stage_id)}>
                        {completed ? "Uncheck milestone" : "Check milestone"}
                      </button>
                    </header>
                    {stage.description && <p>{stage.description}</p>}
                    {skills.length > 0 && (
                      <ul className="roadmap-skills" aria-label="Skills for this milestone">
                        {skills.map((skill) => <li key={skill}><Link to={resourcesPath({ careerId, skill })}>{skill}</Link></li>)}
                      </ul>
                    )}
                    <Link className="roadmap-detail-link" to={roadmapStagePath(careerId, stage.stage_id)} state={{ stage }}>View milestone details</Link>
                  </article>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </StudentLayout>
  );
}
