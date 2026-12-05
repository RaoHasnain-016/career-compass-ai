import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { signOut } from "firebase/auth";
import { FaCog, FaSearch, FaSignOutAlt, FaUser } from "react-icons/fa";
import Sidebar, { workspaceBreadcrumb } from "../components/Sidebar";
import NotificationBell from "../components/NotificationBell";
import { auth } from "../firebase/firebase";
import "../styles/student-layout.css";

function AccountMenu() {
  const navigate = useNavigate();
  const menu = useRef(null);
  const trigger = useRef(null);
  const menuId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const name = auth.currentUser?.displayName?.trim() || "Student";

  useEffect(() => {
    function dismiss(event) {
      if (menu.current?.open && !menu.current.contains(event.target)) menu.current.open = false;
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);

  async function leave() {
    setPending(true);
    setError(false);
    try {
      await signOut(auth);
      navigate("/login", { replace: true });
    } catch {
      setError(true);
      setPending(false);
    }
  }

  function close() {
    if (menu.current) menu.current.open = false;
  }

  return <details className="student-account-menu" ref={menu}
    onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close(); }}
    onKeyDown={(event) => { if (event.key === "Escape" && menu.current?.open) { close(); trigger.current?.focus(); } }}>
    <summary ref={trigger} aria-label="Account menu" aria-controls={menuId}><span aria-hidden="true">{Array.from(name)[0].toUpperCase()}</span></summary>
    <div className="student-account-panel" id={menuId}>
      <strong>{name}</strong>
      <Link to="/profile" onClick={close}><FaUser aria-hidden="true" /> My profile</Link>
      <Link to="/settings" onClick={close}><FaCog aria-hidden="true" /> Settings</Link>
      <button type="button" onClick={leave} disabled={pending}><FaSignOutAlt aria-hidden="true" /> {pending ? "Signing out…" : "Sign out"}</button>
      {error && <p role="alert">Sign-out could not finish. Try again.</p>}
    </div>
  </details>;
}

export default function StudentLayout({ children, className = "" }) {
  const { pathname } = useLocation();
  const page = workspaceBreadcrumb(pathname);

  return (
    <div className="student-shell">
      <a className="student-skip-link" href="#student-content">Skip to content</a>
      <Sidebar />
      <main id="student-content" className={`student-main ${className}`} tabIndex={-1}>
        <header className="student-workspace-bar">
          {page && <nav className="student-breadcrumb" aria-label="Breadcrumb">
            {pathname !== "/dashboard" && <><Link to="/dashboard">Workspace</Link><span aria-hidden="true">/</span></>}
            <span aria-current="page">{page}</span>
          </nav>}
          <div className="student-workspace-tools">
            {pathname !== "/search" && <Link className="student-workspace-search" to="/search" aria-label="Search workspace"><FaSearch aria-hidden="true" /> <span>Search workspace</span></Link>}
            {pathname !== "/notifications" && <NotificationBell />}
            <AccountMenu />
          </div>
        </header>
        {children}
      </main>
    </div>
  );
}
