import { Link } from "react-router-dom";
import { PageRecovery } from "../components/AppState";

export default function NotFound() {
  return <PageRecovery title="Page not found" detail="Check the address or choose where you’d like to go.">
    <Link className="btn" to="/">Go home</Link>
    <Link className="app-state-link" to="/dashboard">Open workspace</Link>
  </PageRecovery>;
}
