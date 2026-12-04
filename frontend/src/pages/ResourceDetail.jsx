import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { FaExternalLinkAlt } from "react-icons/fa";
import { LearningArtwork, learningDuration } from "../components/LearningRail";
import { ShareLearning } from "../components/LearningStudioTools";
import StudentLayout from "../layouts/StudentLayout";
import { getAllResources } from "../services/resourceService";
import { webResourceUrl } from "../services/learningLinks.js";
import "../styles/learning-studio.css";

function resourceFormat(value) {
  const type = String(value || "").toLowerCase();
  if (type.includes("video")) return "video";
  if (type.includes("course")) return "course";
  if (type.includes("project")) return "project";
  if (/article|reading|blog|guide/.test(type)) return "article";
  return "collection";
}

export default function ResourceDetail() {
  const { id } = useParams();
  const { state } = useLocation();
  const cachedResource = state?.resource;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({ status: "loading" });

  useEffect(() => {
    let active = true;
    const cachedId = cachedResource?.resource_id || cachedResource?.video_resource_id || cachedResource?.youtube_video_id;
    if (cachedId === id) {
      setResult({ status: "ready", resource: cachedResource });
    } else {
      setResult({ status: "loading" });
      getAllResources().then((resources) => {
        if (!active) return;
        const resource = resources.find((item) => item.resource_id === id);
        const related = resource?.skill ? resources.filter((item) => item.resource_id !== id && item.skill?.toLowerCase() === resource.skill.toLowerCase()).slice(0, 4) : [];
        setResult(resource ? { status: "ready", resource, related } : { status: "missing" });
      }).catch(() => {
        if (active) setResult({ status: "error" });
      });
    }
    return () => { active = false; };
  }, [attempt, id, cachedResource]);

  const { status, resource, related = [] } = result;
  const url = webResourceUrl(resource?.url || resource?.video_url);
  const type = resourceFormat(resource?.resource_type);
  const duration = learningDuration(resource?.reading_minutes || resource?.duration_minutes);
  const tags = resource ? [resource.resource_type, resource.skill, resource.career_field, resource.difficulty, duration, resource.is_free === true ? "Free" : null].filter(Boolean) : [];

  return (
    <StudentLayout className="learning-course studio-resource">
      <div><Link className="learning-text-link" to="/resources">Back to learning resources</Link></div>
      {status === "loading" && <p className="cc-card" role="status">Loading resource details…</p>}
      {status === "error" && (
        <div className="cc-error" role="alert">
          <h2>Resource could not be loaded</h2>
          <button className="cc-btn secondary" type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button>
        </div>
      )}
      {status === "missing" && <div className="cc-empty"><h2>Resource details unavailable</h2><p>This resource is not in the current catalog.</p></div>}
      {resource && (
        <>
          <article className="cc-card learning-course-hero studio-hero" data-format={type}>
            <LearningArtwork item={{ ...resource, id, format: type, category: resource.skill || resource.career_field }} priority />
            <div>
              {(resource.platform || resource.source) && <div className="studio-byline"><span>{resource.platform || resource.source}</span></div>}
              <h1>{resource.title}</h1>
              {resource.description && <p>{resource.description}</p>}
              {tags.length > 0 && <ul className="studio-meta" aria-label="Resource details">{[...new Set(tags)].map((item) => <li key={item}>{item}</li>)}</ul>}
              <div className="cc-actions">
                {url && <a href={url} className="cc-btn" target="_blank" rel="noopener noreferrer">{type === "article" ? "Read at the source" : "Open resource"} <FaExternalLinkAlt aria-hidden="true" /></a>}
                <ShareLearning title={resource.title} path={`/resource/${encodeURIComponent(id)}`} />
              </div>
              {!url && <p className="studio-hint">The publisher link is unavailable.</p>}
            </div>
          </article>
          {related.length > 0 && <section className="cc-card studio-panel"><h2>Related resources</h2>
            <ul>{related.map((item) => <li key={item.resource_id}><Link className="studio-task-link" to={`/resource/${encodeURIComponent(item.resource_id)}`}>{item.title}</Link></li>)}</ul>
          </section>}
        </>
      )}
    </StudentLayout>
  );
}
