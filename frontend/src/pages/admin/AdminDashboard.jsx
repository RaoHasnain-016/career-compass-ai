import { Link } from "react-router-dom";
import { FaBookOpen, FaBriefcase, FaGoogle, FaGraduationCap, FaRoute, FaUsers } from "react-icons/fa";
import { readAdminSummary } from "../../services/adminService";
import { AdminDataState, AdminPage, AdminTable, useAdminData } from "./AdminData";

const number = (value) => Number.isFinite(Number(value)) ? Number(value).toLocaleString() : "—";
const percent = (value, total) => total ? Math.round((value / total) * 100) : 0;

function StatCard({ label, value, detail, tone = "blue", to, Icon }) {
  const content = <><span className={`admin-stat-icon ${tone}`} aria-hidden="true"><Icon /></span><div><span className="admin-stat-label">{label}</span><strong className="admin-stat-value">{value}</strong>{detail && <small>{detail}</small>}</div></>;
  return to ? <Link className="cc-card admin-stat-card" to={to}>{content}</Link> : <div className="cc-card admin-stat-card">{content}</div>;
}

function Distribution({ title, values = {}, labels = {} }) {
  const entries = Object.entries(values).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((sum, [, count]) => sum + count, 0);
  return <section className="cc-card admin-insight-card">
    <div className="admin-section-heading"><div><h2>{title}</h2><p>{number(total)} total records</p></div></div>
    {entries.length ? <ul className="admin-distribution-list">{entries.slice(0, 7).map(([name, count]) => <li key={name}>
      <div className="admin-distribution-label"><span>{labels[name] || name}</span><strong>{number(count)}</strong></div>
      <div className="admin-meter" role="img" aria-label={`${labels[name] || name}: ${percent(count, total)} percent`}><span style={{ width: `${percent(count, total)}%` }} /></div>
    </li>)}</ul> : <p className="admin-empty-inline">No records yet.</p>}
  </section>;
}

function ActivityChart({ points = [] }) {
  const width = 720; const height = 190; const padX = 22; const padY = 18;
  const maxValue = Math.max(1, ...points.flatMap((item) => [item.signups, item.recommendations]));
  const coords = (key) => points.map((item, index) => {
    const x = padX + (points.length <= 1 ? 0 : index * (width - padX * 2) / (points.length - 1));
    const y = height - padY - (item[key] / maxValue) * (height - padY * 2);
    return [x, y];
  });
  const path = (key) => coords(key).map(([x, y], i) => `${i ? "L" : "M"}${x},${y}`).join(" ");
  return <section className="cc-card admin-insight-card admin-activity-card">
    <div className="admin-section-heading"><div><h2>Platform activity</h2><p>Daily sign-ups and generated recommendations · last 14 days</p></div><span className="admin-chart-legend"><i /> Sign-ups <i className="recommendation" /> Recommendations</span></div>
    <div className="admin-chart-scroll"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Daily sign-ups and generated recommendations over the last 14 days">
      {[0, 1, 2, 3].map((index) => { const y = padY + index * (height - padY * 2) / 3; return <line key={index} x1={padX} y1={y} x2={width - padX} y2={y} className="admin-chart-grid" />; })}
      <path d={path("signups")} className="admin-chart-line signups" />
      <path d={path("recommendations")} className="admin-chart-line recommendations" />
      {coords("signups").map(([x, y], i) => <circle key={`s-${i}`} cx={x} cy={y} r="3" className="admin-chart-dot signups" />)}
      {coords("recommendations").map(([x, y], i) => <circle key={`r-${i}`} cx={x} cy={y} r="3" className="admin-chart-dot recommendations" />)}
    </svg></div>
    <div className="admin-chart-dates"><span>{points[0]?.date || ""}</span><span>{points.at(-1)?.date || ""}</span></div>
  </section>;
}

