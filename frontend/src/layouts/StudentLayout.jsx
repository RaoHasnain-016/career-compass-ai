import { Link, useLocation } from "react-router-dom";
import Sidebar, { workspaceBreadcrumb } from "../components/Sidebar";
import "../styles/student-layout.css";

export default function StudentLayout({ children, className = "" }) {
  const { pathname } = useLocation();
  const page = workspaceBreadcrumb(pathname);

  return (
    <div className="student-shell">
      <a className="student-skip-link" href="#student-content">Skip to content</a>
      <Sidebar />
      <main id="student-content" className={`student-main ${className}`} tabIndex={-1}>
        {page && pathname !== "/dashboard" && (
          <nav className="student-breadcrumb" aria-label="Breadcrumb">
            <Link to="/dashboard">Workspace</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{page}</span>
          </nav>
        )}
        {children}
      </main>
    </div>
  );
}
