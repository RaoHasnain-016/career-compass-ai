import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { LearningArtwork, learningFormatLabel } from "../../components/LearningRail";
import { get } from "../../services/api";
import { webResourceUrl } from "../../services/learningLinks";
import {
  createLearningCourse, discoverLearningPlaylists, getAdminLearningCourses, importLearningPlaylist,
  refreshLearningCourse, reviewLearningCourse, updateLearningCourse,
} from "../../services/learningService";
import { AdminDataState, AdminPage, AdminSearch, AdminTable, includesSearch, useAdminData } from "./AdminData";
import LearningSync from "./LearningSync";

const formats = ["course", "playlist", "path", "project", "article", "video"];
const difficulties = ["beginner", "intermediate", "advanced"];
const verificationLabels = {
  verified: "Provider verified", reviewed: "Reviewed", unverified: "Needs review",
  expired: "Expired", broken: "Source unavailable",
};
const listFields = [
  ["skills", "Skills"], ["career_fields", "Career fields"], ["academic_levels", "Education stages"],
  ["prerequisites", "Prerequisites"], ["outcomes", "Learning outcomes"],
];

function getAdminCatalog() {
  return getAdminLearningCourses().then(({ items }) => items);
}

const getLearningOverview = () => get("/learning/admin/overview");

function lessonDraft(lesson = {}) {
  return {
    localKey: lesson.id || crypto.randomUUID(),
    id: lesson.id, title: lesson.title || "", source_url: lesson.source_url || "",
    duration_minutes: lesson.duration_minutes || "", description: lesson.description || "",
    playbackProvider: lesson.playback?.provider || "", playbackUrl: lesson.playback?.url || "",
    playbackApproved: lesson.playback?.approved === true, captionsUrl: lesson.playback?.captions_url || "",
    captionsLanguage: lesson.playback?.captions_language || "",
  };
}

function formFields(course = {}) {
  return {
    title: course.title || "", provider: course.provider || "", source_url: course.source_url || "",
    description: course.description || "", category: course.category || "", difficulty: course.difficulty || "",
    format: course.format || "course", language: course.language || "", duration_minutes: course.duration_minutes || "",
    thumbnail_url: course.thumbnail_url || "", price: course.is_free === true ? "free" : course.is_free === false ? "paid" : "",
    image_alt: course.image_alt || "", image_source: course.image_source || "", image_license: course.image_license || "",
    featured: Boolean(course.featured), foundation: Boolean(course.foundation),
    ...Object.fromEntries(listFields.map(([name]) => [name, (course[name] || []).join("\n")])),
  };
}

function TextField({ name, label, fields, change, wide = false, type = "text", ...props }) {
  return (
    <label className={wide ? "wide" : undefined}>{label}
      <input className="cc-input" name={name} value={fields[name]} type={type} onChange={(event) => change(name, event.target.value)} {...props} />
    </label>
  );
}

function TextArea({ name, label, fields, change, wide = false, ...props }) {
  return (
    <label className={wide ? "wide" : undefined}>{label}
      <textarea className="cc-textarea" name={name} value={fields[name]} onChange={(event) => change(name, event.target.value)} {...props} />
    </label>
  );
}

