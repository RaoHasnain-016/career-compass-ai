import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FiBookOpen, FiCalendar, FiCompass, FiMenu, FiTrendingUp, FiUser, FiX } from "react-icons/fi";
import {
  AssistantPreview, DashboardPreview, IntelligencePreview, LearningPreview, PlannerPreview,
  RoadmapPreview, SkillsPreview, VideoPreview,
} from "../components/LandingPreviews";
import { getPublicPreview } from "../services/publicHomepage";
import "../styles/landing-page.css";

const navigation = [
  ["Home", "home"], ["Platform", "solutions"], ["How It Works", "how-it-works"],
  ["Learning", "learning"], ["Education Updates", "education-updates"],
];
const steps = [
  ["Create Your Profile", "Add your academic background, interests, subjects and skills.", FiUser],
  ["Discover Your Career", "Explore suitable careers through personalized recommendations.", FiCompass],
  ["Build Your Skills", "Identify skill gaps and find relevant courses, videos and learning resources.", FiBookOpen],
  ["Track Your Growth", "Follow your roadmap, complete learning activities and develop practical skills.", FiTrendingUp],
];

function Brand({ onClick }) {
  return <a className="lp-brand" href="#home" onClick={onClick}><span><FiCompass aria-hidden="true" /></span>Career Compass AI</a>;
}

function PublicNavigation() {
  const drawer = useRef(null);
  const trigger = useRef(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 961px)");
    const closeOnResize = (event) => { if (event.matches) drawer.current?.close(); };
    desktop.addEventListener("change", closeOnResize);
    return () => desktop.removeEventListener("change", closeOnResize);
  }, []);

  function closeDrawer() {
    drawer.current?.close();
  }

  return (
    <header className="lp-header">
      <div className="lp-container lp-nav-inner">
        <Brand />
        <nav className="lp-desktop-nav" aria-label="Main navigation">
          {navigation.map(([label, id]) => <a key={id} href={`#${id}`}>{label}</a>)}
        </nav>
        <div className="lp-nav-actions"><Link className="lp-signin" to="/login">Sign In</Link><Link className="lp-button lp-button-primary" to="/signup">Get Started</Link></div>
        <button type="button" className="lp-menu-button" ref={trigger} aria-label="Open navigation" aria-expanded={open} aria-controls="public-menu"
          onClick={() => { drawer.current?.showModal(); setOpen(true); }}><FiMenu aria-hidden="true" /></button>
      </div>
      <dialog id="public-menu" ref={drawer} className="lp-drawer" aria-label="Site menu"
        onClose={() => { setOpen(false); if (trigger.current?.offsetWidth) trigger.current.focus(); }}
        onClick={(event) => { if (event.target === event.currentTarget) closeDrawer(); }}>
        <div className="lp-drawer-content">
          <div className="lp-drawer-header"><Brand onClick={closeDrawer} /><button type="button" className="lp-menu-button" aria-label="Close navigation" onClick={closeDrawer}><FiX aria-hidden="true" /></button></div>
          <nav aria-label="Mobile navigation">
            {navigation.map(([label, id]) => <a key={id} href={`#${id}`} onClick={closeDrawer}>{label}</a>)}
          </nav>
          <div className="lp-drawer-actions"><Link className="lp-button lp-button-outline" to="/login" onClick={closeDrawer}>Sign In</Link><Link className="lp-button lp-button-primary" to="/signup" onClick={closeDrawer}>Get Started</Link></div>
        </div>
      </dialog>
    </header>
  );
}

const educationCategories = ["Scholarships", "Admissions", "Entry tests", "Research opportunities", "Internships", "Workshops", "University announcements"];
const publishers = [
  { title: "Scholarships and grants", source: "Higher Education Commission Pakistan", url: "https://www.hec.gov.pk/english/scholarshipsgrants/Pages/default.aspx" },
  { title: "Entry tests", source: "HEC Education Testing Council", url: "https://www.hec.gov.pk/english/services/students/etc/Pages/default.aspx" },
  { title: "Undergraduate admissions", source: "National University of Sciences and Technology", url: "https://ugadmissions.nust.edu.pk/" },
];

function NoticeDate({ label, value }) {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return <span>{label} <time dateTime={value}>{new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "Asia/Karachi" }).format(date)}</time></span>;
}

