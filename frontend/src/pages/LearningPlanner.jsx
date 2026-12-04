import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FaArrowRight, FaCalendarAlt, FaCheckCircle, FaRegCircle } from "react-icons/fa";
import StudentLayout from "../layouts/StudentLayout";
import { learningDuration } from "../components/LearningRail";
import { learningItemPath } from "../services/learningService";
import { getLearningPlan, rescheduleLearningTask, saveLearningPlan } from "../services/learningStudioService";
import "../styles/learning-studio.css";

const commitments = [15, 30, 60, 120, 180, 300, 600, 1200, 2400];
const targets = Array.from({ length: 12 }, (_, index) => index + 1);
const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function MoveTask({ task, week, weeks, days, pending, onMove }) {
  if (task.completed || task.available === false || !days.length) return null;
  return (
    <form className="studio-move-task" onSubmit={(event) => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      onMove({
        course_id: task.course_id, lesson_id: task.lesson_id,
        week_number: Number(values.get("week")), study_day: Number(values.get("day")),
      });
    }}>
      <label>Week<select name="week" className="cc-select" defaultValue={week.number} disabled={pending}>
        {weeks.map(({ number }) => <option key={number} value={number}>Week {number}</option>)}
      </select></label>
      <label>Day<select name="day" className="cc-select" defaultValue={task.scheduled_day || days[0]} disabled={pending}>
        {days.map((day) => <option key={day} value={day}>{dayNames[day - 1]}</option>)}
      </select></label>
      <button className="cc-btn secondary" type="submit" disabled={pending} aria-label={`Move ${task.lesson_title}`}>Move lesson</button>
    </form>
  );
}

