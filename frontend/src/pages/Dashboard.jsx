import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  FaArrowRight, FaBookmark, FaBookOpen, FaCheck, FaClipboardList, FaCompass,
  FaGraduationCap, FaRegBookmark, FaRobot, FaRoute, FaStar,
} from "react-icons/fa";
import { auth } from "../firebase/firebase";
import StudentLayout from "../layouts/StudentLayout";
import NotificationBell from "../components/NotificationBell";
import DashboardLearning from "../components/DashboardLearning";
import StudentUpdateLink from "../components/StudentUpdateLink";
import {
  dashboardCareerId, dashboardMatchMessage, deviceRoadmapProgress, firstDashboardAction, list,
  profileFieldCompletion, storedMatchScore, withDashboardRanking,
} from "../data/dashboardInsights.mjs";
import { getDashboardData, getDashboardPathways, getDashboardPlan } from "../services/dashboardService";
import {
  generateCareerRecommendations, normalizeRecommendationRanking, recommendationCalculationError,
} from "../services/recommendationService";
import { readProfilePreferences } from "../services/profileDetails";
import { saveCareer } from "../services/savedCareerService";
import { readRoadmapCompletion, ROADMAP_PROGRESS_EVENT } from "../services/roadmapProgress";
import "../styles/dashboard-page.css";

const prompts = [
  { label: "Where to start", prompt: "What should I learn first?", icon: FaCompass },
  { label: "Skill priorities", prompt: "What skills should I improve first?", icon: FaClipboardList },
  { label: "Monthly learning plan", prompt: "Build a learning plan for this month.", icon: FaRoute },
  { label: "Courses for my goal", prompt: "Recommend courses for my career goal.", icon: FaGraduationCap },
];
const scoreText = (score) => `${score.toLocaleString("en", { maximumFractionDigits: 2 })}%`;

function SectionTitle({ title, to, link }) {
  return (
    <div className="overview-section-title">
      <h2>{title}</h2>
      {to && <Link className="overview-text-link" to={to}>{link} <FaArrowRight aria-hidden="true" /></Link>}
    </div>
  );
}

function Labels({ values, limit = 5, weak = false }) {
  return <div className={`cc-chip-list${weak ? " weak" : ""}`}>
    {list(values).slice(0, limit).map((value) => <span key={value}>{value}</span>)}
  </div>;
}

function Metric({ label, value, detail, icon: Icon, to, progress }) {
  return (
    <Link to={to} className="cc-card overview-metric">
      <div className="overview-metric-title"><Icon aria-hidden="true" /><span>{label}</span></div>
      <strong>{value}</strong>
      {progress != null && <progress className="overview-progress" max={100} value={progress} aria-label={label} />}
      <small>{detail}</small>
    </Link>
  );
}