function EducationShowcase() {
  const section = useRef(null);
  const [headlines, setHeadlines] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    function load() {
      getPublicPreview("education", controller)
        .then((items) => { if (!controller.signal.aborted) setHeadlines(items); })
        .catch(() => { if (!controller.signal.aborted) setHeadlines([]); });
    }
    if (!("IntersectionObserver" in window)) {
      load();
      return () => controller.abort();
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { observer.disconnect(); load(); }
    }, { rootMargin: "240px" });
    observer.observe(section.current);
    return () => { observer.disconnect(); controller.abort(); };
  }, []);

  return <section className="lp-section lp-education" id="education-updates" ref={section} aria-labelledby="lp-education-title">
    <div className="lp-container lp-education-grid" data-reveal>
      <div>
        <p className="lp-kicker">Education updates</p>
        <h2 id="lp-education-title">Stay Ahead of Every Opportunity</h2>
        <p className="lp-section-copy">Find study opportunities, follow official announcements, and keep track of application deadlines that matter to you.</p>
        <ul className="lp-tags lp-education-tags">{educationCategories.map((category) => <li key={category}>{category}</li>)}</ul>
        <Link className="lp-button lp-button-primary" to="/education-updates">Open Education Updates</Link>
      </div>
      <div className="lp-notice-panel">
        <header><FiCalendar aria-hidden="true" /><h3>{headlines?.length ? "From official publishers" : "Official education sources"}</h3></header>
        <ul>
          {(headlines?.length ? headlines : publishers).map((item) => <li key={item.url}>
            <a href={item.url} target="_blank" rel="noreferrer">
              {item.category && <span className="lp-notice-category">{item.category}</span>}
              <strong>{item.title}</strong>
              <span>{item.source}</span>
              {(item.published_at || item.deadline) && <div className="lp-notice-dates"><NoticeDate label="Published" value={item.published_at} /><NoticeDate label="Deadline" value={item.deadline} /></div>}
            </a>
          </li>)}
        </ul>
        {headlines?.length === 0 && <p className="lp-notice-note">Current headlines aren’t available here. Check the official sources or open your personalized feed.</p>}
      </div>
    </div>
  </section>;
}

