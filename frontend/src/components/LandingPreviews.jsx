import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FiBarChart2, FiBookOpen, FiCheck, FiChevronLeft, FiChevronRight, FiCompass, FiLayers, FiPlay, FiTarget } from "react-icons/fi";
import { bundledLearningArtwork } from "../data/learningArtwork";
import preview from "../data/landingPreview.json";
import { learningPlayback, playbackEmbedUrl } from "../services/learningPlayback.mjs";
import { getPublicPreview } from "../services/publicHomepage";

// The public sample uses the seeded Data Analyst roadmap and editorial catalog.
const { catalog, career, roadmap } = preview;
const courses = Object.fromEntries(catalog.map((item) => [item.id, item]));
const playlist = courses["harvard-cs50p-lecture-playlist"];
const demoSkills = ["Statistics", "Excel", "Communication"];
const studyTabs = [
  { name: "Career match", icon: FiCompass },
  { name: "Skill gaps", icon: FiBarChart2 },
  { name: "Roadmap", icon: FiLayers },
];
const coursePath = (id, lesson) => `/learning/item/${id}${lesson ? `?lesson=${lesson}` : ""}`;

function Cover({ item, sizes, priority = false }) {
  const artwork = bundledLearningArtwork(item);
  return <img src={artwork.src} srcSet={artwork.srcSet} sizes={sizes} alt={artwork.alt} width="896" height="504"
    loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : "auto"} decoding="async" />;
}

export function DashboardPreview() {
  const [tab, setTab] = useState(0);
  const sql = courses["postgresql-sql-tutorial"];

  return (
    <div className="lp-browser" aria-label="Interactive preview of the student dashboard">
      <div className="lp-browser-bar">
        <span className="lp-window-controls" aria-hidden="true"><i /><i /><i /></span>
        <span className="lp-window-address"><FiCompass aria-hidden="true" /> Student dashboard</span>
        <span className="lp-demo-label">Sample profile</span>
      </div>
      <div className="lp-preview-shell">
        <nav className="lp-preview-nav" aria-label="Dashboard preview views">
          {studyTabs.map(({ name, icon: Icon }, index) => (
            <button key={name} type="button" aria-pressed={index === tab} onClick={() => setTab(index)}>
              <Icon aria-hidden="true" /><span>{name}</span>
            </button>
          ))}
          <Link to="/learning"><FiBookOpen aria-hidden="true" /><span>Learning</span></Link>
        </nav>
        <div className="lp-preview-content">
          <div className="lp-workspace-heading">
            <div><span>Student workspace</span><h3>{tab === 0 ? "Your career overview" : tab === 1 ? "Your skill gap" : "Your career roadmap"}</h3></div>
            <span className="lp-demo-avatar" aria-hidden="true">S</span>
          </div>
          {tab === 0 && (
            <>
              <div className="lp-preview-split">
                <div className="lp-preview-match">
                  <FiCompass aria-hidden="true" /><small>Career to explore</small>
                  <strong>{career.title}</strong><span>Mathematics · Statistics</span>
                </div>
                <div className="lp-preview-white"><small>Skills to build</small><strong>SQL and Python</strong><span>For your data analytics path</span></div>
              </div>
              <div className="lp-preview-course">
                <Cover item={sql} sizes="128px" priority />
                <div><small>Recommended learning</small><strong><Link to={coursePath(sql.id)}>{sql.title}</Link></strong><span>Practice querying and joining tables.</span></div>
              </div>
            </>
          )}
          {tab === 1 && <div className="lp-preview-stack">
            <div className="lp-preview-white"><small>Current skills</small><strong>{demoSkills.join(" · ")}</strong><span>Recorded in your sample profile</span></div>
            <div className="lp-preview-white"><small>Missing for {career.title}</small><strong>{career.required_skills.filter((skill) => !demoSkills.includes(skill)).join(" · ")}</strong>
              <Link to="/learning/item/postgresql-sql-tutorial">Build SQL with the PostgreSQL tutorial</Link></div>
          </div>}
          {tab === 2 && <div className="lp-preview-white lp-preview-roadmap">
            <small>{career.title}</small>
            <ol>{roadmap.slice(0, 3).map(({ title }, index) => <li key={title}><span>{index === 0 ? <FiCheck aria-hidden="true" /> : index + 1}</span>{title}</li>)}</ol>
            <progress max={roadmap.length} value="1" aria-label="Sample roadmap progress" />
            <small>1 of {roadmap.length} milestones checked in this demo</small>
          </div>}
        </div>
      </div>
    </div>
  );
}

