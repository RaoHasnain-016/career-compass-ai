import { Component } from "react";
import { Link, useLocation } from "react-router-dom";

export function PageLoading({ label = "Loading page…" }) {
  return <div className="app-state" role="status">
    <div className="app-state-card"><span className="app-state-spinner" aria-hidden="true" /><p>{label}</p></div>
  </div>;
}

export function PageRecovery({ title, detail, children }) {
  return <main className="app-state">
    <section className="app-state-card" aria-labelledby="app-state-title">
      <h1 id="app-state-title">{title}</h1>
      <p>{detail}</p>
      <div className="app-state-actions">{children}</div>
    </section>
  </main>;
}

class PageErrorBoundary extends Component {
  state = { failed: false, route: this.props.route };

  static getDerivedStateFromProps({ route }, previous) {
    return route !== previous.route ? { failed: false, route } : null;
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    // An open tab can still reference an obsolete lazy chunk after a rebuild.
    const failedModuleLoad = /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|unable to preload css/i;
    if (!failedModuleLoad.test(String(error?.message ?? error ?? ""))) return;
    try {
      const { route } = this.props;
      const key = `careerCompassRouteReload:${route.split("?")[0]}`;
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, "1");
      window.location.reload();
    } catch {
      // The recovery screen still works when browser storage is unavailable.
    }
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <PageRecovery title="This page could not open" detail="Reload to try again or return to the homepage.">
      <button className="btn" type="button" onClick={() => window.location.reload()}>Reload page</button>
      <Link className="app-state-link" to="/">Return to homepage</Link>
    </PageRecovery>;
  }
}

export default function RouteBoundary({ children }) {
  const { pathname, search } = useLocation();
  return <PageErrorBoundary route={pathname + search}>{children}</PageErrorBoundary>;
}
