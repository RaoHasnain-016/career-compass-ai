import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import StudentLayout from "../layouts/StudentLayout";
import { get, put } from "../services/api";
import "../styles/career-assessment.css";

const endpoint = "/recommendations/assessment";

export default function CareerAssessment() {
  const [state, setState] = useState(null);
  const [choice, setChoice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    get(endpoint, { signal: controller.signal }).then(setState).catch((failure) => {
      if (controller.signal.aborted) return;
      if (failure.status === 404) setState({ status: "profile_needed" });
      else setError("Your assessment could not load. Try again.");
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false);
    });
    return () => controller.abort();
  }, [attempt]);

  async function save(reset) {
    setBusy(true);
    setError("");
    try {
      setState(await put(endpoint, { reset, question_id: state?.question?.id || "", choice }));
      setChoice("");
    } catch (failure) {
      setError(failure.status === 422
        ? "This question has changed. Reload to continue from your saved answers."
        : "Your answer could not be saved. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const question = state?.question;
  const report = state?.report;

  return (
    <StudentLayout className="career-assessment-page">
      <header className="cc-page-header">
        <div><h1>Career assessment</h1><p>Explore which direction you would like to pursue at your current education stage.</p></div>
        <Link to="/recommendations" className="cc-btn secondary">Back to recommendations</Link>
      </header>
      {error && <div className="cc-error" role="alert">
        <p>{error}</p>
        <button className="cc-btn secondary" type="button" onClick={() => {
          setBusy(true);
          setError("");
          setChoice("");
          setAttempt((value) => value + 1);
        }}>Reload assessment</button>
      </div>}
      {busy && !state && <p role="status">Loading assessment…</p>}
      {state?.status === "profile_needed" && <section className="cc-card">
        <h2>Add your current qualification</h2>
        <p>Your current education stage determines which questions you see.</p>
        <Link className="cc-btn" to="/profile-setup?step=academic">Edit academic profile</Link>
      </section>}
      {question && <form className="cc-card career-assessment-card" onSubmit={(event) => {
        event.preventDefault();
        if (!busy && choice) save(false);
      }}>
        <p className="career-assessment-progress" role="status">
          Question {state.answered + 1} of {state.total} · {question.category}
          {state.stream ? ` · ${state.stream}` : ""}
        </p>
        <fieldset key={question.id} disabled={busy} aria-describedby="assessment-measure">
          <legend>{question.prompt}</legend>
          <p id="assessment-measure">{question.measures}</p>
          <div className="career-assessment-choices">
            {question.choices.map((answer) => <label key={answer.id}>
              <input type="radio" name="assessment-choice" value={answer.id} checked={choice === answer.id}
                onChange={() => setChoice(answer.id)} />
              <span>{answer.label}</span>
            </label>)}
          </div>
        </fieldset>
        <div className="cc-actions">
          <button className="cc-btn" type="submit" disabled={busy || !choice}>
            {state.answered + 1 === state.total ? "See results" : "Continue"}
          </button>
          {state.answered > 0 && <button type="button" className="cc-btn secondary" disabled={busy} onClick={() => save(true)}>Start over</button>}
        </div>
      </form>}
      {report && <section className="cc-card career-assessment-card" aria-labelledby="assessment-result">
        <h2 id="assessment-result" tabIndex={-1}>Explore {report.domain}</h2>
        <p>Your answers express your current interests and self-reported experience.</p>
        <dl className="career-assessment-report">
          <div><dt>Topic to explore</dt><dd>{report.topic}</dd></div>
          {!!report.favorite_subjects.length && <div><dt>Favorite subjects from your profile</dt><dd>{report.favorite_subjects.join(", ")}</dd></div>}
          {!!report.reported_skills.length && <div><dt>Skills from your profile</dt><dd>{report.reported_skills.join(", ")}</dd></div>}
          <div><dt>Skill to develop</dt><dd>{report.skill_to_develop}. {report.practice} {report.approach}</dd></div>
          <div><dt>Next step</dt><dd>{report.next_step}</dd></div>
        </dl>
        {!report.aligned_with_profile && <p>Update your career interests if you want this field to guide your personalized recommendations.</p>}
        <div className="cc-actions">
          <Link to="/recommendations#recommendation-pathways" className="cc-btn">Explore study pathways</Link>
          <button type="button" className="cc-btn secondary" disabled={busy} onClick={() => save(true)}>Retake assessment</button>
        </div>
      </section>}
    </StudentLayout>
  );
}
