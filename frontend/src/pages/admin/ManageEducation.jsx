import { useEffect, useState } from "react";
import StudentUpdateLink from "../../components/StudentUpdateLink";
import { formatUpdateDate } from "../../components/NotificationItems";
import AdminLayout from "../../layouts/AdminLayout";
import {
  EDUCATION_CATEGORIES, EDUCATION_STAGES, checkAdminAnnouncement, checkEducationSource, getAdminAnnouncements,
  getEducationSources, refreshHecAnnouncements, reviewAdminAnnouncement,
  writeAdminAnnouncement, writeEducationSource,
} from "../../services/studentUpdatesService";
import "../../styles/student-updates.css";

const sourceDefaults = { name: "", url: "", country: "Pakistan", enabled: true };
const announcementDefaults = {
  source_id: "", title: "", summary: "", category: "announcement", url: "", application_url: "", organization: "",
  country: "", location: "", eligibility: "", academic_levels: [], fields: [], institution: "",
  qualifications: [], tags: [], published_at: "", deadline: "",
};
const reviewActions = {
  publish: "Approve and publish", reject: "Reject", mark_broken: "Mark source link broken", return_to_draft: "Return to draft",
};
const announcementFields = [
  ["title", "Title", 180], ["url", "Official notice URL", 1500], ["application_url", "Official application URL (optional)", 1500],
  ["organization", "Organization", 160], ["country", "Audience country (blank for any)", 80],
  ["location", "Location or delivery method", 120], ["institution", "Required current institution (optional)", 160],
];

function sourcePayload(value) {
  return { name: value.name, url: value.url, country: value.country, enabled: value.enabled };
}

function announcementPayload(value) {
  const { id, ...payload } = value;
  const published = value.published_at.trim();
  if (published && !/(?:Z|[+-]\d{2}:\d{2})$/.test(published)) {
    throw new Error("Include the source's time offset, such as +05:00, or use Z for UTC.");
  }
  return {
    ...payload, published_at: published ? new Date(published).toISOString() : null,
    deadline: value.deadline || null, application_url: value.application_url.trim() || null,
    qualifications: value.qualifications.filter(Boolean),
    tags: value.tags.filter(Boolean),
  };
}

function SourceSyncReport({ sync }) {
  const labels = { live: "Refreshed", waiting: "Waiting for first refresh", refreshing: "Refreshing", retry_scheduled: "Retry scheduled", paused: "Paused" };
  return (
    <dl aria-label="Feed synchronization">
      <div><dt>Refresh status</dt><dd>{labels[sync.status] || "Unknown"}</dd></div>
      {sync.last_success_at && <div><dt>Last success</dt><dd><time dateTime={sync.last_success_at}>{formatUpdateDate(sync.last_success_at)}</time></dd></div>}
      {sync.last_failure_at && <div><dt>Last failure</dt><dd><time dateTime={sync.last_failure_at}>{formatUpdateDate(sync.last_failure_at)}</time></dd></div>}
      {sync.next_attempt_at && <div><dt>Next check</dt><dd><time dateTime={sync.next_attempt_at}>{formatUpdateDate(sync.next_attempt_at)}</time></dd></div>}
      {sync.counts && <div><dt>Last successful run</dt><dd>{sync.counts.added} added · {sync.counts.duplicates} existing or duplicate · {sync.counts.rejected} rejected</dd></div>}
    </dl>
  );
}

function SourceForm({ value, setValue, onSubmit, busy }) {
  return (
    <form className="cc-card education-admin-form" onSubmit={onSubmit}>
      <h2>{value.id ? "Edit source" : "Register a source"}</h2>
      <label>Publisher name<input required minLength={2} maxLength={160} value={value.name} onChange={(event) => setValue({ ...value, name: event.target.value })} /></label>
      <label>Official HTTPS URL<input type="url" required maxLength={1500} value={value.url} disabled={value.access_method === "public_api"} onChange={(event) => setValue({ ...value, url: event.target.value })} /></label>
      <label>Publisher country<input required minLength={2} maxLength={80} value={value.country} onChange={(event) => setValue({ ...value, country: event.target.value })} /></label>
      <label className="education-option"><input type="checkbox" checked={value.enabled} onChange={(event) => setValue({ ...value, enabled: event.target.checked })} /> Enabled</label>
      <div className="cc-actions">
        <button className="cc-btn" type="submit" disabled={busy}>Save source</button>
        {value.id && <button type="button" className="cc-btn secondary" onClick={() => setValue(sourceDefaults)}>Cancel</button>}
      </div>
    </form>
  );
}

