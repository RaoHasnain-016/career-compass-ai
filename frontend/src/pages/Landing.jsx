import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FaGraduationCap, FaStethoscope } from "react-icons/fa";
import { FiArrowRight, FiBell, FiBookOpen, FiCheck, FiCompass, FiFileText, FiGrid, FiHelpCircle, FiInfo, FiMail, FiMap, FiMenu, FiMessageCircle, FiPlay, FiSearch, FiTarget, FiUser, FiX } from "react-icons/fi";
import { DashboardPreview, LearningPreview, VideoPreview } from "../components/LandingPreviews";
import StudentUpdateLink from "../components/StudentUpdateLink";
import { landingArtwork } from "../data/landingArtwork";
import { getPublicEducation, getPublicLearningCatalog, getPublicStats } from "../services/publicHomepage";
import "../styles/landing-page.css";
import "../styles/landing-reference.css";

const doctorPath = "/career-discovery?query=Doctor";
const navigation = [["Home", "#home"], ["Learning Hub", "/learning"], ["Careers", "#careers"], ["Resources", "#learning"], ["News", "#news"], ["About", "/about"]];
const steps = [
  ["Complete Your Profile", "Tell us about yourself", FiUser],
  ["Take an Assessment", "Discover your strengths", FiTarget],
  ["Get Your Recommendations", "Explore your future", FiGrid],
];
const features = [
  ["AI Career Guidance", "Find the right career path for you", FaStethoscope, "/career-discovery", "mint"],
  ["Global Learning Hub", "Access courses from trusted providers", FiBookOpen, "/learning", "blue"],
  ["Live Education Updates", "Get the latest news & opportunities", FiFileText, "/education-updates", "amber"],
  ["Skill Gap Analysis", "Know what to learn next", FiTarget, "/skill-gap", "cyan"],
  ["Interactive Roadmap", "Plan your educational journey", FiMap, "/roadmap", "violet"],
];
const footerGroups = [
  ["Quick Links", [["Dashboard", "/dashboard"], ["Learning Hub", "/learning"], ["Career Discovery", "/career-discovery"], ["Education Updates", "/education-updates"]]],
  ["Resources", [["Courses", "/learning"], ["Articles", "/learning?format=article"], ["Projects", "/learning/projects"], ["Scholarships", "/education-updates?category=scholarship"]]],
  ["Support", [["Help Center", "/help"], ["Contact Us", "/contact"], ["Privacy Policy", "/terms"], ["Terms of Service", "/terms"]]],
];

function Brand({ onClick }) {
  return <Link className="cc-home-brand" to="/" onClick={onClick}>
    <span className="cc-home-logo"><FaGraduationCap aria-hidden="true" /></span>
    <span><strong>Career Compass AI</strong><small>Find · Learn · Grow</small></span>
  </Link>;
}

function SearchBox({ value, onChange, onSearch }) {
  return <form className="cc-home-search" role="search" aria-label="Featured learning resources" onSubmit={(event) => {
    event.preventDefault();
    onSearch(String(new FormData(event.currentTarget).get("q") || "").trim());
  }}>
    <button type="submit" aria-label="Search resources"><FiSearch /></button>
    <input type="search" name="q" maxLength={100} aria-label="Search featured learning resources" placeholder="Search resources…"
      value={value} onChange={(event) => onChange(event.target.value)} />
  </form>;
}

function NavLinks({ onClick }) {
  return navigation.map(([label, href]) => href.startsWith("#")
    ? <a key={label} href={href} onClick={onClick}>{label}</a>
    : <Link key={label} to={href} onClick={onClick}>{label}</Link>);
}