function LessonEditor({ lessons, setLessons, busy }) {
  function change(index, field, value) {
    setLessons((current) => current.map((lesson, position) => index === position ? { ...lesson, [field]: value } : lesson));
  }
  function move(index, offset) {
    setLessons((current) => {
      const next = [...current];
      const destination = index + offset;
      [next[index], next[destination]] = [next[destination], next[index]];
      return next;
    });
  }
  return (
    <div className="learning-lesson-admin">
      <h3>Ordered lessons</h3>
      {lessons.map((lesson, index) => (
        <fieldset key={lesson.localKey}>
          <legend>Lesson {index + 1}</legend>
          <div className="learning-admin-fields">
            <label>Title<input className="cc-input" required maxLength={240} value={lesson.title} onChange={(event) => change(index, "title", event.target.value)} /></label>
            <label>Source URL<input className="cc-input" type="url" required value={lesson.source_url} onChange={(event) => change(index, "source_url", event.target.value)} /></label>
            <label>Duration in minutes<input className="cc-input" type="number" min="1" max="10000" value={lesson.duration_minutes} onChange={(event) => change(index, "duration_minutes", event.target.value)} /></label>
            <label className="wide">Description<textarea className="cc-textarea" maxLength={3000} value={lesson.description} onChange={(event) => change(index, "description", event.target.value)} /></label>
            <label>Video playback
              <select className="cc-select" value={lesson.playbackProvider} onChange={(event) => {
                const provider = event.target.value;
                setLessons((current) => current.map((row, position) => index === position ? {
                  ...row, playbackProvider: provider, playbackUrl: "", playbackApproved: false, captionsUrl: "", captionsLanguage: "",
                } : row));
              }}>
                <option value="">Provider page only</option>
                <option value="youtube">YouTube embed</option>
                <option value="vimeo">Vimeo embed</option>
                <option value="html5">Authorized MP4 or WebM</option>
              </select>
            </label>
            {lesson.playbackProvider && <>
              <label>Video URL<input className="cc-input" type="url" required maxLength={2000} value={lesson.playbackUrl}
                onChange={(event) => setLessons((current) => current.map((row, position) => position === index ? {
                  ...row, playbackUrl: event.target.value, playbackApproved: false,
                } : row))} /></label>
              {lesson.playbackProvider === "html5" && <>
                <label>WebVTT captions URL (optional)<input className="cc-input" type="url" maxLength={2000} value={lesson.captionsUrl}
                  onChange={(event) => change(index, "captionsUrl", event.target.value)} /></label>
                <label>Captions language<input className="cc-input" maxLength={32} placeholder="en" value={lesson.captionsLanguage}
                  required={Boolean(lesson.captionsUrl)} disabled={!lesson.captionsUrl}
                  onChange={(event) => change(index, "captionsLanguage", event.target.value)} /></label>
              </>}
              <label className="wide"><span><input type="checkbox" required checked={lesson.playbackApproved}
                onChange={(event) => change(index, "playbackApproved", event.target.checked)} /> The publisher allows this video to play inside Career Compass AI.</span></label>
            </>}
          </div>
          <div className="cc-actions">
            <button type="button" className="cc-btn secondary" onClick={() => move(index, -1)} disabled={!index || busy}>Move up</button>
            <button type="button" className="cc-btn secondary" onClick={() => move(index, 1)} disabled={index === lessons.length - 1 || busy}>Move down</button>
            <button type="button" className="cc-btn secondary" onClick={() => setLessons((current) => current.filter((_, position) => position !== index))} disabled={busy}>Remove lesson</button>
          </div>
        </fieldset>
      ))}
      <button type="button" className="cc-btn secondary" disabled={busy} onClick={() => setLessons((current) => [...current, lessonDraft()])}>Add lesson</button>
    </div>
  );
}

