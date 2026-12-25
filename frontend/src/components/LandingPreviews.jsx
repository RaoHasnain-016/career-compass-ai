import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FiArrowRight, FiBarChart2, FiBookOpen, FiCheck, FiChevronLeft, FiChevronRight, FiCompass, FiLayers, FiPause, FiPlay, FiTarget } from "react-icons/fi";
import { courseCoverSizes, landingArtwork } from "../data/landingArtwork";
import { bundledLearningArtwork } from "../data/learningArtwork";
import preview from "../data/landingPreview.json";
import { learningPlayback, playbackEmbedUrl } from "../services/learningPlayback.mjs";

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
                  <strong>{career.title}</strong><span>Mathematics Â· Statistics</span>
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
            <div className="lp-preview-white"><small>Current skills</small><strong>{demoSkills.join(" Â· ")}</strong><span>Recorded in your sample profile</span></div>
            <div className="lp-preview-white"><small>Missing for {career.title}</small><strong>{career.required_skills.filter((skill) => !demoSkills.includes(skill)).join(" Â· ")}</strong>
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
          <div><dt>Education</dt><dd>Bachelorâ€™s in Statistics</dd></div>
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
        <div><strong>{title}</strong><small>{skills.join(" Â· ")}</small></div>
      </li>)}
    </ol>
  </div>;
}

const formatLabels = { course: "Course", path: "Learning path", video: "Video", playlist: "Playlist", article: "Article", project: "Project" };
const formatOrder = ["course", "video", "project", "article", "path", "playlist"];
const preferred = ["harvard-cs50p", "harvard-cs50p-functions-lecture", "career-compass-budget-project", "openstax-anatomy-introduction", "openstax-biology"];
const cardArtwork = {
  "openstax-biology": "course-biology",
  "openstax-anatomy-introduction": "course-anatomy",
};

function FeaturedCover({ item }) {
  const image = cardArtwork[item.id];
  if (image) return <img {...landingArtwork(image)} alt="" loading="lazy" decoding="async" />;
  return <Cover item={item} sizes={courseCoverSizes} />;
}

function balancedItems(published) {
  const unique = [...new Map(published.map((item) => [item.id, item])).values()];
  const promoted = preferred.flatMap((id) => unique.find((item) => item.id === id) || []);
  const ordered = [...promoted, ...unique.filter((item) => !preferred.includes(item.id))];
  const buckets = [...formatOrder, ...new Set(ordered.map(({ format }) => format).filter((format) => !formatOrder.includes(format)))]
    .map((format) => ordered.filter((item) => item.format === format));
  return Array.from({ length: Math.max(0, ...buckets.map((bucket) => bucket.length)) },
    (_, index) => buckets.flatMap((bucket) => bucket[index] || [])).flat();
}