function CareerMatch({ match, matchStatus, pathway, pathwaysLoading, saved, saving, onSave, generating, onGenerate, reloading, onReload }) {
  if (!match) {
    const matches = dashboardMatchMessage(matchStatus, null);
    const pathways = matchStatus.state === "study_pathways";
    const canGenerate = matchStatus.state === "awaiting_calculation";
    return (
      <section className="cc-card overview-feature" aria-busy={generating || pathwaysLoading || reloading}>
        <SectionTitle title={pathways ? "Your next study pathway" : "Career recommendations"} />
        {pathway ? (
          <>
            <span className="overview-category">Study pathway</span>
            <h3>{pathway.title}</h3>
            <p>{pathway.description}</p>
            {pathway.why?.[0] && <p className="overview-evidence">{pathway.why[0]}</p>}
            <Link className="cc-btn" to="/recommendations">Explore the study stages <FaArrowRight aria-hidden="true" /></Link>
          </>
        ) : pathwaysLoading ? <p role="status">Finding study pathways…</p> : (
          <>
            <h3>{matches.value}</h3>
            <p>{matches.detail}</p>
            {matches.missingInputs.length > 0 && <p>Adding {matches.missingInputs.join(", ")} gives the ranking more evidence.</p>}
            <div className="cc-actions">
              {canGenerate && <button className="cc-btn" type="button" onClick={onGenerate} disabled={generating || reloading}>
                {generating ? "Calculating…" : "Calculate career matches"}
              </button>}
              {matchStatus.state === "unavailable" && <button className="cc-btn" type="button" onClick={onReload} disabled={reloading}>
                {reloading ? "Loading…" : "Retry loading matches"}
              </button>}
              {(matchStatus.state === "profile_required" || matches.missingInputs.length > 0) && (
                <Link className={canGenerate ? "cc-btn secondary" : "cc-btn"} to="/profile-setup">Update profile</Link>
              )}
              {pathways && <Link className="cc-btn" to="/recommendations">See pathway options</Link>}
              {matchStatus.state === "catalog_empty" && <Link className="cc-btn secondary" to="/career-discovery">Explore study options</Link>}
            </div>
          </>
        )}
      </section>
    );
  }

  const id = dashboardCareerId(match);
  const strengths = [...new Set([...list(match.matched_subjects), ...list(match.matched_skills), ...list(match.matched_interests)])];
  const gaps = list(match.missing_skills);
  const score = storedMatchScore(match);
  const generated = matchStatus.generated_at ? new Date(matchStatus.generated_at) : null;
  const generatedDate = generated && Number.isFinite(generated.getTime())
    ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(generated)
    : "";
  return (
    <section className="cc-card overview-feature overview-best">
      <SectionTitle title="Best career match" to="/recommendations" link="All matches" />
      <div className="overview-best-header">
        <div><span className="overview-category">{match.field}</span><h3>{match.title}</h3></div>
        {score !== null && <div className="overview-score"><strong>{scoreText(score)}</strong><span>Match score</span></div>}
      </div>
      <p className="overview-evidence">{match.explanation || match.overview || "Open career details to review the recorded requirements."}</p>
      {generatedDate && <p className="overview-muted">Calculated <time dateTime={matchStatus.generated_at}>{generatedDate}</time>.</p>}
      {(strengths.length > 0 || gaps.length > 0) && (
        <div className="overview-evidence-grid">
          {strengths.length > 0 && <div><h4>Profile matches</h4><Labels values={strengths} /></div>}
          {gaps.length > 0 && <div><h4>Skills to review</h4><Labels values={gaps} limit={4} weak /></div>}
        </div>
      )}
      <div className="cc-actions">
        <Link className="cc-btn" to={`/career/${id}`}>View details <FaArrowRight aria-hidden="true" /></Link>
        <Link className="cc-btn secondary" to={`/compare-careers?careerId=${encodeURIComponent(id)}`}>Compare</Link>
        <button className="cc-btn secondary" type="button" onClick={onGenerate} disabled={generating || reloading}>
          {generating ? "Recalculating…" : "Recalculate matches"}
        </button>
        {saved ? <Link className="cc-btn secondary" to="/saved-careers"><FaCheck aria-hidden="true" /> Saved</Link>
          : <button className="cc-btn secondary" type="button" onClick={() => onSave(id)} disabled={saving}><FaRegBookmark aria-hidden="true" /> {saving ? "Saving…" : "Save career"}</button>}
      </div>
    </section>
  );
}

function AssistantCard() {
  return (
    <section className="cc-card overview-assistant">
      <div className="overview-assistant-heading">
        <span className="overview-assistant-icon" aria-hidden="true"><FaRobot /></span>
        <h2>AI Learning Assistant</h2>
      </div>
      <p>Find a course for your career goal, work on a skill gap, or plan what to learn this month.</p>
      <div className="overview-prompts">
        {prompts.map(({ label, prompt, icon: Icon }) => (
          <Link to="/chatbot" state={{ prompt }} key={label}><Icon aria-hidden="true" />{label}<FaArrowRight aria-hidden="true" className="prompt-arrow" /></Link>
        ))}
      </div>
      <Link className="cc-btn" to="/chatbot">Open AI Assistant <FaArrowRight aria-hidden="true" /></Link>
    </section>
  );
}

