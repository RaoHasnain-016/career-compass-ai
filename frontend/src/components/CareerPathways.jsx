import { useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { auth } from "../firebase/firebase";
import { get } from "../services/api";
import PathwayExplorer from "./PathwayExplorer";
import "../styles/career-pathways.css";

function educationSystem(country) {
  if (!country || country.toLowerCase() === "global") return "General guidance";
  if (/^[a-z]{2}$/i.test(country)) return new Intl.DisplayNames(["en"], { type: "region" }).of(country.toUpperCase());
  return country;
}

export default function CareerPathways({ profile, revision = 0, roadmapView = false }) {
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const request = `${revision}:${attempt}`;
  const initialPath = params.get("pathwayId");
  const initialStage = params.get("stageId");
  const initialBranch = params.get("branch");

  useEffect(() => {
    const controller = new AbortController();
    get("/recommendations/pathways", { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setResult({ request, data });
    }).catch((error) => {
      if (!controller.signal.aborted) setResult((previous) => ({ request, data: previous?.data, error: error.status || "unavailable" }));
    });
    return () => controller.abort();
  }, [request]);

  const loading = result?.request !== request;
  const data = result?.data;
  const error = !loading && result?.error;
  const hasPaths = Boolean(data?.primary_paths?.length || data?.alternatives?.some((item) => item.plan));
  const modelUnavailable = data?.status === "limited_evidence" && data.ranking_source === "unavailable";
  const qualification = [profile?.class_degree, profile?.academic_level].filter(Boolean).filter((value, index, values) => values.indexOf(value) === index).join(" · ");
  const uid = auth.currentUser?.uid;
  const scope = uid ? [uid, data?.education_stage, data?.country].join(":") : "";
  const sectionTitle = hasPaths ? "Study & Career Pathways" : "Explore Your Future Pathways";
  useEffect(() => {
    if (hasPaths && hash === "#pathway-explorer") {
      const frame = requestAnimationFrame(() => document.getElementById("pathway-explorer")?.scrollIntoView());
      return () => cancelAnimationFrame(frame);
    }
  }, [hash, hasPaths, initialPath, initialStage]);

  return (
    <section className="pathway-section" aria-labelledby="pathway-section-title" aria-busy={loading}>
      <header className="pw-section-heading">
        <div><h2 id="pathway-section-title">{sectionTitle}</h2>
          <p>Review your study options, compare their requirements, and explore what each route can lead to.</p>
        </div>
        {data?.country && <span className="pw-badge regional">{educationSystem(data.country)}</span>}
      </header>
      {loading && <p className="pw-status" role="status">{hasPaths ? "Refreshing your pathways…" : "Analyzing pathways for your profile…"}</p>}
      {error && <div className="pw-status pw-error" role="alert">
        <p>{error === 401 || error === 403 ? "Sign in with an active student account to see your pathways."
          : hasPaths ? "Your pathways could not refresh. The previous routes are still available." : "Your pathways could not load."}</p>
        {error === 401 || error === 403 ? <Link className="cc-btn secondary" to="/login">Sign in</Link>
          : <button className="cc-btn secondary" type="button" onClick={() => setAttempt((value) => value + 1)}>Retry pathways</button>}
      </div>}
      {!loading && data?.status === "profile_needed" && <div className="pw-status">
        <p>Add your education stage, subjects, skills, and interests for personalized study paths.</p>
        <Link className="cc-btn secondary" to="/profile-setup?step=academic">Complete your profile</Link>
      </div>}
      {!loading && data?.status === "limited_evidence" && <div className="pw-status">
        <p>{modelUnavailable ? "The trained ranking is unavailable. Career Discovery can still show options for your education stage."
          : "Your profile has limited evidence for personalized pathways."}</p>
        <Link className="cc-btn secondary" to={modelUnavailable ? "/career-discovery" : "/profile-setup"}>{modelUnavailable ? "Browse Career Discovery" : "Review Profile"}</Link>
      </div>}
      {!loading && !error && data?.status === "ready" && !hasPaths && <p className="pw-status">No pathways are available for this profile yet.</p>}
      {data?.analysis?.clarification_suggested && <div className="pw-status">
        <p>{data.analysis.summary}</p>
        <Link className="cc-btn secondary" to="/career-assessment">Clarify career interests</Link>
      </div>}
      {hasPaths && data?.analysis?.country_verification_required && <p className="pw-status">These are general study options. Confirm local entry requirements with your institution.</p>}
      {hasPaths && <PathwayExplorer key={JSON.stringify([scope, initialPath, initialStage, initialBranch])}
        data={data} scope={scope} qualification={qualification} initialPath={initialPath}
        initialStage={initialStage} initialBranch={initialBranch} roadmapView={roadmapView} />}
    </section>
  );
}
