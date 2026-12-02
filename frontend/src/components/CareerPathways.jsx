import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  FaArrowRight,
  FaChevronDown,
  FaCodeBranch,
  FaCompass,
  FaExternalLinkAlt,
  FaGraduationCap,
  FaLightbulb,
} from "react-icons/fa";
import { get } from "../services/api";
import "../styles/career-pathways.css";

const stageLabels = {
  school: "Matric / Secondary school",
  senior_secondary: "Intermediate / Senior secondary",
  diploma: "Diploma / Vocational study",
  undergraduate: "Bachelor’s / Undergraduate",
  postgraduate: "Postgraduate",
  exploring: "Exploring education options",
  current: "Current stage",
  preparation: "Preparation",
  employment: "Career entry",
  career: "Career entry",
  occupational: "Career entry",
};

function stageLabel(stage) {
  return stageLabels[stage] || String(stage || "").replaceAll("_", " ").replaceAll("-", " ");
}

function educationSystem(country) {
  if (!country || country.toLowerCase() === "global") return "General guidance";
  if (/^[a-z]{2}$/i.test(country)) {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(country.toUpperCase());
  }
  return country;
}

function PathwayFacts({ title, items, variant = "" }) {
  if (!items?.length) return null;
  return (
    <div className={`pathway-facts ${variant}`}>
      <strong>{title}</strong>
      <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>
    </div>
  );
}

