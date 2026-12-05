import { Link } from "react-router-dom";
import { PageRecovery } from "../components/AppState";

export default function SplashLoading() {
  return <PageRecovery title="Career Compass AI" detail="Open your workspace to continue.">
    <Link className="btn" to="/dashboard">Open workspace</Link>
    <Link className="app-state-link" to="/">Home</Link>
  </PageRecovery>;
}