function CareerOverview({ recommendations }) {
  if (recommendations.length < 2) return null;
  return (
    <section className="cc-card">
      <SectionTitle title="Career matches" to="/career-discovery" link="Explore more" />
      <ol className="overview-career-list">
        {recommendations.slice(0, 4).map((row) => {
          const id = dashboardCareerId(row);
          const score = storedMatchScore(row);
          return (
            <li key={id}>
              <div><Link to={`/career/${id}`}>{row.title}</Link>{row.field && <small>{row.field}</small>}</div>
              {score !== null && <span>{scoreText(score)}</span>}
              {score !== null && <progress aria-label={`${row.title} match score`} className="overview-progress" max={100} value={score} />}
              {row.overview && <p>{row.overview}</p>}
              <Labels values={row.required_skills} limit={3} />
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function LearningOverview({ resources, unavailable, loading, url }) {
  return (
    <section className="cc-card">
      <SectionTitle title="Learning resources" to={url} link="Open resources" />
      {resources.length ? (
        <ul className="overview-resource-list">
          {resources.slice(0, 3).map((resource) => (
            <li key={resource.url}>
              <FaBookOpen aria-hidden="true" />
              <div><StudentUpdateLink url={resource.url}>{resource.title}</StudentUpdateLink><small>{[resource.skill, resource.resource_type].filter(Boolean).join(" · ")}</small></div>
            </li>
          ))}
        </ul>
      ) : <p className="overview-muted">{loading ? "Finding resources…" : unavailable ? "Resources could not be loaded." : "Open Learning Resources to find materials for your next step."}</p>}
    </section>
  );
}

function Dashboard() {
  const [version, refresh] = useState(0);
  const [base, setBase] = useState(null);
  const [detail, setDetail] = useState(null);
  const [paths, setPaths] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [checked, setChecked] = useState([]);
  const uid = auth.currentUser?.uid;
  const plannedCareerId = base?.plannedCareerId || "";

  useEffect(() => {
    let active = true;
    setReloading(true);
    setLoadError(false);
    getDashboardData().then((data) => { if (active) setBase(data); })
      .catch(() => { if (active) setLoadError(true); })
      .finally(() => { if (active) setReloading(false); });
    return () => { active = false; };
  }, [uid, version]);

  useEffect(() => {
    if (!base?.schoolPathways) return;
    let active = true;
    getDashboardPathways().then((data) => { if (active) setPaths({ owner: base, data }); })
      .catch(() => { if (active) setPaths({ owner: base, data: null }); });
    return () => { active = false; };
  }, [base]);

  useEffect(() => {
    if (!plannedCareerId) return;
    let active = true;
    getDashboardPlan(plannedCareerId).then((data) => {
      if (active) setDetail({ careerId: plannedCareerId, data });
    });
    function readProgress() {
      setChecked(readRoadmapCompletion(uid, plannedCareerId));
    }
    readProgress();
    window.addEventListener(ROADMAP_PROGRESS_EVENT, readProgress);
    window.addEventListener("storage", readProgress);
    return () => {
      active = false;
      window.removeEventListener(ROADMAP_PROGRESS_EVENT, readProgress);
      window.removeEventListener("storage", readProgress);
    };
  }, [uid, plannedCareerId]);

  async function generateMatches() {
    setGenerating(true);
    setActionError("");
    setActionNotice("");
    try {
      const result = normalizeRecommendationRanking(await generateCareerRecommendations());
      setBase((current) => withDashboardRanking(current, result));
      if (result.recommendations.length > 0) setActionNotice("Career matches updated.");
    } catch (failure) {
      setActionError(recommendationCalculationError(failure));
    } finally {
      setGenerating(false);
    }
  }

  async function saveMatch(id) {
    setSaving(true);
    setActionError("");
    try {
      await saveCareer(id);
      setBase((current) => ({ ...current, savedCareers: [...(current.savedCareers || []), { career_id: id }] }));
    } catch {
      setActionError("This career could not be saved. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  if (!base) return (
    <StudentLayout className="overview-dashboard">
      <header className="cc-page-header"><div><h1>Dashboard</h1></div></header>
      {loadError
        ? <section className="cc-error" role="alert"><h2>Dashboard could not load</h2><p>Check your connection and try again.</p><button className="cc-btn" type="button" onClick={() => refresh((current) => current + 1)}>Try again</button></section>
        : <p className="cc-status" role="status">Loading your career workspace…</p>}
    </StudentLayout>
  );

  const { profile, profileUnavailable, bestMatch, matchStatus, plannedMatch, schoolPathways, recommendations, savedCareers } = base;
  const plan = detail?.careerId === plannedCareerId ? detail.data : null;
  const pathways = paths?.owner === base ? paths.data : null;
  const pathway = pathways?.primary_paths?.[0];
  const matchMetric = dashboardMatchMessage(matchStatus, bestMatch, generating);
  const profileCompletion = profileUnavailable ? null : profileFieldCompletion(profile);
  const progress = deviceRoadmapProgress(plan?.stages || [], checked);
  const requiredSkills = plan?.requiredSkills?.length ? plan.requiredSkills : list(plannedMatch?.required_skills);
  const missingSkills = plan && !plan.resourcesUnavailable ? plan.missingSkills : list(plannedMatch?.missing_skills);
  const skillCoverage = requiredSkills.length && (plan && !plan.resourcesUnavailable || plannedMatch)
    ? `${Math.max(0, requiredSkills.length - missingSkills.length)}/${requiredSkills.length}`
    : "No skill analysis";
  const action = firstDashboardAction(profile, {
    schoolPathways, plannedCareerId, missingSkills, nextStage: progress.next,
  });
  const user = auth.currentUser;
  const name = user?.displayName?.trim().split(/\s+/)[0] || "Student";
  const education = readProfilePreferences(profile?.study_preference).education_stream;
  const resUrl = plannedCareerId ? `/resources?careerId=${encodeURIComponent(plannedCareerId)}` : "/resources";
  const roadmapUrl = plannedCareerId ? `/roadmap?careerId=${encodeURIComponent(plannedCareerId)}` : "/roadmap";
  const planTitle = plan?.career?.title || plannedMatch?.title;
  const distinctPlan = planTitle && plannedCareerId !== dashboardCareerId(bestMatch);
  const skillsDetail = skillCoverage === "No skill analysis"
    ? `${list(profile?.skills).length} skills listed in your profile`
    : planTitle ? `Recorded for ${planTitle}` : "Requirements found in your profile";
  const roadmapDetail = progress.percentage !== null
    ? `${progress.completed} of ${plan.stages.length} stages checked on this device`
    : plannedCareerId && !plan ? "Loading available milestones…" : "Open your plan to see available milestones";

  return (
    <StudentLayout className="overview-dashboard">
      <div className="overview-content">
        <header className="overview-welcome">
          <div>
            <h1>Welcome back, {name}</h1>
            <p>{profileUnavailable ? "Your saved profile could not be loaded." : profile ? [profile.academic_level, profile.class_degree, education, profile.country].filter(Boolean).join(" · ") || "Your career workspace" : "Set up your profile to find careers and study options that fit."}</p>
          </div>
          <div className="overview-account"><NotificationBell /><Link className="overview-avatar" to="/profile" aria-label="My profile">{name.slice(0, 1).toUpperCase()}</Link></div>
        </header>

        {actionError && <p className="cc-status" role="alert">{actionError}</p>}
        {actionNotice && <p className="cc-status" role="status">{actionNotice}</p>}
        {loadError && <p className="cc-status" role="alert">Dashboard data could not be refreshed.</p>}

        <section className="overview-metrics" aria-label="Your career overview">
          <Metric label="Best match score" {...matchMetric} icon={FaStar} />
          <Metric label="Profile completion" value={profileCompletion === null ? "Unavailable" : `${profileCompletion}%`} progress={profileCompletion} detail="Saved profile fields" icon={FaClipboardList} to="/profile" />
          <Metric label="Skill coverage" value={skillCoverage} detail={skillsDetail} icon={FaGraduationCap} to="/skill-gap" />
          <Metric label="Roadmap progress" value={progress.percentage === null ? "No milestones" : `${progress.percentage}%`}
            progress={progress.percentage} detail={roadmapDetail} icon={FaRoute} to={roadmapUrl} />
        </section>

        <DashboardLearning key={uid} />

        <div className="overview-columns">
          <div className="overview-stack">
            <CareerMatch match={bestMatch} matchStatus={matchStatus} pathway={pathway}
              pathwaysLoading={schoolPathways && paths?.owner !== base}
              saved={Boolean(savedCareers?.some((item) => item.career_id === dashboardCareerId(bestMatch)))}
              saving={saving} onSave={saveMatch} generating={generating} onGenerate={generateMatches}
              reloading={reloading} onReload={() => refresh((current) => current + 1)} />
            <CareerOverview recommendations={recommendations} />
            <LearningOverview resources={plan?.resources || []} unavailable={plan?.resourcesUnavailable}
              loading={Boolean(plannedCareerId && !plan)} url={resUrl} />
          </div>
          <div className="overview-stack">
            <AssistantCard />
            <section className="cc-card overview-next">
              <SectionTitle title="Next step" />
              {distinctPlan && <p className="overview-muted">Your active plan is {planTitle}.</p>}
              <h3>{action.title}</h3>
              <p>{action.copy}</p>
              <Link className="overview-text-link" to={action.to}>Take this step <FaArrowRight aria-hidden="true" /></Link>
            </section>
            <section className="cc-card overview-skills">
              <SectionTitle title="Skill development" to="/skill-gap" link="Review gaps" />
              {list(profile?.skills).length > 0 ? <Labels values={profile.skills} limit={6} /> : <p className="overview-muted">Add the skills you already use in your profile.</p>}
              {missingSkills.length > 0 && <><h3>Skills to build for your plan</h3><Labels values={missingSkills} limit={6} weak /></>}
            </section>
            <section className="cc-card overview-activity">
              <SectionTitle title="Workspace activity" to="/saved-careers" link="Your shortlist" />
              {savedCareers?.length ? (
                <p><FaBookmark aria-hidden="true" /> {savedCareers.length} {savedCareers.length === 1 ? "career" : "careers"} saved</p>
              ) : <p className="overview-muted">{savedCareers === null ? "Your shortlist could not be loaded." : "Your shortlist is empty. Save a career to revisit it here."}</p>}
              {progress.completed > 0 && <p><FaCheck aria-hidden="true" /> {progress.completed} roadmap {progress.completed === 1 ? "stage" : "stages"} checked on this device</p>}
            </section>
          </div>
        </div>
      </div>
    </StudentLayout>
  );
}

export default Dashboard;