function PlanWeek({ week, plan, pending, onMove }) {
  const completed = week.tasks.filter((task) => task.completed).length;
  const available = week.tasks.filter((task) => task.available !== false).length;
  return (
    <section className="cc-card studio-week" aria-labelledby={`learning-week-${week.number}`}>
      <div className="studio-week-heading">
        {week.objective && <span>Week {week.number}</span>}
        <h3 id={`learning-week-${week.number}`}>{week.objective || `Week ${week.number}`}</h3>
        {available > 0 && <p className="studio-hint">{completed} of {available} available lessons complete</p>}
        {week.skills?.length > 0 && <ul aria-label="Skill targets" className="studio-meta">{week.skills.map((skill) => <li key={skill}>{skill}</li>)}</ul>}
      </div>
      <ol className="studio-week-tasks">
        {week.tasks.map((task) => {
          const url = `${learningItemPath(task.course_id)}?${new URLSearchParams({ lesson: task.lesson_id })}`;
          return (
            <li key={`${task.course_id}-${task.lesson_id}`}>
              {task.completed ? <FaCheckCircle aria-hidden="true" className="studio-task-completed" /> : <FaRegCircle aria-hidden="true" />}
              <div>
                <span className="studio-hint">{[task.scheduled_day && dayNames[task.scheduled_day - 1], task.course_title, task.completed && "Complete", task.duration_minutes > 0 && learningDuration(task.duration_minutes)].filter(Boolean).join(" · ")}</span>
                {task.available === false ? <p className="studio-hint">This planned lesson is no longer available.</p> :
                  <Link className="studio-task-link" to={url}>{task.lesson_title} <FaArrowRight aria-hidden="true" /></Link>}
                {task.exercise && <p className="studio-hint">{task.exercise}</p>}
                {plan.study_days?.length > 0 && !task.completed && task.available !== false && (
                  <details className="studio-reschedule">
                    <summary>Reschedule</summary>
                    <MoveTask key={task.scheduled_day} task={task} week={week} weeks={plan.weeks} days={plan.study_days} pending={pending} onMove={onMove} />
                  </details>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function PlannerForm({ data, onSaved }) {
  const [careerId, setCareerId] = useState(data.plan?.career_id || "");
  const [minutes, setMinutes] = useState(data.plan?.weekly_minutes || 120);
  const [target, setTarget] = useState(data.plan?.weekly_target || 3);
  const [days, setDays] = useState(data.plan?.study_days || []);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState(null);
  const { plan } = data;
  const availableTasks = plan?.available_tasks ?? plan?.total_tasks ?? 0;
  const percent = availableTasks ? Math.round(plan.completed_tasks / availableTasks * 100) : 0;

  function toggleDay(day) {
    setDays((current) => current.includes(day) ? current.filter((value) => value !== day) : [...current, day]);
  }

  async function moveTask(task) {
    setPending(true);
    setNotice(null);
    try {
      const response = await rescheduleLearningTask(task);
      onSaved(response);
      setNotice({ text: "Lesson rescheduled." });
    } catch (error) {
      const detail = error?.data?.detail;
      setNotice({ text: typeof detail === "string" && detail.length <= 240 ? detail : "The lesson could not be moved. Try another day.", error: true });
    } finally {
      setPending(false);
    }
  }

  async function generate(event) {
    event.preventDefault();
    setPending(true);
    setNotice(null);
    try {
      const response = await saveLearningPlan({ career_id: careerId || null, weekly_minutes: Number(minutes), weekly_target: Number(target), study_days: days });
      onSaved(response);
      setNotice({ text: response.plan ? "Learning plan saved." : "There are no eligible lessons for this plan yet." });
    } catch (error) {
      setNotice({
        text: error.status === 404 || error.status === 422 ? "Choose an available goal or try a different commitment." : "Your plan could not be saved. Try again.",
        error: true,
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <section className="cc-card studio-panel">
        <h2>Plan your week</h2>
        <form className="studio-form" onSubmit={generate}>
          <div className="studio-planner-fields">
            <label>Career goal
              <select className="cc-select" value={careerId} onChange={(event) => setCareerId(event.target.value)}>
                <option value="">Explore with my profile</option>
                {careerId && !data.career_options.some((option) => option.id === careerId) &&
                  <option value={careerId}>{plan?.career_title || "Goal from your saved plan"}</option>}
                {data.career_options.map(({ id, title, field }) => <option key={id} value={id}>{title}{field ? ` · ${field}` : ""}</option>)}
              </select>
            </label>
            <label>Weekly time commitment
              <select className="cc-select" value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>
                {[...new Set([...commitments, minutes])].sort((a, b) => a - b).map((value) => <option key={value} value={value}>{learningDuration(value)}</option>)}
              </select>
            </label>
            <label>Weekly lesson target
              <select className="cc-select" value={target} onChange={(event) => setTarget(Number(event.target.value))}>
                {[...new Set([...targets, target])].sort((a, b) => a - b).map((value) => <option key={value} value={value}>{value} {value === 1 ? "lesson" : "lessons"}</option>)}
              </select>
            </label>
          </div>
          <fieldset className="studio-study-days">
            <legend>Available study days</legend>
            <div>{dayNames.map((day, index) => (
              <label className="studio-choice" key={day}><input type="checkbox" checked={days.includes(index + 1)} onChange={() => toggleDay(index + 1)} disabled={pending} />{day}</label>
            ))}</div>
            <p className="studio-hint">Choose days to schedule lessons. A plan can also be saved without specific days.</p>
          </fieldset>
          <div className="studio-form-actions">
            <button className="cc-btn" type="submit" disabled={pending}>{pending ? "Building plan…" : plan ? "Update learning plan" : "Create learning plan"}</button>
          </div>
          {notice && <p className="studio-notice" role={notice.error ? "alert" : "status"}>{notice.text}</p>}
        </form>
      </section>
      {plan && (
        <section className="studio-panel studio-plan" aria-labelledby="learning-plan-title">
          <div className="cc-card studio-panel">
            <header className="studio-progress-heading">
              <h2 id="learning-plan-title">{plan.career_title || "Your weekly learning plan"}</h2><strong>{percent}%</strong>
            </header>
            <p className="studio-hint">{plan.completed_tasks} of {availableTasks} available lessons complete · {learningDuration(plan.weekly_minutes)} weekly commitment</p>
            <progress aria-label="Plan completion" max={100} value={percent} />
          </div>
          {plan.weeks.length > 0 ? plan.weeks.map((week) => <PlanWeek week={week} plan={plan} pending={pending} onMove={moveTask} key={week.number} />) : (
            <div className="cc-empty"><h3>Your plan has no available lessons</h3><p>Choose a goal or explore the learning catalog for more options.</p><Link to="/learning?browse=1" className="cc-btn secondary">Browse learning</Link></div>
          )}
        </section>
      )}
    </>
  );
}

export default function LearningPlanner() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getLearningPlan({ signal: controller.signal }).then((value) => {
      if (!controller.signal.aborted) setData(value);
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [attempt]);

  return (
    <StudentLayout className="learning-course studio-planner">
      <header className="cc-page-header">
        <div><h1>Learning Planner</h1><p>Turn a career goal into a weekly sequence of lessons and practical exercises.</p></div>
        <Link className="cc-btn secondary" to="/learning">Learning Hub</Link>
      </header>
      {error && <div className="cc-error" role="alert"><h2>Your learning plan could not be loaded</h2><button className="cc-btn secondary" type="button" onClick={() => { setError(false); setAttempt((value) => value + 1); }}>Try again</button></div>}
      {!error && !data && <div className="cc-status" role="status"><FaCalendarAlt aria-hidden="true" /> Loading your learning planner…</div>}
      {data && <PlannerForm data={data} onSaved={setData} />}
    </StudentLayout>
  );
}