export default function Landing() {
  const page = useRef(null);
  useEffect(() => {
    if (!("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) {
        entry.target.classList.add("lp-in-view");
        observer.unobserve(entry.target);
      }
    }, { threshold: .12 });
    page.current.querySelectorAll("[data-reveal]").forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, []);

  return (
    <div className="landing-page lp-page" ref={page} id="home">
      <a className="lp-skip" href="#homepage-content">Skip to content</a>
      <PublicNavigation />
      <main id="homepage-content" tabIndex={-1}>
        <section className="lp-hero" aria-labelledby="lp-hero-title">
          <div className="lp-container lp-hero-grid">
            <div className="lp-hero-copy">
              <p className="lp-kicker"><FiCompass aria-hidden="true" /> AI career guidance for students</p>
              <h1 id="lp-hero-title">Your Future Deserves a <em>Clearer Direction.</em></h1>
              <p className="lp-hero-description">Discover the right career, understand your strengths, close your skill gaps and build a personalized path towards your future with Career Compass AI.</p>
              <div className="lp-hero-actions">
                <Link to="/signup" className="lp-button lp-button-primary">Start Your Journey</Link>
                <a href="#solutions" className="lp-button lp-button-outline">Explore the Platform</a>
              </div>
            </div>
            <DashboardPreview />
          </div>
        </section>

        <section id="solutions" className="lp-section lp-platform" aria-labelledby="lp-platform-title">
          <div className="lp-container" data-reveal>
            <header className="lp-section-heading">
              <p className="lp-kicker">The platform</p>
              <h2 id="lp-platform-title">Everything You Need to Shape Your Future</h2>
            </header>
            <div className="lp-intelligence">
              <div>
                <h3>AI Career Intelligence</h3>
                <p>Start with your education, interests, subjects and skills. See which careers fit and why, then compare the options you want to explore.</p>
              </div>
              <IntelligencePreview />
            </div>
            <div className="lp-feature-pair">
              <article className="lp-feature lp-skill-feature">
                <h3>Smart Skill Gap Analysis</h3>
                <p>Compare the skills you’ve recorded with the skills a career requires. Find learning resources for the gaps you want to work on.</p>
                <SkillsPreview />
              </article>
              <article className="lp-feature lp-roadmap-feature">
                <h3>Personalized Career Roadmaps</h3>
                <p>Follow career milestones in order, review what to learn at each stage, and check off the work you complete.</p>
                <RoadmapPreview />
              </article>
            </div>
          </div>
        </section>

        <section id="how-it-works" className="lp-section lp-journey" aria-labelledby="lp-journey-title">
          <div className="lp-container" data-reveal>
            <header className="lp-section-heading"><p className="lp-kicker">How it works</p><h2 id="lp-journey-title">From your profile to your next step</h2></header>
            <ol className="lp-steps">
              {steps.map(([title, description, Icon], index) => <li key={title}>
                <span className="lp-step-icon"><Icon aria-hidden="true" /></span><span className="lp-step-number">{String(index + 1).padStart(2, "0")}</span>
                <h3>{title}</h3><p>{description}</p>
              </li>)}
            </ol>
          </div>
        </section>

        <section id="learning" className="lp-section lp-learning" aria-labelledby="lp-learning-title">
          <div className="lp-container" data-reveal>
            <header className="lp-section-heading">
              <p className="lp-kicker">Personalized Learning Hub</p>
              <h2 id="lp-learning-title">Learning That Moves You Forward</h2>
              <p>Find courses, career learning paths and articles matched to your academic profile, career interests and skill gaps. You can also browse the catalog by topic or format.</p>
            </header>
            <LearningPreview />
            <div className="lp-video-section">
              <div><p className="lp-kicker">In-app video learning</p><h3>Pick up where you left off</h3>
                <p>Follow a playlist lesson by lesson. The Learning Hub saves your progress and lets you resume supported videos after sign-in.</p></div>
              <VideoPreview />
            </div>
          </div>
        </section>

        <section className="lp-section lp-assistant" aria-labelledby="lp-assistant-title">
          <div className="lp-container lp-assistant-grid" data-reveal>
            <div><p className="lp-kicker">AI Career Assistant</p><h2 id="lp-assistant-title">Get guidance when you’re unsure what to do next</h2>
              <p>Ask about a suggested career, your next roadmap milestone, or a skill you’d like to practice. Try a sample question here or open the assistant for your own profile.</p>
              <Link className="lp-button lp-button-primary" to="/chatbot">Open Career Assistant</Link>
            </div>
            <AssistantPreview />
          </div>
        </section>

        <EducationShowcase />

        <section className="lp-section lp-planning" aria-labelledby="lp-planning-title">
          <div className="lp-container lp-planning-grid" data-reveal>
            <div><p className="lp-kicker">Learning Planner and Project Lab</p><h2 id="lp-planning-title">Make time to learn. Build something to show.</h2>
              <p>Plan your study week, schedule lessons and track progress. Practice with projects and keep examples of your work in your portfolio.</p>
            </div>
            <PlannerPreview />
          </div>
        </section>

        <section className="lp-section lp-final-section" aria-labelledby="lp-final-title">
          <div className="lp-container"><div className="lp-final" data-reveal>
            <div><h2 id="lp-final-title">Ready to take your next step?</h2><p>Build your profile and discover a path that fits you.</p></div>
            <Link className="lp-button lp-button-inverse" to="/signup">Get Started</Link>
          </div></div>
        </section>
      </main>
      <footer className="lp-footer">
        <div className="lp-container lp-footer-grid">
          <div><Brand /><p>Career guidance and personalized learning for students.</p></div>
          <div><h2>Platform</h2><Link to="/career-discovery">Career Discovery</Link><Link to="/roadmap">Roadmaps</Link><Link to="/chatbot">Career Assistant</Link></div>
          <div><h2>Learning</h2><Link to="/learning">Learning Hub</Link><Link to="/learning/projects">Project Lab</Link><Link to="/education-updates">Education Updates</Link></div>
          <div><h2>Company</h2><Link to="/about">About</Link><Link to="/contact">Contact</Link><Link to="/terms">Terms & Privacy</Link></div>
          <small>© {new Date().getFullYear()} Career Compass AI</small>
        </div>
      </footer>
    </div>
  );
}
