import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FaArrowRight, FaCalendarAlt, FaPlay } from "react-icons/fa";
import { LearningArtwork, learningFormatLabel } from "./LearningRail";
import LearningCollections, { LearningActivity } from "./LearningCollections";
import { getLearningHome, learningItemPath } from "../services/learningService";

function LearningSpotlight({ item, resume = false, personalized, priority }) {
  const itemPath = learningItemPath(item.id);
  const progress = item.progress;
  return (
    <article className={`cc-card overview-learning-spotlight ${resume ? "overview-resume" : "overview-featured-learning"}`}>
      <LearningArtwork item={item} priority={priority} decorative hideLabel />
      <div className="overview-learning-copy">
        <p className="overview-learning-label">{resume ? "Continue learning" : personalized ? "Recommended for you" : item.featured ? "Featured learning" : "Start with a foundation"}</p>
        <h3>{item.title}</h3>
        <p className="overview-learning-meta">{[learningFormatLabel(item.format), item.provider].filter(Boolean).join(" · ")}</p>
        {resume && progress ? (
          <div className="overview-learning-progress">
            <span>{progress.percentage}% complete</span>
            <progress aria-label={`Completion of ${item.title}`} value={progress.percentage} max="100" />
            {progress.last_lesson_title && <p>Last opened · {progress.last_lesson_title}</p>}
          </div>
        ) : <p className="overview-learning-description">{item.reason || item.description}</p>}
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
  const spotlight = [...(home?.recommendations || []), ...(home?.featured || []), ...(home?.foundations || [])]
    .find((item) => item.id !== resume?.id);
  const isLoading = !home && !error;
  const browseLink = <Link className="overview-text-link" to="/learning">Browse learning <FaArrowRight aria-hidden="true" /></Link>;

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
          {resume || spotlight ? (
            <div className={`overview-learning-focus ${resume && spotlight ? "with-resume" : ""}`}>
              {resume && <LearningSpotlight item={resume} resume priority />}
              {spotlight && <LearningSpotlight item={spotlight} personalized={Boolean(spotlight.reason)} priority={!resume} />}
            </div>
          ) : <p className="cc-status">Open the learning catalog to see available courses and resources.</p>}
          {!home.personalized && <p className="overview-learning-note">Add your subjects, interests and skills to get more specific suggestions. <Link to="/profile-setup">Update your profile</Link></p>}
          <LearningCollections home={home} excluded={[resume?.id, spotlight?.id]} limit={4} />
          <LearningActivity stats={home.stats} achievements={home.achievements} assessment={home.assessment_summary} />
        </>
      )}
    </section>
  );
}