function PublicNavigation({ searchValue, onSearchValue, onSearch }) {
  const drawer = useRef(null);
  const trigger = useRef(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 901px)");
    const close = (event) => { if (event.matches) drawer.current?.close(); };
    desktop.addEventListener("change", close);
    return () => desktop.removeEventListener("change", close);
  }, []);
  const closeDrawer = () => drawer.current?.close();
  return <header className="cc-home-header">
    <div className="cc-home-container cc-home-nav">
      <Brand />
      <nav aria-label="Main navigation"><NavLinks /></nav>
      <div className="cc-home-nav-actions">
        <SearchBox value={searchValue} onChange={onSearchValue} onSearch={onSearch} />
        <a className="cc-home-nav-bell" href="#news" aria-label="Latest education updates"><FiBell aria-hidden="true" /></a>
        <Link className="cc-home-nav-avatar" to="/login" aria-label="Sign in"><FiUser aria-hidden="true" /></Link>
        <button className="cc-home-menu-button" type="button" ref={trigger} aria-label="Open navigation" aria-expanded={open} aria-controls="cc-home-site-menu"
          onClick={() => { drawer.current?.showModal(); setOpen(true); }}><FiMenu /></button>
      </div>
    </div>
    <dialog ref={drawer} id="cc-home-site-menu" className="cc-home-drawer" aria-label="Site menu" onClose={() => setOpen(false)}
      onClick={(event) => { if (event.target === event.currentTarget) closeDrawer(); }}>
      <div className="cc-home-drawer-content">
        <div><Brand onClick={closeDrawer} /><button className="cc-home-icon-button" type="button" autoFocus aria-label="Close navigation" onClick={closeDrawer}><FiX /></button></div>
        <SearchBox value={searchValue} onChange={onSearchValue} onSearch={(query) => { closeDrawer(); onSearch(query); }} />
        <nav aria-label="Mobile navigation"><NavLinks onClick={closeDrawer} /></nav>
        <Link className="cc-home-button cc-home-button-primary" to="/signup" onClick={closeDrawer}>Get Started <FiArrowRight /></Link>
      </div>
    </dialog>
  </header>;
}

function DemoDialog({ dialog, open, onClose }) {
  const [watchVideo, setWatchVideo] = useState(false);
  return <dialog className="lp-page lp-demo-dialog cc-home-demo" ref={dialog} aria-labelledby="cc-home-demo-title"
    onClose={() => { setWatchVideo(false); onClose(); }} onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
    <div className="lp-demo-dialog-head"><strong id="cc-home-demo-title">Explore Career Compass AI</strong><button type="button" aria-label="Close demo" onClick={() => dialog.current?.close()}><FiX /></button></div>
    {open && <>
      <div className="lp-pills cc-home-demo-options" role="group" aria-label="Demo views">
        <button type="button" aria-pressed={!watchVideo} onClick={() => setWatchVideo(false)}>Student dashboard</button>
        <button type="button" aria-pressed={watchVideo} onClick={() => setWatchVideo(true)}>Learning video</button>
      </div>
      {watchVideo ? <VideoPreview /> : <DashboardPreview />}
    </>}
  </dialog>;
}

function usePublicData(load) {
  const [data, setData] = useState(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    load(controller)
      .then((result) => { if (!controller.signal.aborted) setData(result); })
      .catch(() => { if (!controller.signal.aborted) setData({ error: true }); });
    return () => controller.abort();
  }, [load, retry]);
  function reload() { setData(null); setRetry((value) => value + 1); }
  return [data, reload];
}

function StudentStories() {
  return <article className="cc-home-stories">
    <header><h2>Student Feedback</h2></header>
    <p>Student experiences will appear here after they are shared and approved.</p>
    <div className="cc-home-feedback-state" role="status">
      <FiMessageCircle aria-hidden="true" />
      <p>No approved student feedback yet.</p>
    </div>
  </article>;
}

const dateFormatter = new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeZone: "UTC" });
function VerifiedDate({ value, label }) {
  if (!value || !Number.isFinite(Date.parse(value))) return null;
  return <span>{label} <time dateTime={value}>{dateFormatter.format(new Date(value))}</time></span>;
}