export function IntelligencePreview() {
  return (
    <div className="lp-intelligence-preview">
      <div className="lp-profile-preview">
        <div className="lp-interface-title"><FiTarget aria-hidden="true" /><h3>Academic profile</h3></div>
        <dl>
          <div><dt>Education</dt><dd>Bachelor’s in Statistics</dd></div>
          <div><dt>Subjects</dt><dd>Mathematics, Statistics</dd></div>
          <div><dt>Interests</dt><dd>Data, Problem Solving</dd></div>
          <div><dt>Skills</dt><dd>{demoSkills.join(", ")}</dd></div>
        </dl>
      </div>
      <div className="lp-profile-result">
        <small>Sample recommendation</small>
        <h3>{career.title}</h3>
        <p>Mathematics and statistics support this path. SQL and Python are skills to develop next.</p>
        <Link to="/career-discovery?view=matches">Explore Careers</Link>
      </div>
    </div>
  );
}

export function SkillsPreview() {
  return <div className="lp-skill-preview">
    <header><FiTarget aria-hidden="true" /><div><h4>Skills for {career.title}</h4><p>Sample profile</p></div></header>
    <ul>{career.required_skills.map((skill) => <li key={skill}><span>{skill}</span>
      <span className={demoSkills.includes(skill) ? "lp-skill-ready" : "lp-skill-build"}>{demoSkills.includes(skill) ? "In profile" : "To build"}</span>
    </li>)}</ul>
    <Link to="/learning?skill=SQL">Explore SQL resources</Link>
  </div>;
}

export function RoadmapPreview() {
  return <div className="lp-roadmap-preview">
    <h4>{career.title} roadmap</h4>
    <ol>
      {roadmap.map(({ title, skills }, index) => <li key={title}>
        <span className={index === 0 ? "lp-roadmap-done" : ""}>{index === 0 ? <FiCheck aria-label="Checked in preview" /> : index + 1}</span>
        <div><strong>{title}</strong><small>{skills.join(" · ")}</small></div>
      </li>)}
    </ol>
  </div>;
}

const learningShelves = [
  { label: "For this profile", ids: ["postgresql-sql-tutorial", "openstax-statistics", "microsoft-excel-foundations", "harvard-sql-querying-video"] },
  { label: "Courses & paths", ids: ["harvard-cs50p", "mdn-web-foundations", "hubspot-digital-marketing"] },
  { label: "Videos & articles", ids: ["harvard-cs50p-lecture-playlist", "unc-study-skills", "w3c-accessible-web-design", "openstax-competitive-analysis"] },
  { label: "Recently added", recent: true },
];
const formatLabels = { course: "Course", path: "Learning path", video: "Video", playlist: "Playlist", article: "Article" };
const publishedDuration = { "harvard-cs50p": "10-week curriculum", "hubspot-digital-marketing": "3 hr 24 min" };

export function LearningPreview() {
  const [shelf, setShelf] = useState(0);
  const [recent, setRecent] = useState(null);
  const track = useRef(null);
  const active = learningShelves[shelf];
  const items = active.recent ? recent?.items || [] : active.ids.map((id) => courses[id]);
  const browse = shelf === 0 ? "/learning?collection=profile" : "/learning?browse=1";
  useEffect(() => {
    if (!active.recent) return;
    const controller = new AbortController();
    getPublicPreview("learning", controller)
      .then((items) => { if (!controller.signal.aborted) setRecent({ items }); })
      .catch(() => { if (!controller.signal.aborted) setRecent({ error: true }); });
    return () => controller.abort();
  }, [active]);
  return <>
    <div className="lp-rail-toolbar">
      <div className="lp-pills" role="group" aria-label="Learning collections">
        {learningShelves.map(({ label }, index) => (
          <button key={label} type="button" aria-pressed={shelf === index} onClick={() => setShelf(index)}>{label}</button>
        ))}
      </div>
      {items.length > 3 && <div className="lp-rail-arrows" aria-label="Course rail controls">
        <button onClick={() => track.current.scrollBy({ left: -track.current.clientWidth * .75 })} type="button" aria-label="Previous courses"><FiChevronLeft /></button>
        <button onClick={() => track.current.scrollBy({ left: track.current.clientWidth * .75 })} type="button" aria-label="Next courses"><FiChevronRight /></button>
      </div>}
    </div>
    {active.recent && !items.length && <p className="lp-catalog-status" role="status">{recent?.error ? "The current catalog preview is unavailable." : recent ? "No curated resources were added in the past 30 days." : "Loading recent learning resources…"}</p>}
    {items.length > 0 && <ul key={shelf} className="lp-course-track" ref={track} aria-label={active.label} tabIndex={0}>
      {items.map((item) => (
        <li key={item.id}><article className="lp-course-card">
          <div className="lp-course-image"><Cover item={item} sizes="(min-width: 900px) 320px, (min-width: 520px) 290px, 240px" /></div>
          <div className="lp-course-details">
            <span className="lp-course-category">{formatLabels[item.format]} · {item.category}{item.foundation ? " · Foundation" : ""}</span>
            <h3><Link to={coursePath(item.id)}>{item.title}</Link></h3>
            <p>{item.provider}</p>
            <small>{[item.difficulty && (item.difficulty[0].toUpperCase() + item.difficulty.slice(1)),
              item.duration_minutes ? `${item.duration_minutes} min` : publishedDuration[item.id] || (item.lesson_count > 1 ? `${item.lesson_count} lessons` : null)].filter(Boolean).join(" · ")}</small>
            <ul className="lp-tags">{item.skills.slice(0, 3).map((skill) => <li key={skill}>{skill}</li>)}</ul>
          </div>
        </article></li>
      ))}
    </ul>}
    <div className="lp-learning-links"><Link className="lp-button lp-button-primary" to={browse}>Explore Learning</Link><Link className="lp-text-link" to="/learning?sort=recent">Browse recently added resources</Link></div>
  </>;
}

