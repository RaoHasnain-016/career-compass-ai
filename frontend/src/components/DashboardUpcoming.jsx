import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FaArrowRight, FaCalendarAlt, FaNewspaper } from "react-icons/fa";
import { learningItemPath } from "../services/learningService";
import { getLearningPlan } from "../services/learningStudioService";
import { getEducationUpdates } from "../services/studentUpdatesService";

function deadlineLabel(value) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" })
    .format(new Date(`${value}T00:00:00Z`));
}

export default function DashboardUpcoming() {
  const [plan, setPlan] = useState(null);
  const [updates, setUpdates] = useState([]);
  const [upcoming, setUpcoming] = useState([]);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    getLearningPlan(options).then((data) => {
      if (!controller.signal.aborted) setPlan(data.plan);
    }).catch(() => {});
    getEducationUpdates({ limit: 4 }, options).then((data) => {
      if (!controller.signal.aborted) setUpdates(data.items || []);
    }).catch(() => {});
    getEducationUpdates({ sort: "deadline", limit: 2 }, options).then((data) => {
      if (!controller.signal.aborted) setUpcoming(data.items || []);
    }).catch(() => {});
    return () => controller.abort();
  }, []);

  const current = plan?.weeks?.find((week) => week.tasks?.some((task) => task.available && !task.completed));
  const next = current?.tasks.find((task) => task.available && !task.completed);
  const deadlines = upcoming.filter((item) => item.deadline && /^\d{4}-\d{2}-\d{2}$/.test(item.deadline));
  const announcements = updates.filter((item) => !deadlines.some((deadline) => deadline.id === item.id)).slice(0, 2);
  if (!next && !deadlines.length && !announcements.length) return null;

  return <section className="overview-upcoming" aria-labelledby="overview-upcoming-title">
    <div className="overview-section-title"><h2 id="overview-upcoming-title">Coming up</h2></div>
    <div className="overview-upcoming-grid">
      {next && <article className="cc-card overview-upcoming-card">
        <h3><FaCalendarAlt aria-hidden="true" /> Next in your learning plan</h3>
        <p><strong>{next.lesson_title}</strong></p>
        <p>{next.course_title} · Week {current.number}</p>
        <Link className="overview-text-link" to={`${learningItemPath(next.course_id)}?${new URLSearchParams({ lesson: next.lesson_id })}`}>
          Open lesson <FaArrowRight aria-hidden="true" />
        </Link>
      </article>}
      {(deadlines.length > 0 || announcements.length > 0) && <article className="cc-card overview-upcoming-card">
        <h3><FaNewspaper aria-hidden="true" /> Education updates</h3>
        <ul>
          {[...deadlines, ...announcements].slice(0, 3).map((item) => <li key={item.id}>
            <Link to={`/education-updates?${new URLSearchParams({ opportunity: item.id })}`}>{item.title}</Link>
            {item.deadline ? <time dateTime={item.deadline}>{deadlineLabel(item.deadline)}</time> : <small>{item.source}</small>}
          </li>)}
        </ul>
        <Link className="overview-text-link" to="/education-updates">View education updates <FaArrowRight aria-hidden="true" /></Link>
      </article>}
    </div>
  </section>;
}
