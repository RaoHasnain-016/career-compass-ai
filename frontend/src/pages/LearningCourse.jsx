import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { FaBookmark, FaCheck, FaChevronLeft, FaChevronRight, FaExternalLinkAlt, FaPlay, FaRegBookmark, FaRobot } from "react-icons/fa";
import LearningRail, { LearningArtwork, learningDuration, learningFormatLabel } from "../components/LearningRail";
import { KnowledgeCheck, LessonNotes, ProjectEvidence, ShareLearning } from "../components/LearningStudioTools";
import LearningVideoPlayer from "../components/LearningVideoPlayer";
import StudentLayout from "../layouts/StudentLayout";
import { webResourceUrl } from "../services/learningLinks";
import { formatPlaybackTime, learningPlayback, resumePlaybackPosition } from "../services/learningPlayback.mjs";
import { getLearningCourse, learningItemPath, updateLearningState } from "../services/learningService";
import { getLearningStudio } from "../services/learningStudioService";
import "../styles/learning-studio.css";

function formatVerifiedDate(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) ? new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(date) : "";
}

function CourseFact({ title, values }) {
  return values?.length > 0 ? <div><h3>{title}</h3><ul>{values.map((value) => <li key={value}>{value}</li>)}</ul></div> : null;
}

function Curriculum({ lessons, selected, completed, onSelect, busy, title }) {
  return (
    <details open className="cc-card studio-outline" id="studio-curriculum">
      <summary><span>{title}</span><span className="studio-hint">{completed.size} / {lessons.length}</span></summary>
      <ol className="learning-lesson-list">
        {lessons.map((lesson, index) => (
          <li key={lesson.id}>
            <button type="button" aria-current={selected.id === lesson.id ? "step" : undefined} onClick={() => onSelect(lesson)} disabled={Boolean(busy)}>
              <span className={"learning-lesson-index" + (completed.has(lesson.id) ? " completed" : "")}>
                {completed.has(lesson.id) ? <FaCheck aria-hidden="true" /> : index + 1}
              </span>
              <span><strong>{lesson.title}</strong>
                {(completed.has(lesson.id) || lesson.duration_minutes) && <small>{[completed.has(lesson.id) && "Completed", learningDuration(lesson.duration_minutes)].filter(Boolean).join(" · ")}</small>}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </details>
  );
}

function CourseReader({ item, onUpdate }) {
  const [params, setParams] = useSearchParams();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [embedLessonId, setEmbedLessonId] = useState("");
  const [studio, setStudio] = useState(null);
  const [studioAttempt, setStudioAttempt] = useState(0);
  const viewerHeading = useRef(null);
  const isArticle = item.format === "article";
  const isProject = item.format === "project";
  const progress = item.progress || {};
  const lessons = item.lessons || [];
  const selected = lessons.find((lesson) => lesson.id === params.get("lesson"))
    || lessons.find((lesson) => lesson.id === progress.last_lesson_id)
    || lessons[0];
  const selectedIndex = selected ? lessons.indexOf(selected) : -1;
  const completed = new Set(progress.completed_lesson_ids || []);
  const percentage = Number.isFinite(progress.percentage) ? progress.percentage : 0;
  const started = Boolean(progress.last_accessed_at || completed.size);
  const providerLink = webResourceUrl(item.source_url);
  const lessonLink = webResourceUrl(selected?.source_url);
  const media = learningPlayback(selected);
  const videoLesson = Boolean(media || selected?.video_id || ["playlist", "video"].includes(item.format));
  const verified = formatVerifiedDate(item.last_verified_at);
  const activeLesson = selected && progress.last_lesson_id === selected.id;
  const unit = isArticle ? "reading section" : isProject ? "step" : "lesson";
  const startAction = `${started ? "Resume" : "Start"} ${isArticle ? "reading" : isProject ? "project" : "learning"}`;
  const sourceAction = isArticle ? "Open reading" : isProject ? "Open project instructions" : "Open provider lesson";
  const completeAction = isArticle ? "Mark as read" : `Mark ${unit} complete`;
  const duration = learningDuration(isArticle ? item.reading_minutes || item.duration_minutes : item.duration_minutes);
  const metadata = [item.category, item.difficulty, item.language, duration && (isArticle ? `${duration} read` : duration),
    !isArticle && lessons.length > 0 && `${lessons.length} ${unit}${lessons.length === 1 ? "" : "s"}`,
    item.is_free === true ? "Free" : item.is_free === false ? "Paid" : ""].filter(Boolean);
  const hasFacts = [item.outcomes, item.skills, item.prerequisites, item.career_fields, item.deliverables].some((items) => items?.length);
  const publication = formatVerifiedDate(item.provider_published_at);
  const outlineTitle = isArticle ? "Reading guide" : isProject ? "Project instructions" : "Curriculum";
  const currentStudio = studio?.attempt === studioAttempt ? studio : null;
  const studyTools = currentStudio?.data;
  const playback = studyTools?.playback?.[selected?.id];
  const resumeAt = resumePlaybackPosition(playback);
  const curriculum = selected && <Curriculum title={outlineTitle} lessons={lessons} selected={selected} completed={completed} onSelect={openLesson} busy={busy} />;

  useEffect(() => {
    const controller = new AbortController();
    getLearningStudio(item.id, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setStudio({ attempt: studioAttempt, data });
    }).catch(() => {
      if (!controller.signal.aborted) setStudio({ attempt: studioAttempt, error: true });
    });
    return () => controller.abort();
  }, [item.id, studioAttempt]);

  async function save(action, state) {
    if (busy) return false;
    setBusy(action);
    setError("");
    try {
      const { progress: latest } = await updateLearningState(item.id, state);
      onUpdate(latest);
      return true;
    } catch {
      setError("This learning change could not be saved. Please try again.");
      return false;
    } finally {
      setBusy("");
    }
  }

  async function openLesson(lesson, { focus = false, embed = false } = {}) {
    if (!lesson) return;
    if (await save("open", { action: "open", lesson_id: lesson.id })) {
      const updated = new URLSearchParams(params);
      updated.set("lesson", lesson.id);
      setParams(updated, { replace: true });
      setEmbedLessonId(embed ? lesson.id : "");
      if (focus) requestAnimationFrame(() => viewerHeading.current?.focus());
    }
  }

  function onPlaybackSaved(lessonId, position) {
    setStudio((current) => current?.data ? {
      ...current,
      data: { ...current.data, playback: { ...current.data.playback, [lessonId]: position } },
    } : current);
  }

  return (
    <>
      <section className="cc-card learning-course-hero studio-hero" data-format={item.format}>
        <LearningArtwork item={item} priority />
        <div>
          <div className="studio-byline">
            <span>{item.channel_title || item.provider}</span>
            {publication && <time dateTime={item.provider_published_at}>{publication}</time>}
          </div>
          <h1>{item.title}</h1>
          <p>{item.description}</p>
          {metadata.length > 0 && <ul aria-label="Learning details" className="studio-meta">{metadata.map((value) => <li key={value}>{value}</li>)}</ul>}
          {verified && <p className="learning-verified-date">{item.verification_status === "reviewed" ? "Source reviewed" : "Last verified"} <time dateTime={item.last_verified_at}>{verified}</time></p>}
          <div className="cc-actions">
            {selected && <button
              type="button"
              className="cc-btn"
              disabled={Boolean(busy)}
              onClick={() => openLesson(selected, { focus: true })}
            >
              <FaPlay aria-hidden="true" />{startAction}
            </button>}
            <button type="button" className="cc-btn secondary" aria-pressed={Boolean(progress.saved)} disabled={Boolean(busy)} onClick={() => save("save", { saved: !progress.saved })}>
              {progress.saved ? <FaBookmark aria-hidden="true" /> : <FaRegBookmark aria-hidden="true" />} {progress.saved ? "Saved" : "Save"}
            </button>
            <Link className="cc-btn secondary" to="/chatbot" state={{ learningCourseId: item.id, prompt: "Why should I start this course?" }}><FaRobot aria-hidden="true" /> Ask AI</Link>
            <ShareLearning title={item.title} path={learningItemPath(item.id)} />
            {providerLink && <a className="cc-btn secondary" href={providerLink} target="_blank" rel="noopener noreferrer">{isArticle ? "Read at the source" : "Provider page"} <FaExternalLinkAlt aria-hidden="true" /></a>}
            {progress.dismissed && <button type="button" className="cc-btn secondary" disabled={Boolean(busy)} onClick={() => save("dismiss", { dismissed: false })}>Restore suggestions</button>}
          </div>
        </div>
      </section>
      {error && <p className="cc-status" role="alert">{error}</p>}
      <section className="cc-card">
        <label htmlFor="course-recommendation-feedback"><strong>How does this fit your learning plan?</strong></label>
        <div className="cc-actions">
          <select id="course-recommendation-feedback" value={progress.recommendation_feedback || "clear"}
            disabled={Boolean(busy)} onChange={(event) => save("feedback", { recommendation_feedback: event.target.value })}>
            <option value="clear">No feedback</option>
            <option value="relevant">Relevant to my plan</option>
            <option value="explore">I want to explore this</option>
            <option value="not_interested">Not interested</option>
            <option value="already_know">I already know this</option>
            <option value="too_easy">Too easy</option>
            <option value="too_advanced">Too advanced</option>
            <option value="wrong_stage">Wrong education stage</option>
          </select>
        </div>
      </section>

      {isArticle && (selected || hasFacts) && (
        <nav className="studio-contents" aria-label="On this page">
          {selected && <a href="#studio-reader">Reading guide</a>}
          {selected && studyTools && <a href="#studio-notes">Notes</a>}
          {hasFacts && <a href="#studio-facts">What you’ll learn</a>}
        </nav>
      )}

      {started && (
        <section className="cc-card learning-course-progress" aria-labelledby="learning-progress-title">
          <header className="studio-progress-heading"><h2 id="learning-progress-title">{isArticle ? "Reading progress" : "Your progress"}</h2><strong>{percentage}%</strong></header>
          <p>{completed.size} of {progress.total_lessons || lessons.length} {unit}s complete{progress.completed_at ? ` · ${learningFormatLabel(item.format)} completed` : ""}</p>
          <progress aria-labelledby="learning-progress-title" max={100} value={percentage} />
        </section>
      )}

      {selected && (
        <div className={"learning-curriculum studio-workspace" + (videoLesson ? " with-video" : "")}>
          {!videoLesson && curriculum}
          <div className="studio-study-column">
          <section className="cc-card learning-viewer studio-panel" id="studio-reader" aria-labelledby="learning-current-lesson">
            <p className="studio-reader-eyebrow">{unit[0].toUpperCase() + unit.slice(1)} {selectedIndex + 1} of {lessons.length} · {learningFormatLabel(item.format)}</p>
            <h2 id="learning-current-lesson" ref={viewerHeading} tabIndex={-1}>{selected.title}</h2>
            {selected.description && <p>{selected.description}</p>}
            {selected.duration_minutes > 0 && <p>{learningDuration(selected.duration_minutes)}</p>}
            {isArticle && <p className="studio-provider-note">Read this material on {item.provider || "the publisher’s site"} and check it off when you finish.</p>}
            {media && embedLessonId === selected.id && (
              <LearningVideoPlayer key={selected.id} courseId={item.id} lessonId={selected.id}
                media={media} title={selected.title} record={playback} onSaved={onPlaybackSaved} />
            )}
            {videoLesson && !media && <p className="studio-provider-note">This lesson is available on the provider’s website.</p>}
            <div className="cc-actions">
              {media && embedLessonId !== selected.id && <button type="button" className="cc-btn" disabled={Boolean(busy) || !currentStudio} onClick={() => openLesson(selected, { embed: true })}><FaPlay aria-hidden="true" /> {resumeAt >= 1 ? `Resume video at ${formatPlaybackTime(resumeAt)}` : "Play video"}</button>}
              {(lessonLink || (videoLesson && providerLink)) && <a className="cc-btn secondary" href={lessonLink || providerLink} target="_blank" rel="noopener noreferrer" onClick={() => { if (!activeLesson) void openLesson(selected); }}>{sourceAction} <FaExternalLinkAlt aria-hidden="true" /></a>}
              <Link className="cc-btn secondary" to="/chatbot" state={{ learningCourseId: item.id, learningLessonId: selected.id, prompt: "Help me understand this lesson." }}><FaRobot aria-hidden="true" /> Ask AI about lesson</Link>
              {(activeLesson || completed.has(selected.id)) && (
                <button type="button" className="cc-btn secondary" disabled={Boolean(busy)} onClick={() => save("progress", {
                  action: completed.has(selected.id) ? "reopen" : "complete", lesson_id: selected.id,
                })}>{completed.has(selected.id) ? "Mark incomplete" : completeAction}</button>
              )}
            </div>
            {lessons.length > 1 && <div className="cc-actions learning-lesson-navigation">
              <button type="button" className="cc-btn secondary" disabled={selectedIndex <= 0 || Boolean(busy)} onClick={() => openLesson(lessons[selectedIndex - 1], { focus: true })}><FaChevronLeft aria-hidden="true" /> Previous {unit}</button>
              <button type="button" className="cc-btn secondary" disabled={selectedIndex >= lessons.length - 1 || Boolean(busy)} onClick={() => openLesson(lessons[selectedIndex + 1], { focus: true })}>Next {unit} <FaChevronRight aria-hidden="true" /></button>
            </div>}
          </section>
          {studyTools && <LessonNotes courseId={item.id} lesson={selected} notes={studyTools.notes || {}}
            onSaved={(notes) => setStudio((current) => ({ ...current, data: { ...current.data, notes } }))} />}
          </div>
          {videoLesson && curriculum}
        </div>
      )}
      {item.learning_path_sequence?.length > 0 && (
        <section className="cc-card studio-panel" aria-labelledby="learning-path-sequence">
          <h2 id="learning-path-sequence">Courses in this path</h2>
          <ol className="studio-path-sequence">
            {item.learning_path_sequence.map((course) => (
              <li key={course.id}>
                <Link className="learning-text-link" to={learningItemPath(course.id)}>{course.title}</Link>
                {course.description && <p>{course.description}</p>}
                <p className="studio-hint">{[
                  learningFormatLabel(course.format), learningDuration(course.duration_minutes),
                  course.progress?.completed_at ? "Completed" : Number.isFinite(course.progress?.percentage)
                    ? `${course.progress.percentage}% complete` : "",
                ].filter(Boolean).join(" · ")}</p>
              </li>
            ))}
          </ol>
        </section>
      )}
      {!currentStudio && <p className="studio-hint" role="status">Loading study tools…</p>}
      {currentStudio?.error && <div className="cc-status" role="alert">
        Study tools could not be loaded. <button className="learning-text-link" type="button" onClick={() => setStudioAttempt((value) => value + 1)}>Retry study tools</button>
      </div>}
      {hasFacts && (
        <section className="cc-card learning-facts" id="studio-facts" aria-label="Learning outcomes and requirements">
          {isProject
            ? <CourseFact title="Deliverables" values={item.deliverables?.length ? item.deliverables : item.outcomes} />
            : <CourseFact title="Learning outcomes" values={item.outcomes} />}
          <CourseFact title="Skills covered" values={item.skills} />
          <CourseFact title="Prerequisites" values={item.prerequisites} />
          <CourseFact title="Related career fields" values={item.career_fields} />
        </section>
      )}
      {isProject && studyTools && <ProjectEvidence courseId={item.id} project={studyTools.project} completed={Boolean(progress.completed_at)} />}
      {studyTools?.knowledge_check?.questions?.length > 0 && <>
        <div className="cc-actions"><Link className="cc-btn secondary" to="/chatbot"
          state={{ learningCourseId: item.id, prompt: "Help me prepare for this knowledge check." }}>
          <FaRobot aria-hidden="true" /> Prepare for this knowledge check
        </Link></div>
        <KnowledgeCheck courseId={item.id} check={studyTools.knowledge_check} />
      </>}
      {isArticle && <LearningRail title="Related reading" compact items={(item.related || []).filter((row) => row.format === "article")} />}
      <LearningRail title={isArticle ? "Related courses and projects" : "Related learning"} compact items={(item.related || []).filter((row) => !isArticle || row.format !== "article")} />
      {item.related_resources?.length > 0 && (
        <section className="cc-card" aria-labelledby="learning-related-links">
          <h2 id="learning-related-links">Related resources</h2>
          <ul>{item.related_resources.map((resource) => {
            const url = webResourceUrl(resource.source_url);
            return url ? <li key={resource.id}><a className="learning-text-link" href={url} target="_blank" rel="noopener noreferrer">{resource.title} <FaExternalLinkAlt aria-hidden="true" /></a></li> : null;
          })}</ul>
        </section>
      )}
    </>
  );
}

export default function LearningCourse() {
  const { id } = useParams();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  useEffect(() => {
    let active = true;
    getLearningCourse(id).then((data) => {
      if (active) setResult({ id, attempt, data });
    }).catch((error) => {
      if (active) setResult({ id, attempt, missing: error?.status === 404 });
    });
    return () => { active = false; };
  }, [id, attempt]);

  const current = result?.id === id && result.attempt === attempt ? result : null;
  return (
    <StudentLayout className="learning-course">
      <div><Link className="learning-text-link" to="/learning"><FaChevronLeft aria-hidden="true" /> Learning Hub</Link></div>
      {!current ? (
        <div role="status"><span className="sr-only">Loading learning details</span><div className="learning-skeleton-grid" aria-hidden="true"><span /></div></div>
      ) : current.data ? (
        <CourseReader key={id} item={current.data} onUpdate={(progress) => setResult((previous) => previous?.id === id ? {
          ...previous, data: { ...previous.data, progress },
        } : previous)} />
      ) : (
        <section className="cc-error" role="alert">
          <h1>{current.missing ? "Learning item unavailable" : "Learning details could not load"}</h1>
          {!current.missing && <button className="cc-btn secondary" type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button>}
        </section>
      )}
    </StudentLayout>
  );
}