export function LearningPreview({ catalog, query, onClear, onRetry }) {
  const carousel = useRef(null);
  const track = useRef(null);
  const holdUntil = useRef(0);
  const cycleWidth = useRef(0);
  const touching = useRef(false);
  const [paused, setPaused] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const [controls, setControls] = useState({ previous: false, next: false });
  const [reducedMotion, setReducedMotion] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const allItems = balancedItems(catalog?.items ?? []);
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const items = (terms.length ? allItems.filter((item) => {
    const text = [item.title, item.category, item.provider, formatLabels[item.format], ...(item.skills || [])].join(" ").toLowerCase();
    return terms.every((term) => text.includes(term));
  }) : allItems).slice(0, terms.length ? allItems.length : 12);
  const looping = !terms.length && items.length > 1 && overflow;
  const itemCount = items.length;

  function updateControls() {
    const rail = track.current;
    if (!rail || looping) return;
    const previous = rail.scrollLeft > 2;
    const next = rail.scrollLeft + rail.clientWidth < rail.scrollWidth - 2;
    setControls((state) => state.previous === previous && state.next === next ? state : { previous, next });
  }

  useEffect(() => {
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    function update() { setReducedMotion(preference.matches); }
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);

  useLayoutEffect(() => {
    cycleWidth.current = 0;
    if (track.current) track.current.scrollLeft = 0;
  }, [query]);

  useLayoutEffect(() => {
    const rail = track.current;
    if (!rail) return;
    const measure = () => {
      const step = (rail.children[1]?.offsetLeft ?? 0) - (rail.children[0]?.offsetLeft ?? 0);
      setOverflow(step > 0 && step * itemCount - (step - rail.children[0].offsetWidth) > rail.clientWidth + 2);
      if (looping) {
        const cycle = rail.children[itemCount].offsetLeft - rail.children[0].offsetLeft;
        if (cycle !== cycleWidth.current) rail.scrollLeft = cycle;
        cycleWidth.current = cycle;
      } else {
        cycleWidth.current = 0;
        updateControls();
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(rail);
    return () => observer.disconnect();
  }, [itemCount, looping, query]);

  useEffect(() => {
    const rail = track.current;
    const root = carousel.current;
    if (!looping || !rail || !root) return;
    let frame, lastTime, remainder = 0;
    const observer = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      lastTime = undefined;
      if (entry.isIntersecting) frame = requestAnimationFrame(tick);
    });
    observer.observe(rail);
    function tick(time) {
      const elapsed = Math.min(34, time - (lastTime ?? time));
      lastTime = time;
      const cycle = cycleWidth.current;
      const focused = root.contains(document.activeElement) && !document.activeElement?.classList.contains("cc-home-rail-play");
      if (cycle && !document.hidden && !touching.current && time >= holdUntil.current) {
        if (!focused && (rail.scrollLeft < cycle || rail.scrollLeft >= cycle * 2)) {
          rail.scrollLeft = ((rail.scrollLeft % cycle) + cycle) % cycle + cycle;
        }
        if (!paused && !hovering && !focused && !reducedMotion) {
          remainder += elapsed * 0.029;
          if (remainder >= 1) {
            rail.scrollLeft += Math.floor(remainder);
            remainder %= 1;
          }
        }
      }
      frame = requestAnimationFrame(tick);
    }
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [looping, paused, hovering, reducedMotion]);

  const scrollRail = (direction) => {
    const rail = track.current;
    if (!rail) return;
    const cycle = cycleWidth.current;
    if (cycle && (rail.scrollLeft < cycle / 2 || rail.scrollLeft > cycle * 2.5)) {
      rail.scrollLeft = ((rail.scrollLeft % cycle) + cycle) % cycle + cycle;
    }
    holdUntil.current = performance.now() + 2200;
    const distance = rail.children[1]?.offsetLeft - rail.children[0]?.offsetLeft || rail.clientWidth;
    rail.scrollBy({ left: direction * distance, behavior: reducedMotion ? "instant" : "smooth" });
  };

  return <>
    <div aria-live="polite">
      {query && <div className="cc-home-search-summary"><span>{catalog && `${items.length} ${items.length === 1 ? "result" : "results"} for “${query}”`}</span><button type="button" onClick={onClear}>Clear search</button></div>}
      {catalog?.error && <div className="cc-home-catalog-message">The learning catalogue couldn’t load. <button type="button" className="cc-home-text-link" onClick={onRetry}>Try again</button></div>}
      {catalog && !catalog.error && !items.length && <p className="cc-home-catalog-message">{query ? "No featured resources match. Try a different search or open the full Learning Hub." : "No published learning resources are available right now."}</p>}
    </div>
    {!catalog && <div className="cc-home-course-loading" role="status">Loading learning resources…</div>}
    {items.length > 0 && <div className="cc-home-course-rail" ref={carousel}
      onPointerEnter={(event) => { if (event.pointerType === "mouse") setHovering(true); }}
      onPointerLeave={() => setHovering(false)}>
      <ul className={`cc-home-course-track${looping ? " cc-home-course-loop" : ""}`} ref={track} aria-label="Featured learning resources" onScroll={updateControls}
        onTouchStart={() => { touching.current = true; }}
        onTouchEnd={() => { touching.current = false; holdUntil.current = performance.now() + 2600; }}
        onTouchCancel={() => { touching.current = false; holdUntil.current = performance.now() + 2600; }}
        onWheel={() => { holdUntil.current = performance.now() + 2200; }}>
        {(looping ? [-1, 0, 1] : [0]).flatMap((copy) => items.map((item) => {
          const details = [item.provider, item.duration_minutes ? `${item.duration_minutes} min` : (item.lesson_count > 1 ? `${item.lesson_count} lessons` : null)].filter(Boolean).join(" · ");
          const content = <>
            <div className="cc-home-course-image">
              <FeaturedCover item={item} />
              <span className={`cc-home-course-tag cc-home-course-${item.format}`}>{formatLabels[item.format] || "Resource"}</span>
            </div>
            <div className="cc-home-course-body"><h3>{item.title}</h3><small>{details}</small><span className="cc-home-course-arrow" aria-hidden="true"><FiArrowRight /></span></div>
          </>;
          return <li key={`${copy}:${item.id}`} aria-hidden={copy !== 0 || undefined}>
            <Link className="cc-home-course" to={coursePath(encodeURIComponent(item.id))} tabIndex={copy ? -1 : undefined}
              onMouseDown={copy ? (event) => { if (event.button === 0) event.preventDefault(); } : undefined}>{content}</Link>
          </li>;
        }))}
      </ul>
      {(looping || controls.previous || controls.next) && <div className="cc-home-rail-controls" role="group" aria-label="Learning resource controls">
        {looping && !reducedMotion && <button className="cc-home-icon-button cc-home-rail-play" type="button" aria-label={paused ? "Play resources" : "Pause resources"}
          onClick={() => setPaused(!paused)}>{paused ? <FiPlay /> : <FiPause />}</button>}
        <button className="cc-home-icon-button cc-home-rail-prev" type="button" aria-label="Previous resources" disabled={!looping && !controls.previous} onClick={() => scrollRail(-1)}><FiChevronLeft /></button>
        <button className="cc-home-icon-button cc-home-rail-next" type="button" aria-label="Next resources" disabled={!looping && !controls.next} onClick={() => scrollRail(1)}><FiChevronRight /></button>
      </div>}
    </div>}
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
      {playing && playerSrc ? <iframe title={current.title + " Â· Harvard CS50P"} src={playerSrc} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" /> :
        <button type="button" className="lp-play-preview" aria-label={`Preview ${current.title}`} onClick={() => setPlaying(true)}>
          <Cover item={playlist} sizes="(min-width: 850px) 550px, 90vw" /><span><FiPlay aria-hidden="true" /></span>
        </button>}
    </div>
    <div className="lp-playlist">
      <h3>{playlist.title}</h3>
      <p>{playlist.provider} Â· {playlist.lesson_count} lessons</p>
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
