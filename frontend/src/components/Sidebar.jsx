import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  FaBars, FaBell, FaBookOpen, FaBookmark, FaCalendarAlt, FaChartLine, FaChevronLeft, FaChevronRight, FaFlask,
  FaCog, FaCompass, FaGraduationCap, FaHome, FaNewspaper, FaQuestionCircle, FaRobot, FaRoute,
  FaSearch, FaStar, FaTimes, FaUser,
} from "react-icons/fa";

const groups = [
  ["Workspace", [
    ["/dashboard", "Dashboard", FaHome, ["/welcome"]],
    ["/chatbot", "AI Career Assistant", FaRobot, ["/chat-history"]],
  ]],
  ["Career planning", [
    ["/recommendations", "Recommendations", FaStar, ["/career/", "/compare-careers", "/recommendation-loading", "/no-recommendation"]],
    ["/career-discovery", "Career Discovery", FaSearch],
    ["/saved-careers", "Saved Careers", FaBookmark],
    ["/roadmap", "Career Roadmap", FaRoute, ["/roadmap-stage"]],
  ]],
  ["Learning", [
    ["/learning", "Learning Hub", FaGraduationCap, ["/learning/item/"]],
    ["/learning-plan", "Learning Planner", FaCalendarAlt],
    ["/learning/projects", "Project Lab", FaFlask],
    ["/resources", "Learning Resources", FaBookOpen, ["/resource/"]],
    ["/skill-gap", "Skill Gap", FaChartLine],
  ]],
  ["Education", [
    ["/education-updates", "Education Updates", FaNewspaper],
    ["/universities", "Universities & Study", FaGraduationCap],
  ]],
  ["Personal", [
    ["/profile", "My Profile", FaUser, ["/profile-setup", "/assessment-summary"]],
    ["/notifications", "Notifications", FaBell],
    ["/settings", "Settings", FaCog],
    ["/help", "Help & Support", FaQuestionCircle],
  ]],
];

const detailLabels = {
  "/compare-careers": "Compare Careers",
  "/chat-history": "Chat History",
  "/roadmap-stage": "Roadmap Milestone",
  "/profile-setup": "Edit Profile",
  "/search": "Search",
};

function matchesPath(pathname, to, related = []) {
  return pathname === to || related.some((entry) => entry.endsWith("/") ? pathname.startsWith(entry) : pathname === entry);
}

export function workspaceBreadcrumb(pathname) {
  if (detailLabels[pathname]) return detailLabels[pathname];
  if (pathname.startsWith("/career/")) return "Career Details";
  if (pathname.startsWith("/resource/")) return "Learning Resource";
  if (pathname.startsWith("/learning/item/")) return "Course Details";
  return groups.flatMap(([, items]) => items).find(([to, , , related]) =>
    matchesPath(pathname, to, related))?.[1];
}

function WorkspaceNavigation({ pathname, onNavigate }) {
  return (
    <nav className="student-nav" aria-label="Student navigation">
      {groups.map(([label, items]) => (
        <section className="student-nav-group" key={label} aria-label={label}>
          <p className="student-nav-label">{label}</p>
          {items.map(([to, name, Icon, related]) => (
            <Link
              key={to}
              to={to}
              title={name}
              className={matchesPath(pathname, to, related) ? "active" : undefined}
              aria-current={pathname === to ? "page" : undefined}
              onClick={onNavigate}
            >
              <Icon aria-hidden="true" />
              <span>{name}</span>
            </Link>
          ))}
        </section>
      ))}
    </nav>
  );
}

function readCompactPreference() {
  try {
    return localStorage.getItem("careerCompassCompactNav") === "1";
  } catch {
    return false;
  }
}

export default function Sidebar() {
  const { pathname } = useLocation();
  const drawer = useRef(null);
  const drawerId = useId();
  const [open, setOpen] = useState(false);
  const [compact, setCompact] = useState(readCompactPreference);

  useEffect(() => {
    const wideViewport = window.matchMedia("(min-width: 1001px)");
    const closeOnDesktop = () => {
      if (wideViewport.matches) drawer.current?.close();
    };
    wideViewport.addEventListener("change", closeOnDesktop);
    return () => wideViewport.removeEventListener("change", closeOnDesktop);
  }, []);

  function toggleCompact() {
    const next = !compact;
    setCompact(next);
    try {
      localStorage.setItem("careerCompassCompactNav", next ? "1" : "0");
    } catch {
      // The control still works when browser storage is unavailable.
    }
  }

  function openDrawer() {
    if (!drawer.current?.open) {
      drawer.current?.showModal();
      setOpen(true);
    }
  }

  return (
    <aside className="student-sidebar" data-compact={compact}>
      <div className="student-sidebar-heading">
        <Link to="/dashboard" className="student-brand" aria-label="Career Compass AI dashboard">
          <span aria-hidden="true"><FaCompass /></span>
          <strong>Career Compass <em>AI</em></strong>
        </Link>
        <button
          type="button"
          className="student-menu-toggle"
          aria-expanded={open}
          aria-controls={drawerId}
          onClick={openDrawer}
        >
          <FaBars aria-hidden="true" /> Menu
        </button>
      </div>
      <div className="student-desktop-navigation">
        <WorkspaceNavigation pathname={pathname} />
      </div>
      <button type="button" className="student-collapse" aria-expanded={!compact}
        aria-label={compact ? "Expand navigation" : "Collapse navigation"} onClick={toggleCompact}>
        {compact ? <FaChevronRight aria-hidden="true" /> : <FaChevronLeft aria-hidden="true" />}
        <span>Collapse navigation</span>
      </button>
      <dialog
        id={drawerId}
        ref={drawer}
        className="student-menu-drawer"
        aria-label="Student menu"
        onClose={() => setOpen(false)}
        onClick={(event) => { if (event.target === event.currentTarget) drawer.current?.close(); }}
      >
        <div className="student-menu-drawer-content">
          <div className="student-menu-drawer-heading">
            <strong>Career Compass AI</strong>
            <button type="button" aria-label="Close menu" onClick={() => drawer.current?.close()}>
              <FaTimes aria-hidden="true" />
            </button>
          </div>
          <WorkspaceNavigation pathname={pathname} onNavigate={() => drawer.current?.close()} />
        </div>
      </dialog>
    </aside>
  );
}