function AdminOverview({ data }) {
  const stats = data.stats || {};
  const engine = data.recommendation_engine || {};
  const catalog = data.learning_catalog || {};
  const providers = data.auth_providers || {};
  const courses = catalog.latest_courses || [];
  const totalPublished = stats.published_learning_courses || 0;
  return <>
    <section className="admin-dashboard-hero">
      <div><span className="admin-eyebrow">CAREER COMPASS · OPERATIONS</span><h2>Platform control center</h2><p>Monitor the recommendation engine, student pathways, learning catalog, and account access.</p></div>
      <div className="admin-hero-actions"><span className="admin-live-state"><i /> Admin systems</span><Link className="cc-btn secondary" to="/admin/users">Firebase user directory</Link><Link className="cc-btn" to="/admin/reports">Open reports</Link></div>
    </section>

    <section className="admin-overview-section" aria-labelledby="admin-overview-title">
      <div className="admin-section-title"><div><span>OVERVIEW</span><h2 id="admin-overview-title">Platform at a glance</h2></div></div>
      <div className="admin-stat-grid">
        <StatCard label="Active accounts" value={number(stats.active_users)} detail={`${number(stats.total_users)} total`} tone="blue" to="/admin/users" Icon={FaUsers} />
        <StatCard label="Google last sign-ins" value={number(stats.google_users)} detail={`${number(providers.password || 0)} email/password`} tone="violet" to="/admin/users" Icon={FaGoogle} />
        <StatCard label="Student profiles" value={number(stats.total_profiles)} detail={`${number(stats.total_students)} student accounts`} tone="cyan" to="/admin/users" Icon={FaGraduationCap} />
        <StatCard label="Pathway recommendations" value={number(stats.total_recommendations)} detail={`${number(stats.students_with_recommendations)} students reached`} tone="green" to="/admin/reports" Icon={FaRoute} />
        <StatCard label="Career pathways" value={number(stats.active_career_pathways)} detail={`${number(stats.careers_with_roadmaps)} with roadmap stages`} tone="orange" to="/admin/careers" Icon={FaBriefcase} />
        <StatCard label="Published learning" value={number(totalPublished)} detail={`${number(stats.total_course_lessons)} course lessons`} tone="pink" to="/admin/learning" Icon={FaBookOpen} />
      </div>
    </section>

    <ActivityChart points={data.activity_trend || []} />

    <section className="admin-dashboard-grid">
      <section className="cc-card admin-insight-card admin-engine-card">
        <div className="admin-section-heading"><div><span className="admin-eyebrow">CAREER MATCH ENGINE</span><h2>Recommendation quality signals</h2><p>Operational scoring and feedback summaries</p></div><Link to="/admin/reports">Details →</Link></div>
        <div className="admin-engine-kpis"><div><span>Average match score</span><strong>{engine.average_match_score == null ? "—" : `${engine.average_match_score}%`}</strong></div><div><span>Recommendation feedback</span><strong>{number(engine.feedback_count)}</strong></div><div><span>Marked helpful</span><strong>{engine.feedback_count ? `${percent(engine.helpful_feedback_count, engine.feedback_count)}%` : "—"}</strong></div></div>
        <p className="admin-data-note">Match score is the engine’s fit score; it is not model accuracy.</p>
        <Distribution title="Confidence bands" values={engine.confidence_bands || {}} />
      </section>
      <Distribution title="Academic stages represented" values={data.education_levels || {}} />
      <Distribution title="Last sign-in provider" values={providers} labels={{ "google.com": "Google", password: "Email and password", unknown: "Not yet recorded" }} />
      <Distribution title="Recommendation eligibility" values={engine.eligibility_bands || {}} />
      <Distribution title="Education updates by status" values={data.education_updates?.statuses || {}} />
    </section>

    <section className="admin-dashboard-grid admin-catalog-grid">
      <section className="cc-card admin-insight-card">
        <div className="admin-section-heading"><div><h2>Learning catalog</h2><p>{number(stats.total_learning_courses)} courses and learning items</p></div><Link to="/admin/learning">Manage catalog →</Link></div>
        <div className="admin-catalog-status"><span>Published <strong>{number(catalog.statuses?.published)}</strong></span><span>Drafts <strong>{number(catalog.statuses?.draft)}</strong></span><span>Archived <strong>{number(catalog.statuses?.archived)}</strong></span></div>
        <ul className="admin-category-list">{(catalog.categories || []).slice(0, 8).map(({ name, count }) => <li key={name}><span>{name}</span><strong>{number(count)}</strong></li>)}</ul>
        {courses.length > 0 && <div className="admin-latest-courses"><h3>Recently added</h3>{courses.slice(0, 5).map((course) => <div key={course.id}><span><strong>{course.title}</strong><small>{course.provider} · {course.category}</small></span><em className={`status-${course.publication_status}`}>{course.publication_status}</em></div>)}</div>}
      </section>
      <section className="cc-card admin-insight-card">
        <div className="admin-section-heading"><div><h2>Engine coverage</h2><p>Published pathways and supporting content</p></div><Link to="/admin/roadmaps">Manage paths →</Link></div>
        <div className="admin-coverage-list">
          <div><span>Active career options</span><strong>{number(stats.active_career_pathways)}</strong></div>
          <div><span>Careers with roadmap data</span><strong>{number(stats.careers_with_roadmaps)}</strong></div>
          <div><span>Active roadmap stages</span><strong>{number(stats.total_roadmap_stages)}</strong></div>
          <div><span>Legacy resource links</span><strong>{number(stats.total_resources)}</strong></div>
          <div><span>Video resources</span><strong>{number(stats.total_video_resources)}</strong></div>
          <div><span>Completed courses</span><strong>{number(stats.learning_completions)}</strong></div>
        </div>
        <div className="admin-coverage-callout"><strong>{number(stats.published_education_updates)} live education updates</strong><span>{number(stats.total_student_updates)} targeted student notifications have been created.</span><Link to="/admin/education">Review updates →</Link></div>
        {(data.education_updates?.latest || []).length > 0 && <div className="admin-latest-courses admin-latest-updates"><h3>Recently published opportunities</h3>{data.education_updates.latest.map((item) => <div key={item.id}><span><strong>{item.title}</strong><small>{[item.organization, item.country, item.category].filter(Boolean).join(" · ")}</small></span><em>{item.deadline ? `Due ${item.deadline}` : "Open update"}</em></div>)}</div>}
      </section>
    </section>

    <section className="cc-card admin-insight-card admin-top-careers">
      <div className="admin-section-heading"><div><h2>Most recommended careers</h2><p>Aggregate recommendation volume, no student identities</p></div><Link to="/admin/careers">Open career catalog →</Link></div>
      {data.popular_careers?.length ? <AdminTable label="Most recommended careers" columns={["Career", "Field", "Recommendations"]}>{data.popular_careers.map((career) => <tr key={`${career.title}-${career.field}`}><td><strong>{career.title}</strong></td><td>{career.field || "Unspecified"}</td><td>{number(career.recommendation_count)}</td></tr>)}</AdminTable> : <p className="admin-empty-inline">Recommendations will appear here as students use the career engine.</p>}
    </section>
  </>;
}

export default function AdminDashboard() {
  const result = useAdminData(readAdminSummary);
  return <AdminPage title="Admin overview" description="A live operational view of Career Compass AI.">
    <div className="admin-refresh-row"><span>{result.data?.generated_at ? `Updated ${new Date(result.data.generated_at).toLocaleString()}` : "Platform analytics"}</span><button type="button" className="cc-btn secondary" onClick={result.refresh} disabled={result.loading}>{result.loading ? "Refreshing…" : "Refresh data"}</button></div>
    <AdminDataState {...result}><AdminOverview data={result.data} /></AdminDataState>
  </AdminPage>;
}