function UpdatesCard() {
  const [updates, retry] = usePublicData(getPublicEducation);
  return <aside className="cc-home-updates">
    <h2><FiBell aria-hidden="true" /> Education Updates</h2>
    {Array.isArray(updates) && updates.length > 0 ? <ul>
      {updates.map((item) => <li key={item.url}>
        <StudentUpdateLink className="cc-home-update-title" url={item.url}>{item.title}</StudentUpdateLink>
        <div className="cc-home-news-meta">
          <strong>{item.source}</strong>
          <VerifiedDate value={item.published_at} label="Published" />
          <VerifiedDate value={item.deadline} label="Deadline" />
        </div>
      </li>)}
    </ul> : <div role="status">
      <p>{!updates ? "Loading verified updates…" : updates.error ? "Education updates couldn’t load." : "No current verified notices to display."}</p>
      {updates?.error && <button className="cc-home-text-link" type="button" onClick={retry}>Try again</button>}
    </div>}
    <Link className="cc-home-text-link" to="/education-updates">View all updates <FiArrowRight /></Link>
  </aside>;
}

function Footer() {
  return <footer className="cc-home-footer"><div className="cc-home-container cc-home-footer-grid">
    <div><Brand /></div>
    {footerGroups.map(([title, links]) => <div key={title}><h2>{title}</h2>{links.map(([label, to]) => <Link key={label} to={to}>{label}</Link>)}</div>)}
    <div className="cc-home-footer-connect"><h2>Connect</h2><div>
      {[[FiMail, "/contact", "Contact us"], [FiHelpCircle, "/help", "Help center"], [FiInfo, "/about", "About Career Compass AI"]].map(([Icon, to, label]) =>
        <Link key={to} to={to} aria-label={label}><Icon /></Link>)}
    </div></div>
    <div className="cc-home-footer-bottom"><span>© {new Date().getFullYear()} Career Compass AI. All rights reserved.</span><span>Guiding Your Next Chapter ✨</span></div>
  </div></footer>;
}