// These are the first three approved lecture URLs in learning_media.py.
const videoIds = ["JP7ITIXGpHk", "_b6NgY_pMdw", "-7xg8pGcP6w"];
export function VideoPreview() {
  const [lesson, setLesson] = useState(0);
  const [playing, setPlaying] = useState(false);
  const current = playlist.lessons[lesson];
  const media = learningPlayback({ playback: { provider: "youtube", url: `https://www.youtube.com/watch?v=${videoIds[lesson]}`, approved: true } });
  const playerSrc = media ? playbackEmbedUrl(media, 0, window.location.origin) : null;

  return <div className="lp-video-preview">
    <div className="lp-video-frame">
      {playing && playerSrc ? <iframe title={current.title + " · Harvard CS50P"} src={playerSrc} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" /> :
        <button type="button" className="lp-play-preview" aria-label={`Preview ${current.title}`} onClick={() => setPlaying(true)}>
          <Cover item={playlist} sizes="(min-width: 850px) 550px, 90vw" /><span><FiPlay aria-hidden="true" /></span>
        </button>}
    </div>
    <div className="lp-playlist">
      <h3>{playlist.title}</h3>
      <p>{playlist.provider} · {playlist.lesson_count} lessons</p>
      <ol>{playlist.lessons.slice(0, videoIds.length).map((item, index) => <li key={item.id}>
        <button type="button" aria-current={index === lesson ? "true" : undefined} onClick={() => { setLesson(index); setPlaying(false); }}>
          <span>{index + 1}</span>{item.title}
        </button>
      </li>)}</ol>
      <Link className="lp-text-link" to={coursePath(playlist.id, current.id)}>Open lesson in Learning Hub</Link>
    </div>
  </div>;
}

const assistantExamples = [
  ["What skills should I build first?", "Start with SQL for the Data Analyst path. Practice filtering and joining tables in the PostgreSQL tutorial, then use those queries to answer a question from a sample dataset."],
  ["How can I get better at SQL?", "Pick two related tables. Write one query that filters rows and another that joins the tables. Save the queries and explain the result in your own words."],
  ["What could I add to my portfolio?", "Build a small spending tracker in a spreadsheet. Chart expenses by category and write a short explanation of one pattern you found."],
];

export function AssistantPreview() {
  const [example, setExample] = useState(0);
  const [prompt, reply] = assistantExamples[example];
  return <div className="lp-assistant-preview">
    <div className="lp-interface-title"><FiCompass aria-hidden="true" /><h3>Career Compass AI</h3></div>
    <div className="lp-conversation" aria-live="polite">
      <p className="lp-chat-question">{prompt}</p>
      <p className="lp-chat-answer">{reply}</p>
    </div>
    <div className="lp-assistant-choices" role="group" aria-label="Sample questions">
      {["Skills first", "Practice SQL", "Portfolio idea"].map((label, i) => (
        <button key={label} type="button" aria-pressed={i === example} onClick={() => setExample(i)}>{label}</button>
      ))}
    </div>
  </div>;
}

export function PlannerPreview() {
  const project = courses["career-compass-budget-project"];
  return <div className="lp-plan-preview">
    <div>
      <h4>Sample week</h4>
      <ul>
        <li><strong>Mon</strong><span>Query a dataset</span></li>
        <li><strong>Wed</strong><span>Practice with a spreadsheet</span></li>
        <li><strong>Fri</strong><span>Review and record progress</span></li>
      </ul>
      <Link className="lp-text-link" to="/learning-plan">Open Learning Planner</Link>
    </div>
    <div>
      <Cover item={project} sizes="240px" />
      <span>Project Lab</span>
      <h4>{project.title}</h4>
      <Link className="lp-text-link" to="/learning/projects">Explore projects</Link>
    </div>
  </div>;
}
