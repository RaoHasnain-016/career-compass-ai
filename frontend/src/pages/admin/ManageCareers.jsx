import { useState } from "react";
import { Link } from "react-router-dom";
import { archiveCareer, createCareer, readAdminCareers, updateCareer } from "../../services/adminService";
import { AdminDataState, AdminPage, AdminSearch, AdminTable, includesSearch, useAdminData } from "./AdminData";

const blank = { title: "", field: "", overview: "", required_education: "", required_skills: "", required_subjects: "", related_interests: "", minimum_marks: "", future_scope: "", difficulty_level: "", status: true };
const split = (value) => value.split(/[,\n]/).map((part) => part.trim()).filter(Boolean);

function CareerEditor({ initial, busy, onSave, onCancel }) {
  const [form, setForm] = useState(() => initial ? {
    ...initial, required_skills: (initial.required_skills || []).join("\n"), required_subjects: (initial.required_subjects || []).join("\n"),
    related_interests: (initial.related_interests || []).join("\n"), minimum_marks: initial.minimum_marks ?? "",
  } : blank);
  const change = (key, value) => setForm((state) => ({ ...state, [key]: value }));
  return <form className="cc-card admin-editor" onSubmit={(event) => {
    event.preventDefault();
    onSave({ ...form, required_skills: split(form.required_skills), required_subjects: split(form.required_subjects), related_interests: split(form.related_interests), minimum_marks: form.minimum_marks === "" ? null : Number(form.minimum_marks) });
  }}>
    <h2>{initial ? "Edit career" : "Add career"}</h2>
    <div className="admin-editor-grid">
      {[["title", "Career title", true], ["field", "Career field", true], ["required_education", "Required education", true], ["difficulty_level", "Difficulty level"], ["minimum_marks", "Minimum marks", false, "number"]].map(([key, label, required, type]) => <label key={key}>{label}<input className="cc-input" required={required} type={type || "text"} min={type === "number" ? 0 : undefined} max={type === "number" ? 100 : undefined} value={form[key] ?? ""} onChange={(event) => change(key, event.target.value)} /></label>)}
      {[["overview", "Overview"], ["required_skills", "Required skills (one per line)"], ["required_subjects", "Relevant subjects (one per line)"], ["related_interests", "Related interests (one per line)"], ["future_scope", "Future scope"]].map(([key, label]) => <label className="wide" key={key}>{label}<textarea className="cc-textarea" required={key === "overview"} value={form[key] ?? ""} onChange={(event) => change(key, event.target.value)} /></label>)}
      <label className="admin-checkbox"><input type="checkbox" checked={Boolean(form.status)} onChange={(event) => change("status", event.target.checked)} /> Published and available to students</label>
    </div>
    <div className="cc-actions"><button className="cc-btn" disabled={busy}>{busy ? "Saving…" : "Save career"}</button><button className="cc-btn secondary" type="button" disabled={busy} onClick={onCancel}>Cancel</button></div>
  </form>;
}

export default function ManageCareers() {
  const result = useAdminData(readAdminCareers);
  const [query, setQuery] = useState("");
  const [editor, setEditor] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const careers = result.data?.filter(({ title, field }) => includesSearch(query, title, field)) || [];
  async function save(values) {
    setBusy(true); setNotice("");
    try {
      const response = editor ? await updateCareer(editor.career_id, values) : await createCareer(values);
      const career = response.career;
      result.setData((items) => editor ? items.map((item) => item.career_id === career.career_id ? career : item) : [career, ...(items || [])]);
      setEditor(undefined); setNotice("Career catalog saved.");
    } catch (error) { setNotice(error.message || "Could not save this career."); }
    finally { setBusy(false); }
  }
  async function setPublication(career) {
    const status = !career.status;
    if (!status && !window.confirm(`Archive ${career.title}? Existing student records will be preserved.`)) return;
    setBusy(true); setNotice("");
    try {
      if (status) await updateCareer(career.career_id, { status }); else await archiveCareer(career.career_id);
      result.setData((items) => items.map((item) => item.career_id === career.career_id ? { ...item, status } : item)); setNotice(status ? "Career restored and published." : "Career archived.");
    } catch (error) { setNotice(error.message || "Could not update this career."); }
    finally { setBusy(false); }
  }
  return <AdminPage title="Career catalog" description="Create, edit, and archive career paths available to students.">
    <div className="cc-actions"><button className="cc-btn" type="button" onClick={() => setEditor(null)}>Add career</button></div>
    {notice && <p className="cc-status" role="status">{notice}</p>}
    {editor !== undefined && <CareerEditor key={editor?.career_id || "new"} initial={editor} busy={busy} onSave={save} onCancel={() => setEditor(undefined)} />}
    <AdminSearch id="career-filter" label="Search by career or field" value={query} onChange={setQuery} />
    <AdminDataState {...result} empty={!careers.length && (query.trim() ? "No careers match this search." : "There are no active careers.")}>
      <AdminTable label="Career catalog" columns={["Career", "Field", "Required education", "Status", "Actions"]}>
        {careers.map((career) => <tr key={career.career_id}>
          <td><Link to={`/career/${encodeURIComponent(career.career_id)}`}>{career.title}</Link></td><td>{career.field || "Unspecified"}</td><td>{career.required_education || "Unspecified"}</td><td>{career.status ? "Published" : "Archived"}</td>
          <td className="admin-row-actions"><Link to={`/admin/roadmaps?careerId=${encodeURIComponent(career.career_id)}`}>Roadmap</Link><button className="cc-btn secondary" type="button" disabled={busy} onClick={() => setEditor(career)}>Edit</button><button className="cc-btn secondary" type="button" disabled={busy} onClick={() => setPublication(career)}>{career.status ? "Archive" : "Restore"}</button></td>
        </tr>)}
      </AdminTable>
    </AdminDataState>
  </AdminPage>;
}
