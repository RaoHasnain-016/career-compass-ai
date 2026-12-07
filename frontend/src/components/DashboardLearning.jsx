import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FaArrowRight, FaCalendarAlt, FaPlay } from "react-icons/fa";
import LearningRail, { LearningArtwork, learningFormatLabel } from "./LearningRail";
import { LearningActivity, PracticalLearning } from "./LearningCollections";
import YouTubeLearningLibrary from "./YouTubeLearningLibrary";
import { getLearningHome, learningItemPath, updateLearningState } from "../services/learningService";
import { learningPriorities } from "../services/profileDetails";

const personalCatalog = (filters = {}) => `/learning?${new URLSearchParams({ collection: "profile", ...filters })}`;
const learningShelves = [
  { title: "Courses and learning paths", formats: ["course", "path"] },
  { title: "Video lessons and playlists", formats: ["video", "playlist"] },
  { title: "Articles and guides", formats: ["article"] },
  { title: "Projects to build experience", formats: ["project"] },
];

function LearningSpotlight({ item, resume = false, priority }) {
  const itemPath = learningItemPath(item.id);
  const progress = item.progress;
  return (
    <article className={`cc-card overview-learning-spotlight ${resume ? "overview-resume" : "overview-featured-learning"}`}>
      <LearningArtwork item={item} priority={priority} decorative hideLabel />
      <div className="overview-learning-copy">
        <p className="overview-learning-label">{resume ? "Continue learning" : "Recommended for you"}</p>
        <h3>{item.title}</h3>
        <p className="overview-learning-meta">{[learningFormatLabel(item.format), item.provider].filter(Boolean).join(" · ")}</p>
        <ul className="overview-learning-details" aria-label="Resource details">
          {item.difficulty && <li>{item.difficulty}</li>}
          {item.duration_minutes > 0 && <li>{item.duration_minutes} min</li>}
          {item.lesson_count > 0 && <li>{item.lesson_count} {item.lesson_count === 1 ? "lesson" : "lessons"}</li>}
        </ul>
        {resume && progress ? (
          <div className="overview-learning-progress">
            <span>{progress.percentage}% complete</span>
            <progress aria-label={`Completion of ${item.title}`} value={progress.percentage} max="100" />
            {progress.last_lesson_title && <p>Last opened · {progress.last_lesson_title}</p>}
          </div>
        ) : <p className="overview-learning-description">{item.reason || item.description}</p>}
        {!resume && item.skills?.length > 0 && <ul className="overview-learning-details" aria-label="Skills covered">
          {item.skills.slice(0, 3).map((skill) => <li key={skill}>{skill}</li>)}
        </ul>}
        <div className="cc-actions">
          <Link className="cc-btn" to={itemPath}><FaPlay aria-hidden="true" /> {resume ? "Resume learning" : "Explore item"}</Link>
          {resume && progress?.next_lesson_id && progress.next_lesson_id !== progress.last_lesson_id && (
            <Link className="overview-text-link" to={`${itemPath}?${new URLSearchParams({ lesson: progress.next_lesson_id })}`}>Next lesson <FaArrowRight aria-hidden="true" /></Link>
          )}
        </div>
      </div>
    </article>
  );
}