function PathwaySources({ sources }) {
  if (!sources?.length) return null;
  return (
    <details className="pathway-sources">
      <summary>Pathway sources</summary>
      <ul>
        {sources.map((source) => (
          <li key={`${source.url}:${source.title}`}>
            <a href={source.url} target="_blank" rel="noreferrer">
              {source.title} <FaExternalLinkAlt aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

function StageDetails({ node, pathwayId }) {
  const resourceQuery = new URLSearchParams({ pathwayId, stageId: node.id });
  return (
    <div className="pathway-stage-detail">
      {node.detail && <p>{node.detail}</p>}
      <PathwayFacts title="Subjects to explore" items={node.subjects} />
      <PathwayFacts title="Build these skills" items={node.skills} variant="pathway-skill-list" />
      <PathwayFacts title="Requirements to check" items={node.requirements} />
      <PathwayFacts title="Can lead to" items={node.outcomes} variant="pathway-outcome-list" />
      {node.resource_topics?.length > 0 && (
        <Link className="pathway-stage-resources" to={`/resources?${resourceQuery}`}>
          Find videos and articles <FaArrowRight aria-hidden="true" />
        </Link>
      )}
      <PathwaySources sources={node.sources} />
      {node.branches?.length > 0 && (
        <div className="pathway-branches">
          <p><FaCodeBranch aria-hidden="true" /> Branches after this stage</p>
          <ul>
            {node.branches.map((branch, index) => (
              <li key={branch.id}>
                <details className="pathway-branch" open={index === 0}>
                  <summary>
                    <span>
                      {branch.stage && <small>{stageLabel(branch.stage)}</small>}
                      <strong>{branch.title}</strong>
                    </span>
                    <FaChevronDown aria-hidden="true" />
                  </summary>
                  <StageDetails node={branch} pathwayId={pathwayId} />
                </details>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function PathwayTimeline({ plan: { id, stages } }) {
  return (
    <ol className="pathway-timeline" aria-label="Steps in this pathway">
      {stages.map((node) => (
        <li key={node.id} className="pathway-timeline-step">
          <span className="pathway-step-icon" aria-hidden="true"><FaGraduationCap /></span>
          <div className="pathway-timeline-content">
            {node.stage && <small>{stageLabel(node.stage)}</small>}
            <h4>{node.title}</h4>
            <StageDetails node={node} pathwayId={id} />
          </div>
        </li>
      ))}
    </ol>
  );
}

function PathwayChoices({ paths, selectedId, onSelect, alternative = false, ranked = false }) {
  return (
    <ul className="pathway-choice-list">
      {paths.map((path, index) => (
        <li key={path.id}>
          <button type="button" aria-pressed={selectedId === path.id} onClick={() => onSelect(path.id)}>
            {alternative ? <FaLightbulb aria-hidden="true" /> : <FaCompass aria-hidden="true" />}
            <span>
              {ranked && index === 0 && <small>Top profile match</small>}
              <strong>{path.title}</strong>
            </span>
            <FaArrowRight aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function PathwayExplorer({ data }) {
  const { primary_paths: primary, alternatives, status } = data;
  const alternativeList = alternatives.filter((item) => item.plan);
  const [selectedId, setSelectedId] = useState(primary[0]?.id || alternativeList[0]?.id);
  const headingRef = useRef(null);
  const alternative = alternativeList.find((item) => item.id === selectedId);
  const plan = alternative?.plan || primary.find((item) => item.id === selectedId) || primary[0];

  function selectPath(id) {
    setSelectedId(id);
    requestAnimationFrame(() => headingRef.current?.focus());
  }

  return (
    <div className="pathway-explorer">
      <aside aria-label="Choose a pathway" className="pathway-picker">
        {primary.length > 0 && (
          <div>
            <h3>{status === "ready" ? "Recommended starting points" : "Starting points"}</h3>
            <PathwayChoices paths={primary} selectedId={selectedId} onSelect={selectPath} ranked={status === "ready"} />
          </div>
        )}
        {alternativeList.length > 0 && (
          <details className="pathway-alternative-menu" open>
            <summary><FaLightbulb aria-hidden="true" /><strong>Paths with extra preparation</strong><FaChevronDown aria-hidden="true" /></summary>
            <PathwayChoices paths={alternativeList} selectedId={selectedId} onSelect={selectPath} alternative />
          </details>
        )}
      </aside>
      {plan && (
        <article className="pathway-plan" aria-labelledby="pathway-plan-title">
          <header className="pathway-plan-header">
            {alternative && <span className="pathway-condition-label">Conditional pathway</span>}
            <h3 id="pathway-plan-title" ref={headingRef} tabIndex={-1}>{plan.title}</h3>
            {(alternative?.description || plan.description) && <p>{alternative?.description || plan.description}</p>}
            {alternative ? (
              <div className="pathway-condition">
                <PathwayFacts title="What you would need to change or verify" items={alternative.requirements} />
              </div>
            ) : (
              <PathwayFacts title="Why this fits your profile" items={plan.why} variant="pathway-fit-list" />
            )}
          </header>
          <PathwayTimeline key={selectedId} plan={plan} />
        </article>
      )}
    </div>
  );
}

export default function CareerPathways() {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    let active = true;
    get("/recommendations/pathways").then((data) => {
      if (active) setResult({ attempt, data });
    }).catch((error) => {
      if (active) setResult({ attempt, error: error.status || "unavailable" });
    });
    return () => { active = false; };
  }, [attempt]);

  const loading = result?.attempt !== attempt;
  const error = loading ? null : result.error;
  const data = loading ? null : result.data;
  const hasPaths = data?.primary_paths?.length || data?.alternatives?.some((item) => item.plan);
  const modelUnavailable = data?.status === "limited_evidence" && data.ranking_source === "unavailable";

  return (
    <section className="pathway-section" aria-labelledby="pathway-section-title" aria-busy={loading}>
      <header className="pathway-section-heading">
        <div>
          <h2 id="pathway-section-title">Your study and career pathways</h2>
          <p>See what to study next, the skills to practice, and the careers each branch can lead to.</p>
        </div>
        {data?.education_stage && data.status !== "profile_needed" && (
          <dl className="pathway-profile" aria-label="Profile used for pathways">
            <div><dt>Current stage</dt><dd>{stageLabel(data.education_stage)}</dd></div>
            <div><dt>Education system</dt><dd>{educationSystem(data.country)}</dd></div>
          </dl>
        )}
      </header>

      {loading && <p className="pathway-state" role="status">Analyzing pathways for your profile…</p>}
      {error && (
        <div className="pathway-state" role="alert">
          <p>{error === 401 || error === 403 ? "Sign in with a student account to see your pathways." : "Your pathway plan could not be loaded."}</p>
          {error === 401 || error === 403 ? <Link to="/login">Sign in</Link> : <button type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button>}
        </div>
      )}
      {data?.status === "profile_needed" && (
        <div className="pathway-state">
          <p>Add your education stage, subjects, skills, and interests to get personalized pathways.</p>
          <Link to="/profile-setup">Complete profile <FaArrowRight aria-hidden="true" /></Link>
        </div>
      )}
      {data?.status === "limited_evidence" && (
        <div className="pathway-state pathway-evidence-note">
          {modelUnavailable ? (
            <p>The ranking model is temporarily unavailable. You can still browse options for your education stage.</p>
          ) : (
            <>
              <p>{hasPaths ? "The available information supports these starting points. Add more profile details to improve the ranking." : "There isn’t enough information to recommend a pathway for this profile yet."}</p>
              <Link to="/profile-setup">Update profile <FaArrowRight aria-hidden="true" /></Link>
            </>
          )}
        </div>
      )}
      {Boolean(hasPaths) && <PathwayExplorer data={data} />}
      <footer className="pathway-section-footer">
        <Link to={modelUnavailable ? "/career-discovery" : "/career-discovery?view=matches"}>
          Explore more study and career options <FaArrowRight aria-hidden="true" />
        </Link>
        {Boolean(hasPaths) && <p>Confirm local admissions and subject requirements before applying.</p>}
      </footer>
    </section>
  );
}
