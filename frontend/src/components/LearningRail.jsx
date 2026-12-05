import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  FaBookOpen, FaBookmark, FaChevronLeft, FaChevronRight, FaCode, FaGraduationCap,
  FaLayerGroup, FaPlay, FaRegBookmark, FaRoute,
} from "react-icons/fa";
import { learningItemPath } from "../services/learningService";
import { bundledLearningArtwork } from "../data/learningArtwork";
import { webResourceUrl } from "../services/learningLinks";
import "../styles/learning-hub.css";

const details = {
  course: ["Course", FaGraduationCap],
  playlist: ["Playlist", FaLayerGroup],
  video: ["Video", FaPlay],
  path: ["Learning path", FaRoute],
  learning_path: ["Learning path", FaRoute],
  project: ["Practical project", FaCode],
  collection: ["Collection", FaLayerGroup],
  article: ["Article", FaBookOpen],
};

export function learningFormatLabel(format) {
  return details[format]?.[0] || "Learning resource";
}

export function learningDuration(minutes) {
  if (!Number.isFinite(minutes) || minutes <= 0) return "";
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  return [hours && `${hours} hr`, remaining && `${remaining} min`].filter(Boolean).join(" ");
}

export function LearningArtwork({ item, priority = false, hideLabel = false, decorative = false, sizes }) {
  const Icon = details[item.format]?.[1] || FaBookOpen;
  const thumbnail = webResourceUrl(item.thumbnail_url);
  const fallback = bundledLearningArtwork(item);
  const [failed, setFailed] = useState(() => new Set());
  const external = thumbnail && !failed.has(thumbnail);
  const src = external ? thumbnail : fallback.src;
  return (
    <div className="learning-artwork" data-format={item.format}>
      <Icon className="learning-artwork-icon" aria-hidden="true" />
      {!failed.has(src) && (
        <img key={src} src={src} srcSet={external ? undefined : fallback.srcSet}
          sizes={sizes || (priority ? "(max-width: 700px) 95vw, 600px" : "(max-width: 480px) 72vw, 340px")}
          alt={decorative ? "" : external ? item.image_alt || "" : fallback.alt}
          width="896" height="504" loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : undefined}
          decoding="async" onError={() => setFailed((previous) => new Set([...previous, src]))} />
      )}
      {!hideLabel && <span className="learning-format">{learningFormatLabel(item.format)}</span>}
    </div>
  );
}

function RecommendationEvidence({ evidence }) {
  if (!evidence) return null;
  const rows = [
    ["Skills developed", evidence.skills_developed || evidence.matched_skills],
    ["Skill gaps", evidence.missing_skills],
    ["Career fields", evidence.career_fields],
    ["Roadmap skills", evidence.roadmap_skills],
    ["Prerequisites", evidence.prerequisites],
    ["Prerequisites to build", evidence.missing_prerequisites],
  ].filter(([, values]) => values?.length);
  if (!rows.length && !evidence.suitability) return null;
  return (
    <details className="learning-recommendation-evidence">
      <summary>Why this fits</summary>
      {evidence.suitability && <p>{evidence.suitability}</p>}
      {rows.length > 0 && <dl>{rows.map(([label, values]) => (
        <div key={label}><dt>{label}</dt><dd>{values.join(", ")}</dd></div>
      ))}</dl>}
    </details>
  );
}

