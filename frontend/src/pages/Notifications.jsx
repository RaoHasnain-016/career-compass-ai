import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FaBell, FaSyncAlt } from "react-icons/fa";
import NotificationItems, { formatUpdateDate, NotificationStatus } from "../components/NotificationItems";
import NotificationChannels from "../components/NotificationChannels";
import useStudentNotifications from "../hooks/useStudentNotifications";
import StudentLayout from "../layouts/StudentLayout";
import {
  getNotificationHistory, getNotificationPreferences, NOTIFICATION_CATEGORIES,
  notifyStudentNotificationsChanged, saveNotificationPreferences, setNotificationArchived,
} from "../services/studentUpdatesService";
import "../styles/student-updates.css";

const preferenceCategories = Object.entries(NOTIFICATION_CATEGORIES);
const learningCategories = new Set(["learning", "roadmap", "recommendation"]);

function Preferences({ value, onChange, onSave, busy }) {
  const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  return (
    <form className="education-admin-form" onSubmit={(event) => { event.preventDefault(); void onSave(); }}>
      <fieldset className="education-form-wide">
        <legend>Show these notifications</legend>
        <div className="education-choice-grid">
          {preferenceCategories.map(([key, label]) => (
            <label key={key} className="education-option">
              <input type="checkbox" checked={!value.disabled_categories.includes(key)} onChange={(event) => onChange({
                ...value, disabled_categories: event.target.checked
                  ? value.disabled_categories.filter((category) => category !== key) : [...value.disabled_categories, key],
              })} />{label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="education-form-wide">
        <legend>Remind me before verified deadlines</legend>
        <div className="education-choice-grid">
          {[7, 3, 1].map((day) => (
            <label key={day} className="education-option">
              <input type="checkbox" checked={value.reminder_days.includes(day)} onChange={(event) => onChange({
                ...value, reminder_days: event.target.checked ? [...value.reminder_days, day] : value.reminder_days.filter((days) => days !== day),
              })} />{day === 1 ? "1 day" : `${day} days`}
            </label>
          ))}
        </div>
      </fieldset>
      <label>Reminder timezone<input value={value.timezone} required maxLength={80} placeholder="Asia/Karachi"
        onChange={(event) => onChange({ ...value, timezone: event.target.value })} /></label>
      <button type="button" className="cc-btn secondary" onClick={() => onChange({ ...value, timezone: browserTimezone })}>Use device timezone</button>
      <button type="submit" className="cc-btn" disabled={busy}>Save preferences</button>
    </form>
  );
}

export default function Notifications() {
  const [view, setView] = useState("inbox");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [topic, setTopic] = useState("all");
  const [category, setCategory] = useState("");
  const [history, setHistory] = useState(null);
  const [offset, setOffset] = useState(0);
  const [preferences, setPreferences] = useState(null);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");
  const { data, loading, error, refresh, reading, readError, markRead } = useStudentNotifications();
  const unreadIds = data?.items.filter((item) => !item.read).map((item) => item.id) || [];
  const counts = view === "history" ? history : data;
  const items = (counts?.items || []).filter((item) => (
    (!category || item.category === category) && (view !== "inbox" || ((!unreadOnly || !item.read) && (
      topic === "all" || (topic === "deadlines" && (item.deadline || item.category === "application_deadline"))
      || (topic === "important" && item.priority === "high")
      || (topic === "learning" && learningCategories.has(item.category))
      || (topic === "education" && (item.id.startsWith("education:") || item.id.startsWith("deadline:")))
    )))
  ));
  const categories = [...new Set((counts?.items || []).map((item) => item.category))];
  const checkedAt = formatUpdateDate(data?.refreshed_at);

  useEffect(() => {
    if (view === "inbox") return undefined;
    const controller = new AbortController();
    setPending(true);
    setActionError("");
    const request = view === "history"
      ? getNotificationHistory(offset, { signal: controller.signal })
      : getNotificationPreferences({ signal: controller.signal });
    request.then((result) => {
      if (controller.signal.aborted) return;
      if (view === "history") setHistory(result);
      else setPreferences(result);
    }).catch((failure) => {
      if (!controller.signal.aborted) setActionError(failure.message || "Notification settings could not be loaded.");
    }).finally(() => {
      if (!controller.signal.aborted) setPending(false);
    });
    return () => controller.abort();
  }, [view, offset]);

  function switchView(nextView) {
    setActionError("");
    setFeedback("");
    setCategory("");
    setPending(false);
    setOffset(0);
    setView(nextView);
  }

  async function runAction(action) {
    setPending(true);
    setActionError("");
    setFeedback("");
    try {
      setFeedback(await action());
      notifyStudentNotificationsChanged();
    } catch (failure) {
      setActionError(failure.message || "This change could not be saved.");
    } finally {
      setPending(false);
    }
  }

  function archive(id, archived) {
    return runAction(async () => {
      await setNotificationArchived(id, archived);
      if (!archived) setHistory(await getNotificationHistory(offset));
      return archived ? "Notification archived." : "Notification restored.";
    });
  }

  function savePreferences() {
    return runAction(async () => {
      setPreferences(await saveNotificationPreferences(preferences));
      return "Notification preferences saved.";
    });
  }

  return (
    <StudentLayout className="student-updates-page">
      <header className="cc-page-header">
        <div><h1>Notifications</h1><p>Career news, verified education updates and deadline reminders for your profile.</p></div>
        <Link className="cc-btn secondary" to="/education-updates">Education updates</Link>
      </header>
      <div className="student-inbox-filter" role="group" aria-label="Notification areas">
        {[["inbox", "Inbox"], ["history", "Archived"], ["preferences", "Preferences"]].map(([key, label]) => (
          <button key={key} type="button" aria-pressed={view === key} disabled={pending}
            onClick={() => switchView(key)}>{label}</button>
        ))}
      </div>
      {actionError && <p className="student-updates-status warning" role="alert">{actionError}</p>}
      {feedback && <p className="student-updates-status" role="status">{feedback}</p>}
      {pending && <p className="student-update-source" role="status">Working…</p>}
      {view === "preferences" ? (
        <section className="cc-card student-updates-card" aria-labelledby="notification-preferences">
          <h2 id="notification-preferences">Preferences</h2>
          {preferences && <Preferences value={preferences} onChange={setPreferences} onSave={savePreferences} busy={pending} />}
          <NotificationChannels />
        </section>
      ) : (
        <section className="cc-card student-updates-card" aria-labelledby="inbox-heading">
          <div className="student-updates-heading">
            <h2 id="inbox-heading">{view === "inbox" ? "Inbox" : "Archived notifications"}</h2>
            {view === "inbox" && data && <span className="student-updates-count" aria-live="polite">{data.unread_count} unread</span>}
          </div>
          {view === "inbox" && (
            <>
              {checkedAt && <p className="student-update-source">Sources checked <time dateTime={data.refreshed_at}>{checkedAt}</time></p>}
              {data?.career_focus && <p className="student-update-source">Updates for {data.career_focus}</p>}
              <NotificationStatus data={data} loading={loading} error={error} />
              {readError && <p className="student-updates-status warning" role="alert">{readError}</p>}
              <div className="cc-actions">
                <button className="cc-btn secondary" type="button" disabled={loading} onClick={() => { void refresh(); }}>
                  <FaSyncAlt aria-hidden="true" /> Refresh
                </button>
                {unreadIds.length > 0 && (
                  <button className="cc-btn" type="button" disabled={reading} onClick={() => { void markRead(unreadIds); }}>Mark all as read</button>
                )}
              </div>
              <div className="student-inbox-filter" role="group" aria-label="Notification topics">
                {[["all", "All"], ["education", "Education"], ["learning", "Learning"], ["deadlines", "Deadlines"], ["important", "Important"]].map(([key, label]) =>
                  <button key={key} type="button" aria-pressed={topic === key} onClick={() => { setTopic(key); setCategory(""); }}>{label}</button>)}
              </div>
            </>
          )}
          {categories.length > 0 && (
            <div className="education-filters">
              <label>Category<select value={category} onChange={(event) => setCategory(event.target.value)}>
                <option value="">All categories</option>
                {categories.map((key) => <option value={key} key={key}>{NOTIFICATION_CATEGORIES[key] || "App update"}</option>)}
              </select></label>
              {view === "inbox" && <label className="education-option">
                <input type="checkbox" checked={unreadOnly} onChange={(event) => setUnreadOnly(event.target.checked)} /> Unread only
              </label>}
            </div>
          )}
          {counts && items.length === 0 && !pending && (
            <div className="student-updates-empty"><FaBell aria-hidden="true" /><p>No notifications match this view.</p></div>
          )}
          {items.length > 0 && <NotificationItems items={items} reading={reading || pending}
            onRead={view === "inbox" ? markRead : undefined}
            onArchive={view === "inbox" ? (id) => archive(id, true) : undefined}
            onRestore={view === "history" ? (id) => archive(id, false) : undefined} />}
          {view === "history" && history && (offset > 0 || history.has_more) && (
            <nav className="cc-actions" aria-label="Archive pages">
              <button type="button" className="cc-btn secondary" disabled={pending || offset === 0}
                onClick={() => { setCategory(""); setOffset(Math.max(0, offset - 40)); }}>Previous</button>
              <button type="button" className="cc-btn secondary" disabled={pending || !history.has_more}
                onClick={() => { setCategory(""); setOffset(offset + 40); }}>Next</button>
            </nav>
          )}
        </section>
      )}
    </StudentLayout>
  );
}
