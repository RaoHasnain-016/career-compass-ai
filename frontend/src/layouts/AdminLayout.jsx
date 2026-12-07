import { NavLink, useNavigate } from "react-router-dom";
import { logout } from "../services/authService";
import "../styles/student-layout.css";
import "../styles/admin-workspace.css";

const adminLinks = [
  ["/admin", "Overview"],
  ["/admin/users", "Users"],
  ["/admin/careers", "Careers"],
  ["/admin/roadmaps", "Roadmaps"],
  ["/admin/resources", "Resources"],
  ["/admin/learning", "Learning content"],
  ["/admin/education", "Education updates"],
  ["/admin/delivery", "Notification delivery"],
  ["/admin/reports", "Reports"],
  ["/dashboard", "Student workspace"],
];

export default function AdminLayout({ children }) {
  const navigate = useNavigate();
  async function handleLogout() {
    await logout();
    navigate("/login", { replace: true });
  }
  return (
    <div className="admin-workspace">
      <a className="student-skip-link" href="#admin-content">Skip to content</a>
      <aside className="admin-nav-panel">
        <NavLink className="admin-brand" to="/admin" end>Career Compass AI</NavLink>
        <nav aria-label="Admin navigation">
          {adminLinks.map(([to, name]) => <NavLink key={to} to={to} end>{name}</NavLink>)}
        </nav>
        <button className="cc-btn secondary admin-logout" type="button" onClick={handleLogout}>Sign out</button>
      </aside>
      <main className="admin-content" id="admin-content" tabIndex={-1}>{children}</main>
    </div>
  );
}