export default function DashboardLearning() {
  const [home, setHome] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState("");
  const [actionError, setActionError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    getLearningHome({ signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setHome(data);
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [attempt]);

  const resume = home?.continue_learning?.[0];
  const spotlight = resume || home?.recommendations?.[0];
  const context = home?.learner_context;
  const personal = home?.personalized_formats || {};
  const catalogueSize = (home?.categories || []).reduce((total, category) => total + (Number(category.count) || 0), 0);
  const matchedResourceCount = (home?.recommendations || []).length;
  const learningFormatCount = Object.values(personal).filter((items) => items?.length).length;
  const matchedCategories = [...new Set(Object.values(personal).flat().map((item) => item.category).filter(Boolean))];
  const gapSkills = new Set((home?.skill_gap_courses || []).map(({ skill }) => skill));
  const targetSkills = [...new Set([...gapSkills, ...(context?.target_skills || [])])].slice(0, 8);
  const hasMatches = Boolean(home?.recommendations?.length);
  const isLoading = !home && !error;
  const browseLink = <Link className="overview-text-link" to="/learning">Browse learning <FaArrowRight aria-hidden="true" /></Link>;

  async function togglePracticalSave(item) {
    if (busy) return;
    setBusy(item.id);
    setActionError(false);
    try {
      const { progress } = await updateLearningState(item.id, { saved: !item.progress?.saved });
      setHome((current) => current ? {
        ...current,
        practical_courses: current.practical_courses.map((course) => course.id === item.id ? { ...course, progress } : course),
      } : current);
    } catch {
      setActionError(true);
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="overview-learning" aria-labelledby="dashboard-learning" aria-busy={isLoading}>
      <div className="overview-section-title">
        <h2 id="dashboard-learning">Your learning hub</h2>
        <div className="overview-learning-links">
          <Link className="overview-text-link" to="/learning-plan"><FaCalendarAlt aria-hidden="true" /> My learning plan</Link>
          {browseLink}
        </div>
      </div>
      {isLoading && (
        <div className="cc-card overview-learning-skeleton" role="status">
          <div aria-hidden="true" /><div aria-hidden="true" />
          <span className="sr-only">Loading your learning recommendations</span>
        </div>
      )}
      {error && (
        <div className="cc-card overview-learning-status" role="status">
          <p>Your learning recommendations could not be loaded.</p>
          <button className="cc-btn secondary" type="button" onClick={() => { setError(false); setAttempt((previous) => previous + 1); }}>Retry</button>
        </div>
      )}
      {home && (
        <>
          <div className="cc-card overview-learning-context">
            <div>
              <h3>{context?.career_goal ? `Learning for ${context.career_goal}` : "Your learning recommendations"}</h3>
              <p>{[context?.qualification || context?.academic_level, context?.academic_field, learningPriorities[context?.learning_priority]]
                .filter(Boolean).filter((value, index, values) => values.indexOf(value) === index).join(" · ") || "Add your profile to get learning suggestions for your next step."}</p>
            </div>
            <Link className="cc-btn secondary" to="/profile-setup?from=dashboard&step=academic">Edit learning focus</Link>
            {targetSkills.length > 0 && (
              <div className="overview-learning-topics">
                <h4>Skills to build for your next step</h4>
                <ul className="learning-categories">
                  {targetSkills.map((skill) => <li key={skill}>{gapSkills.has(skill) ? <Link to={personalCatalog({ skill })}>{skill}</Link> : <span>{skill}</span>}</li>)}
                </ul>
              </div>
            )}
          </div>
          <dl className="overview-learning-stats" aria-label="Learning library overview">
            <div><dt>Published catalogue</dt><dd>{catalogueSize.toLocaleString()}</dd><small>courses, videos, articles and paths</small></div>
            <div><dt>Profile matches</dt><dd>{matchedResourceCount}</dd><small>personalized resources shown</small></div>
            <div><dt>Learning formats</dt><dd>{learningFormatCount}</dd><small>formats matched to your profile</small></div>
            <div><dt>New this month</dt><dd>{(home.recently_added || []).length}</dd><small>recently published resources</small></div>
          </dl>
          {spotlight && <div className="overview-learning-focus"><LearningSpotlight item={spotlight} resume={Boolean(resume)} priority /></div>}
          {!hasMatches && <p className="overview-learning-note">No catalog items match your profile yet. <Link to="/profile-setup">Review your subjects, interests, and skills</Link> or <Link to="/learning?browse=1">browse the catalog</Link>.</p>}
          {matchedCategories.length > 0 && <p className="overview-learning-catalog-note">Personalized across {matchedCategories.slice(0, 3).join(", ")}{matchedCategories.length > 3 ? ` and ${matchedCategories.length - 3} more topics` : ""}.</p>}
          {(home.skill_gap_courses || []).slice(0, 4).map(({ skill, items }) => {
            const skillItems = (items || []).filter((item) => item.id !== spotlight?.id).slice(0, 8);
            if (!skillItems.length) return null;
            return <LearningRail key={`skill-${skill}`} className="dashboard-learning-grid" compact title={`Build ${skill}`} items={skillItems}
              action={<Link className="learning-text-link" to={personalCatalog({ skill })}>All {skill} resources <FaArrowRight aria-hidden="true" /></Link>} />;
          })}
          {learningShelves.map(({ title, formats, description }) => {
            const items = formats.flatMap((format) => (personal[format] || []).filter((item) => item.id !== spotlight?.id)).slice(0, 8);
            if (!items.length) return null;
            return <LearningRail key={title} className="dashboard-learning-grid" compact title={title} description={description} items={items} action={formats.map((format) => (
              <Link key={format} className="learning-text-link" to={personalCatalog({ format })}>{learningFormatLabel(format)}s <FaArrowRight aria-hidden="true" /></Link>
            ))} />;
          })}
          <YouTubeLearningLibrary />
          {!!home.practical_courses?.length && <>
            {actionError && <p className="cc-status" role="alert">This learning preference could not be saved. Try again.</p>}
            <PracticalLearning items={home.practical_courses} onSave={togglePracticalSave} busy={busy} />
          </>}
          <LearningActivity stats={home.stats} achievements={home.achievements} assessment={home.assessment_summary} />
        </>
      )}
    </section>
  );
}