export function LearningCard({ item, onSave, onDismiss, compact = false, showAdded = false, showOutcome = false, busy = "" }) {
  const progress = item.progress;
  const hasProgress = Boolean(progress?.last_accessed_at || progress?.completed_at || progress?.lessons_completed);
  const percentage = Number.isFinite(progress?.percentage) ? progress.percentage : 0;
  const times = [learningDuration(item.duration_minutes), item.difficulty, item.lesson_count > 0 && `${item.lesson_count} ${item.lesson_count === 1 ? "lesson" : "lessons"}`].filter(Boolean);
  const link = learningItemPath(item.id);
  const publicationDate = item.provider_published_at && Date.parse(item.provider_published_at);
  const addedDate = item.catalog_added_at && Date.parse(item.catalog_added_at);

  return (
    <article className={`learning-card${compact ? " compact" : ""}`} data-format={item.format}>
      <Link className="learning-artwork-link" to={link} aria-label={`View ${item.title}`}><LearningArtwork item={item} decorative /></Link>
      <div className="learning-card-body">
        <p className="learning-card-provider">{[item.channel_title || item.provider, item.category].filter(Boolean).join(" · ")}</p>
        <h3><Link to={link}>{item.title}</Link></h3>
        {times.length > 0 && <p className="learning-card-meta">{times.join(" · ")}</p>}
        {showAdded && Number.isFinite(addedDate) && <p className="learning-card-meta"><strong>New</strong> · Added <time dateTime={item.catalog_added_at}>{new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(addedDate)}</time></p>}
        {item.format === "article" && item.description && <p className="learning-card-description">{item.description}</p>}
        {item.format === "article" && Number.isFinite(publicationDate) && <p className="learning-card-meta"><time dateTime={item.provider_published_at}>{new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(publicationDate)}</time></p>}
        {!compact && item.skills?.length > 0 && (
          <ul className="learning-card-skills" aria-label="Skills covered">
            {item.skills.slice(0, 3).map((skill) => <li key={skill}>{skill}</li>)}
          </ul>
        )}
        {!compact && item.career_fields?.length > 0 && <p className="learning-card-meta">For {item.career_fields.slice(0, 2).join(", ")}</p>}
        {item.reason && <p className="learning-card-reason">{item.reason}</p>}
        {showOutcome && item.outcomes?.[0] && <p className="learning-card-description"><strong>Portfolio idea</strong> · {item.outcomes[0]}</p>}
        <RecommendationEvidence evidence={item.recommendation_evidence} />
        {hasProgress && (
          <div className="learning-card-progress">
            <span>{progress.completed_at ? "Completed" : `${percentage}% complete`}</span>
            {!progress.completed_at && progress.last_lesson_title && <span>Last opened: {progress.last_lesson_title}</span>}
            <progress aria-label={`Progress for ${item.title}`} value={percentage} max={100} />
          </div>
        )}
        <div className="learning-card-actions">
          <Link className="learning-text-link" to={link}>{progress?.completed_at ? "Review" : hasProgress ? "Resume" : item.format === "article" ? "Read overview" : item.format === "playlist" ? "View playlist" : "Start learning"}</Link>
          {onSave && <button type="button" className="learning-icon-button" disabled={Boolean(busy)} aria-label={`${progress?.saved ? "Unsave" : "Save"} ${item.title}`} aria-pressed={Boolean(progress?.saved)} onClick={() => onSave(item)}>{progress?.saved ? <FaBookmark aria-hidden="true" /> : <FaRegBookmark aria-hidden="true" />}</button>}
          {onDismiss && <button type="button" className="learning-subtle-button" disabled={Boolean(busy)} onClick={() => onDismiss(item)}>Dismiss<span className="sr-only"> {item.title}</span></button>}
        </div>
      </div>
    </article>
  );
}

export default function LearningRail({ title, description, items = [], action, empty, compact = false, showAdded = false, showOutcome = false, onSave, onDismiss, busy = "", className = "" }) {
  const labelId = useId();
  const railId = useId();
  const scrolling = useRef(null);
  const [bounds, setBounds] = useState({ before: false, after: false });

  useEffect(() => {
    const rail = scrolling.current;
    if (!rail) return;
    function update() {
      const before = rail.scrollLeft > 2;
      const after = rail.scrollWidth - rail.clientWidth - rail.scrollLeft > 2;
      setBounds((current) => current.before === before && current.after === after ? current : { before, after });
    }
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(update) : null;
    observer?.observe(rail);
    rail.addEventListener("scroll", update, { passive: true });
    update();
    return () => {
      observer?.disconnect();
      rail.removeEventListener("scroll", update);
    };
  }, [items.length]);

  function move(direction) {
    const rail = scrolling.current;
    rail?.scrollBy({ left: direction * rail.clientWidth * .85 });
  }

  if (!items.length && !empty) return null;
  return (
    <section className={`learning-rail${compact ? " compact" : ""} ${className}`.trim()} aria-labelledby={labelId}>
      <header className="learning-section-heading">
        <div><h2 id={labelId}>{title}</h2>{description && <p className="learning-section-description">{description}</p>}</div>
        <div className="learning-section-actions">
          {action}
          {(bounds.before || bounds.after) && (
            <div className="learning-rail-controls">
              <button type="button" aria-label={`Previous in ${title}`} aria-controls={railId} disabled={!bounds.before} onClick={() => move(-1)}><FaChevronLeft aria-hidden="true" /></button>
              <button type="button" aria-label={`Next in ${title}`} aria-controls={railId} disabled={!bounds.after} onClick={() => move(1)}><FaChevronRight aria-hidden="true" /></button>
            </div>
          )}
        </div>
      </header>
      {items.length ? (
        <ul ref={scrolling} id={railId} className="learning-rail-track" tabIndex={0} aria-labelledby={labelId}>
          {items.map((item) => <li key={item.id}><LearningCard item={item} compact={compact} showAdded={showAdded} showOutcome={showOutcome} onSave={onSave} onDismiss={onDismiss} busy={busy} /></li>)}
        </ul>
      ) : <div className="cc-status">{empty}</div>}
    </section>
  );
}
