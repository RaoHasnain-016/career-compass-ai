import { Link } from "react-router-dom";
import { FaArrowRight, FaCheckCircle, FaMedal } from "react-icons/fa";
import LearningRail, { LearningArtwork } from "./LearningRail";

function catalogLink(options = {}) {
  return `/learning?${new URLSearchParams({ browse: "1", ...options })}`;
}

export function LearningCategories({ categories = [], limit = categories.length }) {
  if (!categories.length) return null;
  return (
    <section className="learning-topics" aria-label="Explore learning categories">
      <header className="learning-section-heading"><h2>Explore categories</h2><Link className="learning-text-link" to={catalogLink()}>Browse catalog <FaArrowRight aria-hidden="true" /></Link></header>
      <ul className="learning-topic-grid">
        {categories.slice(0, limit).map(({ name, count }) => (
          <li key={name}>
            <Link to={catalogLink({ category: name })}>
              <LearningArtwork item={{ title: name, category: name, format: "collection" }} decorative hideLabel sizes="96px" />
              <span><strong>{name}</strong><small>{count} {count === 1 ? "item" : "items"}</small></span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function LearningActivity({ stats, achievements = [], assessment }) {
  if (!stats) return null;
  return (
    <section className="cc-card learning-activity">
      <header className="learning-section-heading">
        <h2>Your learning progress</h2>
        <Link className="learning-text-link" to="/learning-plan">Open planner <FaArrowRight aria-hidden="true" /></Link>
      </header>
      <dl>
        <div><dt>Started</dt><dd>{stats.started}</dd></div>
        <div><dt>Completed</dt><dd>{stats.completed}</dd></div>
        <div><dt>Lessons checked</dt><dd>{stats.lessons_completed}</dd></div>
        {Number.isFinite(stats.active_learning_days) && <div><dt>Active days</dt><dd>{stats.active_learning_days}</dd></div>}
      </dl>
      {assessment && (
        <div className="learning-assessment-summary">
          <h3>Practice check performance</h3>
          {Number.isFinite(assessment.latest_score) && Number.isFinite(assessment.latest_total) ? <>
            <p><strong>{assessment.latest_score} of {assessment.latest_total}</strong> correct on your latest check</p>
            <p>{assessment.attempted_courses} {assessment.attempted_courses === 1 ? "course" : "courses"} with practice attempts</p>
          </> : <p>Complete a knowledge check to see your first practice score.</p>}
        </div>
      )}
      {achievements.length > 0 && (
        <ul className="learning-achievements" aria-label="Earned achievements">
          {achievements.map(({ id, title, description }) => (
            <li key={id}><FaMedal aria-hidden="true" /><span><strong>{title}</strong><small>{description}</small></span></li>
          ))}
        </ul>
      )}
      {stats.skills_covered?.length > 0 && (
        <div className="learning-skills-covered">
          <h3><FaCheckCircle aria-hidden="true" /> Skills covered in completed courses</h3>
          <ul className="learning-card-skills">{stats.skills_covered.map((skill) => <li key={skill}>{skill}</li>)}</ul>
        </div>
      )}
    </section>
  );
}

export function PracticalLearning({ items = [], onSave, busy }) {
  return <LearningRail title="Build skills for paid work"
    description="Explore open courses in digital marketing, design, video editing, spreadsheets, and web development. Each course includes a practice idea for your portfolio."
    items={items} onSave={onSave} busy={busy} showOutcome
    action={<Link className="learning-text-link" to={catalogLink({ collection: "practical" })}>Explore practical courses <FaArrowRight aria-hidden="true" /></Link>} />;
}

export default function LearningCollections({ home, excluded = [], limit = 6, onSave, onDismiss, busy }) {
  const present = new Set(excluded);
  const recommendations = home.recommendations || [];
  const groups = home.recommendation_groups || {};
  const discovery = [...recommendations, ...(home.featured || []), ...(home.recently_verified || []), ...(home.recently_added || [])];
  const take = (items = [], reserved = [], maxItems = limit) => {
    const chosen = [];
    for (const item of items) {
      if (chosen.length >= maxItems) break;
      if (present.has(item.id) || item.progress?.dismissed || reserved.includes(item.format)) continue;
      present.add(item.id);
      chosen.push(item);
    }
    return chosen;
  };
  const specializedFormats = ["playlist", "video", "project"];
  const mappedSkills = (home.skill_gap_courses || []).slice(0, 4).map(({ skill, items }) => ({
    skill, items: take(items, specializedFormats, 3),
  })).filter(({ items }) => items.length);
  const reservedForPersonalization = new Set(recommendations
    .filter((item) => !present.has(item.id) && !item.progress?.dismissed && !specializedFormats.includes(item.format))
    .slice(0, 3)
    .map((item) => item.id));
  const foundations = take((home.foundations || []).filter((item) => !reservedForPersonalization.has(item.id)), specializedFormats);
  const skillGaps = mappedSkills.length ? [] : take(groups.skill_gap, specializedFormats);
  const tailored = take([...recommendations, ...(groups.academic || []), ...(groups.advanced || [])], [...specializedFormats, "path"]);
  const playlists = take(discovery.filter((item) => item.format === "playlist"));
  const videos = take(discovery.filter((item) => item.format === "video"));
  const paths = take([...(groups.career || []), ...discovery].filter((item) => item.format === "path"));
  const articles = take(discovery.filter((item) => item.format === "article"));
  const verified = take(home.recently_verified, specializedFormats);
  const projects = take([...(groups.projects || []), ...discovery].filter((item) => item.format === "project"));
  const newItems = (home.recently_added || []).filter((item) => item.catalog_added_at && !item.progress?.dismissed).slice(0, limit);
  const rails = [
    ["Foundation courses", "Build skills you can use across subjects and careers.", foundations, {}],
    ["Build a missing skill", "Courses matched to skills in your career analysis.", skillGaps, { sort: "relevant" }, true],
    ["Recommended for you", "Explore learning that matches your profile and career goals.", tailored, { sort: "relevant" }, true],
    ["Complete playlists", "Follow an ordered lesson sequence.", playlists, { format: "playlist" }],
    ["Video learning", "Focus on one topic with an individual lesson.", videos, { format: "video" }],
    ["Recently verified", "Explore items with a recent source check on record.", verified, { sort: "verified" }],
    ["Learning paths", "Work through an ordered set of topics at your own pace.", paths, { format: "path" }],
    ["Explore articles", "Read guides and reference material on topics in the catalog.", articles, { format: "article" }],
    ["Practical projects", "Apply your learning and record an example of your work.", projects, { format: "project" }],
    ["Recently added", "Published in the Career Compass catalog within the last 30 days.", newItems, { sort: "recent" }, false, true],
  ];
  const renderRail = ([title, description, items, filters, dismissible, showAdded]) => (
    <LearningRail key={title} title={title} description={description} items={items} onSave={onSave} showAdded={showAdded}
      onDismiss={dismissible ? onDismiss : undefined} busy={busy}
      action={<Link className="learning-text-link" to={catalogLink(filters)}>View all <FaArrowRight aria-hidden="true" /></Link>} />
  );
  return (
    <>
      {renderRail(rails[0])}
      <LearningCategories categories={home.categories} limit={8} />
      {mappedSkills.length > 0 && <section className="learning-gap-group" aria-labelledby="targeted-learning-title">
        <header className="learning-section-heading"><div><h2 id="targeted-learning-title">Close your skill gaps</h2><p className="learning-section-description">These resources address skills identified in your career analysis.</p></div>
          <Link className="learning-text-link" to="/skill-gap">View skill analysis <FaArrowRight aria-hidden="true" /></Link></header>
        <div className="learning-gap-shelves">
          {mappedSkills.map(({ skill, items }) => (
            <LearningRail key={skill} title={skill} items={items} onSave={onSave} onDismiss={onDismiss} busy={busy} compact
              action={<Link className="learning-text-link" to={catalogLink({ skill })}>More resources <FaArrowRight aria-hidden="true" /></Link>} />
          ))}
        </div>
      </section>}
      {rails.slice(1).map(renderRail)}
    </>
  );
}