export default function Landing() {
  const dialog = useRef(null);
  const learningHeading = useRef(null);
  const [demoOpen, setDemoOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [searchValue, setSearchValue] = useState("");
  const [catalog, retryCatalog] = usePublicData(getPublicLearningCatalog);
  const [totals] = usePublicData(getPublicStats);

  function searchResources(value) {
    setQuery(value);
    setSearchValue(value);
    learningHeading.current?.focus({ preventScroll: true });
    document.getElementById("learning")?.scrollIntoView();
  }

  const stats = [
    [FiCompass, totals?.career_count, "Active careers"],
    [FiBookOpen, catalog?.totalCount, "Learning resources"],
    [FiMap, totals?.roadmap_count, "Career roadmaps"],
  ];

  return <div className="landing-page cc-home" id="home">
    <a className="cc-home-skip" href="#homepage-content">Skip to content</a>
    <PublicNavigation searchValue={searchValue} onSearchValue={setSearchValue} onSearch={searchResources} />
    <main id="homepage-content" tabIndex={-1}>
      <section className="cc-home-hero" aria-labelledby="cc-home-title"><div className="cc-home-container cc-home-hero-inner">
        <div className="cc-home-hero-copy">
          <p className="cc-home-kicker"><span aria-hidden="true">✦</span> Your AI Career Guide</p>
          <h1 id="cc-home-title">Shape Your Future <span>with <em>Career Compass AI</em></span></h1>
          <p className="cc-home-hero-description">Explore careers that fit your interests, find relevant courses, and build the skills for your next step.</p>
          <div className="cc-home-hero-actions">
            <Link to="/signup" className="cc-home-button cc-home-button-primary">Start Your Journey <FiArrowRight /></Link>
            <button type="button" className="cc-home-button cc-home-button-outline" onClick={() => { dialog.current?.showModal(); setDemoOpen(true); }}><span className="cc-home-play"><FiPlay /></span> Watch Demo</button>
          </div>
          <div className="cc-home-hero-proof"><img {...landingArtwork("student-avatars")} alt="" decoding="async" /> <span>Built for Students</span></div>
        </div>
        <div className="cc-home-hero-visual">
          <img className="cc-home-hero-art" {...landingArtwork("hero-student")} alt="Student in a purple hoodie holding a notebook on campus" fetchPriority="high" />
          <div className="cc-home-callout cc-home-callout-career"><span><FaStethoscope /></span><div><small>Sample Match</small><strong>Doctor</strong></div></div>
          <div className="cc-home-callout cc-home-callout-path"><span><FaGraduationCap /></span><div><small>Learning Path</small><strong>Biology → Medicine</strong></div></div>
        </div>
      </div></section>

      <div className="cc-home-container cc-home-sections">
        <section className="cc-home-journey" id="how-it-works" aria-labelledby="cc-home-journey-title">
          <img {...landingArtwork("journey-compass")} alt="" loading="lazy" decoding="async" />
          <header><h2 id="cc-home-journey-title"><FiCompass /> Your Personalized Journey</h2><p>Get started in 3 simple steps</p></header>
          <ol>{steps.map(([title, detail, Icon], index) => <li key={title}><span className="cc-home-step-icon"><Icon /></span><div><strong>{index + 1}. {title}</strong><small>{detail}</small></div><FiArrowRight className="cc-home-step-arrow" aria-hidden="true" /></li>)}</ol>
        </section>

        <section id="careers" aria-labelledby="cc-home-feature-title">
          <header className="cc-home-section-title"><h2 id="cc-home-feature-title">Powerful Features for Your Success</h2><p>Everything you need to plan, learn and grow</p></header>
          <div className="cc-home-feature-grid">
            {features.map(([title, copy, Icon, href, tone]) => <Link className={`cc-home-feature cc-home-feature-${tone}`} to={href} key={title}>
              <span className="cc-home-feature-icon"><Icon /></span><h3>{title}</h3><p>{copy}</p><span className="cc-home-feature-arrow" aria-hidden="true"><FiArrowRight /></span>
            </Link>)}
          </div>
        </section>

        <section className="cc-home-spotlight-grid" aria-label="Career spotlight and student stories">
          <article className="cc-home-doctor">
            <div className="cc-home-doctor-art"><img {...landingArtwork("doctor")} alt="Doctor in a white coat with a stethoscope" loading="lazy" decoding="async" /></div>
            <div className="cc-home-doctor-content">
              <div className="cc-home-doctor-label">Career Spotlight <span>Sample match</span></div>
              <h2>Doctor</h2>
              <p>A rewarding career where you can help people and make a difference.</p>
              <div className="cc-home-doctor-bottom">
                <Link className="cc-home-button cc-home-button-white" to={doctorPath}>Explore Career <FiArrowRight /></Link>
                <ul>{["Interest in helping others", "Biology and chemistry", "Medical training pathway"].map((item) => <li key={item}><FiCheck /> {item}</li>)}</ul>
              </div>
            </div>
          </article>
          <StudentStories />
        </section>

        <section className="cc-home-learning-grid" id="learning" aria-labelledby="cc-home-learning-title">
          <div className="cc-home-learning-main">
            <header className="cc-home-section-title cc-home-learning-title">
              <div><h2 id="cc-home-learning-title" tabIndex={-1} ref={learningHeading}>Explore Learning Resources</h2><p>Featured courses, videos, projects and articles from the Learning Hub.</p></div>
              <Link to={query ? `/learning?q=${encodeURIComponent(query)}` : "/learning"} className="cc-home-text-link">View All <FiArrowRight /></Link>
            </header>
            <LearningPreview catalog={catalog} query={query} onClear={() => searchResources("")} onRetry={retryCatalog} />
          </div>
          <aside className="cc-home-community">
            <img {...landingArtwork("community-rocket")} alt="" loading="lazy" decoding="async" />
            <h2>Learn and Grow<br />on Career Compass AI</h2>
            <p>Get personalized guidance, achieve your goals, and build a brighter future.</p>
            <Link className="cc-home-button cc-home-button-white" to="/signup">Create Free Account <FiArrowRight /></Link>
          </aside>
        </section>

        <section className="cc-home-bottom-grid" id="news" aria-label="Platform at a glance and education updates">
          <div className="cc-home-stats" aria-label="Published platform counts">{stats.map(([Icon, value, label]) => <div key={label}><span><Icon /></span><div><strong>{Number.isSafeInteger(value) ? value.toLocaleString() : <span aria-label="Count unavailable">—</span>}</strong><small>{label}</small></div></div>)}</div>
          <UpdatesCard />
        </section>
      </div>
    </main>
    <Footer />
    <DemoDialog dialog={dialog} open={demoOpen} onClose={() => setDemoOpen(false)} />
  </div>;
}