function CourseEditor({ course, busy, onSave, onClose }) {
  const imported = course?.provenance === "youtube";
  const [fields, setFields] = useState(() => formFields(course || undefined));
  const [lessons, setLessons] = useState(() => (course?.lessons || []).map(lessonDraft));
  const change = (name, value) => setFields((current) => ({ ...current, [name]: value }));
  const input = { fields, change };

  function save(event) {
    event.preventDefault();
    const values = {
      category: fields.category,
      difficulty: fields.difficulty || null,
      featured: fields.featured,
      foundation: fields.foundation,
      image_alt: fields.image_alt || null,
      image_source: fields.image_source || null,
      image_license: fields.image_license || null,
      ...Object.fromEntries(listFields.map(([field]) => [field, fields[field].split("\n").map((value) => value.trim()).filter(Boolean)])),
    };
    if (!imported) Object.assign(values, {
      title: fields.title, provider: fields.provider, source_url: fields.source_url, format: fields.format,
      description: fields.description || null, language: fields.language || null, thumbnail_url: fields.thumbnail_url || null,
      duration_minutes: fields.duration_minutes ? Number(fields.duration_minutes) : null,
      is_free: fields.price ? fields.price === "free" : null,
      lessons: lessons.map(({ id, title, source_url, duration_minutes, description, playbackProvider, playbackUrl, playbackApproved, captionsUrl, captionsLanguage }) => ({
        ...(id && { id }), title, source_url, description: description || null,
        duration_minutes: duration_minutes ? Number(duration_minutes) : null,
        playback: playbackProvider ? {
          provider: playbackProvider, url: playbackUrl, approved: playbackApproved,
          ...(playbackProvider === "html5" && captionsUrl && { captions_url: captionsUrl, captions_language: captionsLanguage }),
        } : null,
      })),
    });
    onSave(values);
  }

  return (
    <form className="cc-card" onSubmit={save}>
      <h2>{course ? "Edit " + course.title : "Add learning item"}</h2>
      {imported && <p>YouTube supplies the title, links, and lessons. Refresh the playlist when the provider updates it.</p>}
      <div className="learning-admin-fields">
        {!imported && <>
          <TextField label="Title" name="title" required maxLength={240} {...input} />
          <TextField label="Provider" name="provider" required maxLength={100} {...input} />
          <TextField label="Source URL" name="source_url" type="url" required maxLength={2000} {...input} />
          <label>Format
            <select className="cc-select" value={fields.format} onChange={(event) => change("format", event.target.value)}>
              {formats.map((value) => <option value={value} key={value}>{learningFormatLabel(value)}</option>)}
            </select>
          </label>
          <TextField label="Language" name="language" maxLength={40} {...input} />
          <TextField label="Duration in minutes" name="duration_minutes" type="number" min="1" max="100000" {...input} />
          <label>Cost
            <select className="cc-select" value={fields.price} onChange={(event) => change("price", event.target.value)}>
              <option value="">Unknown</option><option value="free">Free</option><option value="paid">Paid</option>
            </select>
          </label>
          <TextArea label="Description" name="description" maxLength={10000} wide {...input} />
        </>}
        <TextField label="Category" name="category" maxLength={100} required {...input} />
        <label>Difficulty
          <select className="cc-select" value={fields.difficulty} onChange={(event) => change("difficulty", event.target.value)}>
            <option value="">Unspecified</option>{difficulties.map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>
        {listFields.map(([name, label]) => <TextArea key={name} label={label + " (one per line)"} name={name} {...input} />)}
        {["foundation", "featured"].map((name) => (
          <label className="learning-admin-check" key={name}><input type="checkbox" checked={fields[name]} onChange={(event) => change(name, event.target.checked)} />
            {name === "foundation" ? "Foundation learning" : "Featured item"}
          </label>
        ))}
      </div>
      <fieldset className="learning-artwork-editor">
        <legend>Course artwork</legend>
        <LearningArtwork item={{ ...fields, id: course?.id }} decorative hideLabel />
        <div className="learning-admin-fields">
          {!imported && <TextField label="Thumbnail URL" name="thumbnail_url" type="url" maxLength={2000} wide {...input} />}
          <TextField label="Alt text" name="image_alt" maxLength={240} wide {...input} />
          <TextField label="Image source" name="image_source" maxLength={200} {...input} />
          <TextField label="License or permitted use" name="image_license" maxLength={240} {...input} />
        </div>
      </fieldset>
      {imported ? <p>{course.lesson_count || 0} provider lessons in playlist order.</p> : <LessonEditor lessons={lessons} setLessons={setLessons} busy={busy} />}
      <div className="cc-actions">
        <button type="submit" className="cc-btn" disabled={busy}>{busy ? "Saving…" : course ? "Save changes" : "Create draft"}</button>
        <button type="button" className="cc-btn secondary" onClick={onClose} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}

function PlaylistDiscovery({ busy, onImport }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");

  async function search(event) {
    event.preventDefault();
    const term = query.trim();
    if (term.length < 2) return;
    setSearching(true);
    setError("");
    setResult(null);
    try {
      const { items } = await discoverLearningPlaylists(term);
      setResult(items);
    } catch (failure) {
      setError(failure?.status === 503 ? "YouTube discovery is unavailable in this environment." : "YouTube discovery could not complete. Try again later.");
    } finally {
      setSearching(false);
    }
  }

  return (
    <section className="cc-card" aria-labelledby="learning-admin-discovery">
      <h2 id="learning-admin-discovery">Discover YouTube playlists</h2>
      <form className="learning-search-field" role="search" aria-label="Find YouTube playlists" onSubmit={search}>
        <label>Topic<input type="search" className="cc-input" required minLength={2} maxLength={150} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <button className="cc-btn" type="submit" disabled={searching}>{searching ? "Searching…" : "Search YouTube"}</button>
      </form>
      {error && <p className="cc-status" role="alert">{error}</p>}
      {result?.length === 0 && <p role="status">No public playlists matched this search.</p>}
      {result?.length > 0 && (
        <ul className="learning-discovery-list">
          {result.map((candidate) => {
            const url = webResourceUrl(candidate.source_url);
            return <li key={candidate.playlist_id}>
              <div>
                <strong>{candidate.title}</strong>
                <p>{candidate.provider}</p>
                {url && <a className="learning-text-link" href={url} target="_blank" rel="noopener noreferrer">Review on YouTube</a>}
              </div>
              <button type="button" className="cc-btn secondary" disabled={Boolean(busy)} onClick={() => onImport(candidate.playlist_id)}>Import as draft</button>
            </li>;
          })}
        </ul>
      )}
    </section>
  );
}

export default function ManageLearning() {
  const result = useAdminData(getAdminCatalog);
  const overview = useAdminData(getLearningOverview);
  const [query, setQuery] = useState("");
  const [verification, setVerification] = useState("");
  const [provider, setProvider] = useState("");
  const [category, setCategory] = useState("");
  const [editor, setEditor] = useState(null);
  const [review, setReview] = useState(null);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState({ text: "", error: false });
  const editorRegion = useRef(null);
  const courses = (result.data || []).filter((course) =>
    includesSearch(query, course.title, course.provider, course.category)
    && (!verification || course.verification_status === verification)
    && (!provider || course.provider === provider)
    && (!category || course.category === category)
  );

  function openEditor(course) {
    setEditor({ course });
    requestAnimationFrame(() => editorRegion.current?.focus());
  }

  async function execute(key, operation, message) {
    if (busy) return;
    setBusy(key);
    setNotice({ text: "", error: false });
    try {
      const updated = await operation();
      result.setData((current) => (current || []).some((item) => item.id === updated.id)
        ? current.map((item) => item.id === updated.id ? updated : item)
        : [updated, ...(current || [])]);
      overview.refresh();
      setNotice({ text: message, error: false });
      return updated;
    } catch (error) {
      const detail = error?.data?.detail;
      setNotice({
        text: typeof detail === "string" && detail.length < 300 ? detail : "This catalog change could not be saved. Please try again.",
        error: true,
      });
      if (key === "refresh") { result.refresh(); overview.refresh(); }
    } finally {
      setBusy("");
    }
  }

  async function save(values) {
    const current = editor.course;
    const updated = await execute("save", () => current ? updateLearningCourse(current.id, values) : createLearningCourse(values), current ? "Learning item updated." : "Draft created.");
    if (updated) setEditor(null);
  }

  return (
    <AdminPage title="Learning content" description="Manage courses, playlists, lessons, and source review.">
      <div className="learning-admin">
        <div className="cc-actions">
          <button className="cc-btn" type="button" disabled={Boolean(busy)} onClick={() => openEditor(null)}>Add learning item</button>
          <Link className="cc-btn secondary" to="/admin/resources">Legacy resources</Link>
        </div>
        {overview.data && (
          <section className="cc-card" aria-labelledby="catalog-health">
            <div className="learning-section-heading"><h2 id="catalog-health">Catalog health</h2></div>
            <dl className="admin-metrics">
              <div><dt>Published</dt><dd>{overview.data.publication.published}</dd></div>
              <div><dt>Drafts</dt><dd>{overview.data.publication.draft}</dd></div>
              <div><dt>Expired</dt><dd>{overview.data.verification.expired}</dd></div>
              <div><dt>Unavailable sources</dt><dd>{overview.data.verification.broken}</dd></div>
            </dl>
          </section>
        )}
        <LearningSync />
        {notice.text && <p className="cc-status" role={notice.error ? "alert" : "status"}>{notice.text}</p>}
        {editor && <div tabIndex={-1} ref={editorRegion}><CourseEditor key={editor.course?.id || "new"} course={editor.course} busy={busy === "save"} onSave={save} onClose={() => setEditor(null)} /></div>}
        {review && (
          <form className="cc-card" onSubmit={async (event) => {
            event.preventDefault();
            const updated = await execute("review", () => reviewLearningCourse(review.id), "Source review recorded.");
            if (updated) setReview(null);
          }}>
            <h2>Review {review.title}</h2>
            {webResourceUrl(review.source_url) && <a className="learning-text-link" href={webResourceUrl(review.source_url)} target="_blank" rel="noopener noreferrer">Open provider source</a>}
            {review.lessons?.length > 0 && <ul>{review.lessons.map((lesson) => <li key={lesson.id}>{webResourceUrl(lesson.source_url) ? <a className="learning-text-link" href={webResourceUrl(lesson.source_url)} target="_blank" rel="noopener noreferrer">{lesson.title}</a> : lesson.title}</li>)}</ul>}
            <label><input type="checkbox" required /> I reviewed the provider source and lesson links.</label>
            <div className="cc-actions">
              <button className="cc-btn" type="submit" disabled={Boolean(busy)}>Record source review</button>
              <button className="cc-btn secondary" type="button" disabled={Boolean(busy)} onClick={() => setReview(null)}>Cancel</button>
            </div>
          </form>
        )}
        <div className="learning-admin-catalog-filters">
          <AdminSearch id="learning-admin-filter" label="Search catalog" value={query} onChange={setQuery} />
          <label>Source status<select className="cc-select" value={verification} onChange={(event) => setVerification(event.target.value)}>
            <option value="">Any status</option>{Object.entries(verificationLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          {overview.data?.providers?.length > 0 && <label>Provider<select className="cc-select" value={provider} onChange={(event) => setProvider(event.target.value)}>
            <option value="">Any provider</option>{overview.data.providers.map(({ name }) => <option key={name}>{name}</option>)}
          </select></label>}
          {overview.data?.categories?.length > 0 && <label>Category<select className="cc-select" value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">Any category</option>{overview.data.categories.map(({ name }) => <option key={name}>{name}</option>)}
          </select></label>}
        </div>
        <AdminDataState {...result} empty={!courses.length && (query.trim() || verification || provider || category ? "No learning items match these filters." : "No learning drafts or published items yet.")}>
          <AdminTable label="Learning content catalog" columns={["Item", "Source review", "Publication", "Actions"]}>
            {courses.map((course) => {
              const imported = course.provenance === "youtube";
              const reviewed = course.verification_status === "verified" || course.verification_status === "reviewed";
              return (
                <tr key={course.id}>
                  <td>
                    <strong>{course.title}</strong>
                    <p>{learningFormatLabel(course.format)} · {course.provider} · {course.category}</p>
                  </td>
                  <td>{verificationLabels[course.verification_status] || verificationLabels.unverified}
                    {course.last_verified_at && <p><time dateTime={course.last_verified_at}>{new Date(course.last_verified_at).toLocaleDateString()}</time></p>}
                  </td>
                  <td>{course.publication_status}{course.featured && <p>Featured</p>}</td>
                  <td className="learning-admin-actions">
                    <button type="button" className="cc-btn secondary" disabled={Boolean(busy)} onClick={() => openEditor(course)}>Edit</button>
                    {imported
                      ? <button type="button" className="cc-btn secondary" disabled={Boolean(busy)} onClick={() => execute("refresh", () => refreshLearningCourse(course.id), "Playlist updated from YouTube.")}>Refresh</button>
                      : <button type="button" className="cc-btn secondary" disabled={Boolean(busy)} onClick={() => setReview(course)}>Review source</button>}
                    {course.publication_status !== "published" && reviewed && course.lesson_count > 0 && <button type="button" className="cc-btn" disabled={Boolean(busy)} onClick={() => execute("publish", () => updateLearningCourse(course.id, { publication_status: "published" }), "Learning item published.")}>Publish</button>}
                    {course.publication_status !== "archived" && <button type="button" className="cc-btn secondary" disabled={Boolean(busy)} onClick={() => execute("archive", () => updateLearningCourse(course.id, { publication_status: "archived" }), "Learning item archived.")}>Archive</button>}
                  </td>
                </tr>
              );
            })}
          </AdminTable>
        </AdminDataState>
        <PlaylistDiscovery busy={busy} onImport={(id) => execute("import", () => importLearningPlaylist(id), "Playlist imported as a draft.")} />
      </div>
    </AdminPage>
  );
}
