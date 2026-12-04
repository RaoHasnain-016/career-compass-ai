import { useId, useRef, useState } from "react";
import { FaLink, FaRegCheckCircle, FaRegStickyNote } from "react-icons/fa";
import { saveLessonNote, saveProjectEvidence, setProjectPortfolio, submitKnowledgeCheck } from "../services/learningStudioService";
import { webResourceUrl } from "../services/learningLinks";

const noteLimit = 4000;

export function ShareLearning({ title, path }) {
  const [notice, setNotice] = useState("");
  const [fallback, setFallback] = useState("");
  const field = useRef(null);

  async function share() {
    const url = new URL(path, window.location.origin).href;
    setNotice("");
    setFallback("");
    if (navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch (error) {
        if (error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setNotice("Link copied.");
    } catch {
      setFallback(url);
      requestAnimationFrame(() => field.current?.select());
    }
  }

  return (
    <div className="studio-share">
      <button className="cc-btn secondary" type="button" onClick={share}><FaLink aria-hidden="true" /> Share</button>
      {notice && <span role="status">{notice}</span>}
      {fallback && <input ref={field} className="cc-input" aria-label="Copy this link" value={fallback} readOnly />}
    </div>
  );
}

export function LessonNotes({ courseId, lesson, notes, onSaved }) {
  const id = useId();
  const [drafts, setDrafts] = useState({});
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState(null);
  const value = drafts[lesson.id] ?? notes[lesson.id] ?? "";

  async function save(event) {
    event.preventDefault();
    setPending(true);
    setNotice(null);
    try {
      const result = await saveLessonNote(courseId, lesson.id, value.trim());
      onSaved(result.notes);
      setDrafts((current) => {
        const next = { ...current };
        if (next[lesson.id] === value) delete next[lesson.id];
        return next;
      });
      setNotice({ lessonId: lesson.id, text: value.trim() ? "Note saved to your account." : "Note removed." });
    } catch {
      setNotice({ lessonId: lesson.id, text: "Could not save this note. Your draft is still here.", error: true });
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="cc-card studio-panel" id="studio-notes">
      <h2><FaRegStickyNote aria-hidden="true" /> Lesson notes</h2>
      <form onSubmit={save} className="studio-form">
        <label htmlFor={id}>Private notes for {lesson.title}</label>
        <textarea id={id} className="cc-textarea" rows={4} maxLength={noteLimit} value={value}
          placeholder="Capture a key idea or a question to revisit."
          onChange={(event) => { setNotice(null); setDrafts((current) => ({ ...current, [lesson.id]: event.target.value })); }} />
        <div className="studio-form-actions">
          <button className="cc-btn" type="submit" disabled={pending || value.trim() === (notes[lesson.id] ?? "")}>
            {pending ? "Saving…" : "Save note"}
          </button>
          <span className="studio-hint">{value.length.toLocaleString()} / {noteLimit.toLocaleString()}</span>
        </div>
        {notice?.lessonId === lesson.id && <p className="studio-notice" role={notice.error ? "alert" : "status"}>{notice.text}</p>}
      </form>
    </section>
  );
}

export function ProjectEvidence({ courseId, project, completed = false }) {
  const [summary, setSummary] = useState(project?.summary || "");
  const [url, setUrl] = useState(project?.evidence_url || "");
  const [reflection, setReflection] = useState(project?.reflection || "");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState(null);
  const [record, setRecord] = useState(project);
  const postedUrl = webResourceUrl(record?.evidence_url);

  async function submit(event) {
    event.preventDefault();
    if (url.trim() && !webResourceUrl(url.trim())?.startsWith("https://")) {
      setNotice({ error: true, text: "Enter a public HTTPS evidence link." });
      return;
    }
    setPending(true);
    setNotice(null);
    try {
      const result = await saveProjectEvidence(courseId, { summary: summary.trim(), evidence_url: url.trim() || null, reflection: reflection.trim() });
      setRecord(result.project);
      setNotice({ text: "Project evidence saved to your account." });
    } catch (error) {
      setNotice({ error: true, text: error?.status === 422 ? "Check the description and evidence link." : "Project evidence could not be saved. Try again." });
    } finally {
      setPending(false);
    }
  }

  async function togglePortfolio() {
    setPending(true);
    setNotice(null);
    try {
      const { project: updated } = await setProjectPortfolio(courseId, !record.in_portfolio);
      setRecord(updated);
      setNotice({ text: updated.in_portfolio ? "Added to your private portfolio." : "Removed from your portfolio." });
    } catch {
      setNotice({ text: "The portfolio could not be updated. Check that all project steps are complete.", error: true });
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="cc-card studio-panel" id="studio-evidence">
      <h2>Project evidence</h2>
      <p className="studio-hint">Describe your deliverable and optionally attach a link. This is a self-reported record.</p>
      {record?.submitted_at && (
        <p className="studio-evidence-record"><FaRegCheckCircle aria-hidden="true" /> Evidence on file
          {postedUrl && <a href={postedUrl} target="_blank" rel="noopener noreferrer">View saved evidence</a>}
        </p>
      )}
      <form className="studio-form" onSubmit={submit}>
        <label>Deliverable summary<textarea className="cc-textarea" value={summary} required rows={4} minLength={5} maxLength={4000}
          placeholder="What did you build and what would you improve?" onChange={(event) => setSummary(event.target.value)} /></label>
        <label>Evidence link <span className="studio-hint">(optional)</span><input className="cc-input" type="url" maxLength={2000} value={url}
          placeholder="https://…" onChange={(event) => setUrl(event.target.value)} /></label>
        <label>What you learned<textarea className="cc-textarea" rows={3} maxLength={2000} value={reflection}
          onChange={(event) => setReflection(event.target.value)} /></label>
        <div className="studio-form-actions"><button className="cc-btn" type="submit" disabled={pending || summary.trim().length < 5}>{pending ? "Saving…" : "Save project evidence"}</button></div>
        {notice && <p className="studio-notice" role={notice.error ? "alert" : "status"}>{notice.text}</p>}
      </form>
      {record?.submitted_at && (record.in_portfolio || record.status === "completed" || completed) && (
        <button className="cc-btn secondary" type="button" onClick={togglePortfolio} disabled={pending}>
          {record.in_portfolio ? "Remove from portfolio" : "Add to private portfolio"}
        </button>
      )}
    </section>
  );
}

export function KnowledgeCheck({ courseId, check }) {
  const [answers, setAnswers] = useState({});
  const [result, setResult] = useState(check.latest_result || null);
  const [attempts, setAttempts] = useState(check.attempts || []);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const resultHeading = useRef(null);
  const { questions } = check;

  async function submit(event) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const response = await submitKnowledgeCheck(courseId, { version: check.version, answers });
      setResult(response);
      setAttempts((current) => [...current, response].slice(-20));
      requestAnimationFrame(() => resultHeading.current?.focus());
    } catch (error) {
      setError(error?.status === 409 ? "This check has changed. Reload the course before submitting." : "Your answers could not be checked. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="cc-card studio-panel" id="studio-check">
      <h2>Knowledge check</h2>
      <p className="studio-hint">Answer the questions to check your understanding of this material.</p>
      {result ? (
        <div className="studio-check-result">
          <h3 ref={resultHeading} tabIndex={-1}>{result.passed ? "Check passed" : "Keep practising"} · {result.score} of {result.total}</h3>
          {result.submitted_at && <p className="studio-hint">Submitted <time dateTime={result.submitted_at}>{new Date(result.submitted_at).toLocaleString()}</time></p>}
          {result.feedback?.length > 0 && <ol>{result.feedback.map((item) => (
            <li key={item.question_id}>
              <strong>{questions.find((question) => question.id === item.question_id)?.prompt || (item.correct ? "Correct" : "Review this answer")}</strong>
              <div>{item.correct ? "Correct" : "Review"} · {item.explanation}</div>
              {!item.correct && item.selected_answer && <p className="studio-hint">Your answer · {item.selected_answer}</p>}
              {item.correct_answer && <p className="studio-hint">Correct answer · {item.correct_answer}</p>}
            </li>
          ))}</ol>}
          {result.feedback?.some((item) => item.recommended_revision) && <p className="studio-hint">Review the explanations for the questions you missed before trying again.</p>}
          <button className="cc-btn secondary" type="button" onClick={() => { setAnswers({}); setResult(null); }}>Try again</button>
        </div>
      ) : (
        <form className="studio-form" onSubmit={submit}>
          {questions.map((question, index) => (
            <fieldset className="studio-question" key={question.id}>
              <legend>{index + 1}. {question.prompt}</legend>
              {question.options.map((option) => (
                <label key={option.id} className="studio-choice">
                  <input type="radio" name={question.id} value={option.id} checked={answers[question.id] === option.id}
                    onChange={() => setAnswers((current) => ({ ...current, [question.id]: option.id }))} required disabled={pending} />
                  {option.label}
                </label>
              ))}
            </fieldset>
          ))}
          {error && <p className="studio-notice" role="alert">{error}</p>}
          <div className="studio-form-actions">
            <button className="cc-btn" type="submit" disabled={pending || questions.some((question) => !answers[question.id])}>
              {pending ? "Checking…" : "Check answers"}
            </button>
          </div>
        </form>
      )}
      {attempts.length > 0 && <details className="studio-attempts">
        <summary>Attempt history</summary>
        <ol>{[...attempts].reverse().map((attempt, index) => (
          <li key={attempt.attempt_id || `${attempt.submitted_at}-${index}`}>
            <strong>{attempt.score} of {attempt.total} correct</strong>{attempt.passed ? " · Passed" : " · Review"}
            {attempt.submitted_at && <time dateTime={attempt.submitted_at}> · {new Date(attempt.submitted_at).toLocaleString()}</time>}
          </li>
        ))}</ol>
      </details>}
    </section>
  );
}