function AnnouncementForm({ value, setValue, sources, fields, onSubmit, busy }) {
  function binding(key) {
    return { value: value[key], onChange: (event) => setValue({ ...value, [key]: event.target.value }) };
  }

  return (
    <form className="cc-card education-admin-form" onSubmit={onSubmit}>
      <h2>{value.id ? "Edit announcement draft" : "Create announcement draft"}</h2>
      <label>Source<select required {...binding("source_id")}>
        <option value="">Select a registered source</option>
        {sources.map((source) => <option key={source.id} value={source.id}>{source.name}{source.enabled ? "" : " (disabled)"}</option>)}
      </select></label>
      <label>Category<select {...binding("category")}>
        {Object.entries(EDUCATION_CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      {announcementFields.map(([key, label, length]) => (
        <label key={key}>{label}<input type={key.endsWith("url") ? "url" : "text"} required={key === "title" || key === "url"} maxLength={length} {...binding(key)} /></label>
      ))}
      <label>Summary<textarea required minLength={3} maxLength={1200} {...binding("summary")} /></label>
      <label>Eligibility from official notice<textarea maxLength={1200} {...binding("eligibility")} /></label>
      <label>Publication timestamp with offset (optional)<input placeholder="2026-12-04T09:00:00+05:00" {...binding("published_at")} /></label>
      <label>Application deadline from official notice (optional)<input type="date" {...binding("deadline")} /></label>
      <fieldset className="education-form-wide"><legend>Eligible stages (any if empty)</legend>
        <div className="education-choice-grid">
          {Object.entries(EDUCATION_STAGES).map(([key, label]) => (
            <label key={key} className="education-option"><input type="checkbox" checked={value.academic_levels.includes(key)}
              onChange={(event) => setValue({ ...value, academic_levels: event.target.checked
                ? [...value.academic_levels, key] : value.academic_levels.filter((level) => level !== key) })} />{label}</label>
          ))}
        </div>
      </fieldset>
      <label>Eligible fields (any if empty)<select multiple value={value.fields}
        onChange={(event) => setValue({ ...value, fields: Array.from(event.target.selectedOptions, (option) => option.value) })}>
        {fields.map((field) => <option key={field} value={field}>{field}</option>)}
      </select></label>
      <div>
        {["qualifications", "tags"].map((key) => (
          <label key={key}>{key === "qualifications" ? "Required qualifications" : "Tags"} (comma separated)
            <input value={value[key].join(",")} onChange={(event) => setValue({ ...value, [key]: event.target.value.split(",") })} />
          </label>
        ))}
      </div>
      <div className="cc-actions">
        <button className="cc-btn" type="submit" disabled={busy}>Save as draft</button>
        {value.id && <button type="button" className="cc-btn secondary" onClick={() => setValue(announcementDefaults)}>Cancel</button>}
      </div>
    </form>
  );
}

export default function ManageEducation() {
  const [tab, setTab] = useState("announcements");
  const [sources, setSources] = useState([]);
  const [announcements, setAnnouncements] = useState({ items: [], fields: [], has_more: false });
  const [source, setSource] = useState(sourceDefaults);
  const [announcement, setAnnouncement] = useState(announcementDefaults);
  const [review, setReview] = useState(null);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function refresh(page) {
    const [registered, content] = await Promise.all([getEducationSources(), getAdminAnnouncements(page)]);
    setSources(registered.items);
    setAnnouncements(content);
  }

  async function run(action) {
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const status = await action();
      if (status) setMessage(status);
    } catch (failure) {
      setError(failure.message || "The change could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { void run(() => refresh(offset)); }, [offset]);

  function editAnnouncement(item) {
    const normalized = Object.fromEntries(Object.keys(announcementDefaults).map((key) => [key, item[key] ?? announcementDefaults[key]]));
    setAnnouncement({ ...normalized, id: item.id });
    setReview(null);
    document.getElementById("education-announcement-form")?.scrollIntoView({ block: "start" });
  }

  return (
    <AdminLayout>
      <header className="cc-page-header">
        <div><h1>Education content</h1><p>Manage official sources and verify opportunities before publication.</p></div>
        <button className="cc-btn secondary" type="button" disabled={busy} onClick={() => { void run(async () => {
          const result = await refreshHecAnnouncements();
          await refresh(offset);
          if (!result.attempted) return "A new refresh is unavailable right now. See Sources for its status.";
          if (result.sync?.status === "retry_scheduled") return "The HEC source is unavailable. A retry has been scheduled.";
          return `Verified HEC entries checked: ${result.candidates_checked}. New notices: ${result.sync?.counts?.added ?? 0}.`;
        }); }}>Refresh HEC feed</button>
      </header>
      <div className="student-inbox-filter" role="group" aria-label="Education administration sections">
        <button type="button" aria-pressed={tab === "announcements"} onClick={() => setTab("announcements")}>Announcements</button>
        <button type="button" aria-pressed={tab === "sources"} onClick={() => setTab("sources")}>Sources</button>
      </div>
      {error && <p className="student-updates-status warning" role="alert">{error}</p>}
      {message && <p className="student-updates-status" role="status">{message}</p>}
      {busy && <p className="student-update-source" role="status">Working…</p>}
      {tab === "sources" ? (
        <>
          <SourceForm value={source} setValue={setSource} busy={busy} onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              await writeEducationSource(source.id, sourcePayload(source));
              setSource(sourceDefaults);
              await refresh(offset);
              return "Source saved.";
            });
          }} />
          <div className="education-feed">
            {sources.map((item) => (
              <article className="cc-card education-opportunity" key={item.id}>
                <h2>{item.name}</h2>
                <p>{item.country} · {item.enabled ? "Enabled" : "Disabled"} · {item.access_method === "public_api" ? "Official feed" : "Manual review"}</p>
                {item.sync && <SourceSyncReport sync={item.sync} />}
                <div className="cc-actions">
                  <StudentUpdateLink className="cc-btn secondary" url={item.url}>Open source</StudentUpdateLink>
                  <button type="button" className="cc-btn secondary" onClick={() => setSource(item)}>Edit</button>
                  {item.link_check_supported && <button type="button" className="cc-btn secondary" disabled={busy}
                    onClick={() => { void run(async () => {
                      const result = await checkEducationSource(item.id);
                      return result.reachable ? "Publisher responded successfully." : "Source reachability could not be verified. Check the link in a browser.";
                    }); }}>Check reachability</button>}
                </div>
              </article>
            ))}
          </div>
        </>
      ) : (
        <>
          <section id="education-announcement-form">
            <AnnouncementForm value={announcement} setValue={setAnnouncement} sources={sources} fields={announcements.fields}
              busy={busy} onSubmit={(event) => {
                event.preventDefault();
                void run(async () => {
                  await writeAdminAnnouncement(announcement.id, announcementPayload(announcement));
                  setAnnouncement(announcementDefaults);
                  await refresh(offset);
                  return "Draft saved. Review the official notice before publishing.";
                });
              }} />
          </section>
          {review && (
            <form id="education-announcement-review" className="cc-card education-admin-form" onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                await reviewAdminAnnouncement(review.id, { action: review.action, note: review.note });
                setReview(null);
                await refresh(offset);
                return "Review saved.";
              });
            }}>
              <h2>Review {review.title}</h2>
              <label>Decision<select value={review.action} onChange={(event) => setReview({ ...review, action: event.target.value })}>
                {Object.entries(reviewActions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select></label>
              <label>Verification or decision note<textarea required minLength={8} maxLength={500} value={review.note} onChange={(event) => setReview({ ...review, note: event.target.value })} /></label>
              <div className="cc-actions">
                <button type="submit" className="cc-btn" disabled={busy}>Save review</button>
                <button type="button" className="cc-btn secondary" onClick={() => setReview(null)}>Cancel</button>
              </div>
            </form>
          )}
          {!busy && announcements.items.length === 0 && <p className="student-updates-status">No announcements have been added.</p>}
          <div className="education-feed">
            {announcements.items.map((item) => (
              <article className="cc-card education-opportunity" key={item.id}>
                <h2>{item.title}</h2>
                <p className="student-update-source">{item.source} · {item.status}{item.last_verified_at ? ` · Last reviewed ${formatUpdateDate(item.last_verified_at)}` : ""}</p>
                <p>{item.summary}</p>
                {item.verification_note && <p className="student-update-source">{item.verification_note}</p>}
                <div className="cc-actions">
                  <StudentUpdateLink className="cc-btn secondary" url={item.url}>Open notice</StudentUpdateLink>
                  <button type="button" className="cc-btn secondary" disabled={busy} onClick={() => { void run(async () => {
                    const result = await checkAdminAnnouncement(item.id);
                    return result.reachable ? "The official notice responded. Check the content before approving."
                      : "The notice reachability could not be verified. Open the official link to review.";
                  }); }}>Check notice</button>
                  <button type="button" className="cc-btn secondary" onClick={() => editAnnouncement(item)}>Edit</button>
                  <button type="button" className="cc-btn" onClick={() => {
                    setReview({ id: item.id, title: item.title, action: "publish", note: "" });
                    window.requestAnimationFrame(() => document.getElementById("education-announcement-review")?.scrollIntoView({ block: "start" }));
                  }}>Review</button>
                </div>
              </article>
            ))}
          </div>
          {(offset > 0 || announcements.has_more) && <nav className="cc-actions" aria-label="Announcement pages">
            <button className="cc-btn secondary" type="button" disabled={busy || offset === 0} onClick={() => setOffset(offset - 30)}>Previous</button>
            <button className="cc-btn secondary" type="button" disabled={busy || !announcements.has_more} onClick={() => setOffset(offset + 30)}>Next</button>
          </nav>}
        </>
      )}
    </AdminLayout>
  );
}
