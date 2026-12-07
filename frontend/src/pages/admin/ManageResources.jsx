import { useState } from "react";
import { archiveResource, createResource, readAdminResources, updateResource } from "../../services/adminService";
import { webResourceUrl } from "../../services/learningLinks";
import { AdminDataState, AdminPage, AdminSearch, AdminTable, includesSearch, useAdminData } from "./AdminData";

const blank = { title: "", platform: "", url: "", skill: "", career_field: "", difficulty: "", resource_type: "", description: "", is_free: true, status: true };
function ResourceEditor({ initial, busy, onSave, onCancel }) {
  const [form, setForm] = useState(() => ({ ...blank, ...(initial || {}) }));
  const change = (key, value) => setForm((state) => ({ ...state, [key]: value }));
  return <form className="cc-card admin-editor" onSubmit={(event) => { event.preventDefault(); onSave(form); }}>
    <h2>{initial ? "Edit resource" : "Add resource"}</h2><div className="admin-editor-grid">
      {[["title", "Title"], ["platform", "Provider or platform"], ["url", "Resource URL", "url"], ["skill", "Skill or topic"], ["career_field", "Career field"], ["difficulty", "Difficulty"], ["resource_type", "Type"]].map(([key, label, type]) => <label key={key}>{label}<input className="cc-input" required={["title", "platform", "url", "skill"].includes(key)} maxLength={key === "url" ? 2000 : 150} type={type || "text"} value={form[key] || ""} onChange={(event) => change(key, event.target.value)} /></label>)}
      <label className="wide">Description<textarea className="cc-textarea" maxLength={4000} value={form.description || ""} onChange={(event) => change("description", event.target.value)} /></label>
      <label className="admin-checkbox"><input type="checkbox" checked={Boolean(form.is_free)} onChange={(event) => change("is_free", event.target.checked)} /> Free resource</label>
      <label className="admin-checkbox"><input type="checkbox" checked={Boolean(form.status)} onChange={(event) => change("status", event.target.checked)} /> Published and visible to students</label>
    </div><div className="cc-actions"><button className="cc-btn" disabled={busy}>{busy ? "Saving…" : "Save resource"}</button><button className="cc-btn secondary" type="button" disabled={busy} onClick={onCancel}>Cancel</button></div>
  </form>;
}

export default function ManageResources() {
  const result = useAdminData(readAdminResources);
  const [query, setQuery] = useState(""); const [editor, setEditor] = useState(undefined); const [busy, setBusy] = useState(false); const [notice, setNotice] = useState("");
  const resources = result.data?.filter((item) => includesSearch(query, item.title, item.platform, item.skill)) || [];
  async function save(values) {
    setBusy(true); setNotice("");
    try { const response = editor ? await updateResource(editor.resource_id, values) : await createResource(values); const resource = response.resource;
      result.setData((items) => editor ? items.map((item) => item.resource_id === resource.resource_id ? resource : item) : [resource, ...(items || [])]); setEditor(undefined); setNotice("Resource catalog saved.");
    } catch (error) { setNotice(error.message || "Could not save this resource."); } finally { setBusy(false); }
  }
  async function setPublication(item) {
    const status = !item.status;
    if (!status && !window.confirm(`Archive ${item.title}?`)) return;
    setBusy(true); setNotice("");
    try {
      if (status) await updateResource(item.resource_id, { status }); else await archiveResource(item.resource_id);
      result.setData((items) => items.map((row) => row.resource_id === item.resource_id ? { ...row, status } : row)); setNotice(status ? "Resource restored and published." : "Resource archived.");
    } catch (error) { setNotice(error.message || "Could not update this resource."); } finally { setBusy(false); }
  }
  return <AdminPage title="Learning resource catalog" description="Manage free and paid resource links, providers, and related skills.">
    <div className="cc-actions"><button className="cc-btn" type="button" onClick={() => setEditor(null)}>Add resource</button></div>
    {notice && <p className="cc-status" role="status">{notice}</p>}
    {editor !== undefined && <ResourceEditor key={editor?.resource_id || "new"} initial={editor} busy={busy} onSave={save} onCancel={() => setEditor(undefined)} />}
    <AdminSearch id="resource-filter" label="Search by title, provider or skill" value={query} onChange={setQuery} />
    <AdminDataState {...result} empty={!resources.length && (query.trim() ? "No resources match this search." : "There are no active learning resources.")}>
      <AdminTable label="Learning resources" columns={["Resource", "Provider", "Skill", "Difficulty", "Status", "Actions"]}>
        {resources.map((item) => { const url = webResourceUrl(item.url); return <tr key={item.resource_id}>
          <td>{url ? <a href={url} target="_blank" rel="noopener noreferrer">{item.title}</a> : item.title}</td><td>{item.platform || "Unspecified"}</td><td>{item.skill || "Unspecified"}</td><td>{item.difficulty || "Unspecified"}</td><td>{item.status ? "Published" : "Archived"}</td>
          <td className="admin-row-actions"><button className="cc-btn secondary" type="button" disabled={busy} onClick={() => setEditor(item)}>Edit</button><button className="cc-btn secondary" type="button" disabled={busy} onClick={() => setPublication(item)}>{item.status ? "Archive" : "Restore"}</button></td>
        </tr>;})}
      </AdminTable>
    </AdminDataState>
  </AdminPage>;
}
