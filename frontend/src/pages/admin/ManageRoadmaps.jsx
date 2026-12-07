import { useCallback, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { archiveRoadmapStage, createRoadmapStage, readAdminCareers, readAdminRoadmap, updateRoadmapStage } from "../../services/adminService";
import { AdminDataState, AdminPage, AdminTable, useAdminData } from "./AdminData";

const blank = (careerId) => ({ career_id: careerId, stage_order: 1, title: "", description: "", required_skills: "", suggested_resources: "", status: true });
const split = (text) => text.split(/[,\n]/).map((item) => item.trim()).filter(Boolean);
function StageEditor({ initial, careerId, busy, onSave, onCancel }) {
  const [form, setForm] = useState(() => initial ? { ...initial, required_skills: (initial.required_skills || []).join("\n"), suggested_resources: (initial.suggested_resources || []).join("\n") } : blank(careerId));
  const change = (key, value) => setForm((state) => ({ ...state, [key]: value }));
  return <form className="cc-card admin-editor" onSubmit={(event) => { event.preventDefault(); onSave({ ...form, career_id: careerId, stage_order: Number(form.stage_order), required_skills: split(form.required_skills), suggested_resources: split(form.suggested_resources) }); }}>
    <h2>{initial ? "Edit roadmap stage" : "Add roadmap stage"}</h2><div className="admin-editor-grid">
      <label>Stage order<input className="cc-input" type="number" required min="1" max="100" value={form.stage_order} onChange={(event) => change("stage_order", event.target.value)} /></label>
      <label>Stage title<input className="cc-input" required maxLength="150" value={form.title} onChange={(event) => change("title", event.target.value)} /></label>
      <label className="wide">Description<textarea className="cc-textarea" required maxLength="5000" value={form.description} onChange={(event) => change("description", event.target.value)} /></label>
      <label>Skills (one per line)<textarea className="cc-textarea" value={form.required_skills} onChange={(event) => change("required_skills", event.target.value)} /></label>
      <label>Suggested resources (one URL per line)<textarea className="cc-textarea" value={form.suggested_resources} onChange={(event) => change("suggested_resources", event.target.value)} /></label>
      <label className="admin-checkbox"><input type="checkbox" checked={Boolean(form.status)} onChange={(event) => change("status", event.target.checked)} /> Published</label>
    </div><div className="cc-actions"><button className="cc-btn" disabled={busy}>{busy ? "Saving…" : "Save stage"}</button><button className="cc-btn secondary" type="button" disabled={busy} onClick={onCancel}>Cancel</button></div>
  </form>;
}

function RoadmapStages({ careerId, notice, setNotice }) {
  const load = useCallback(() => readAdminRoadmap(careerId), [careerId]);
  const result = useAdminData(load); const [editor, setEditor] = useState(undefined); const [busy, setBusy] = useState(false);
  const stages = result.data?.roadmap || [];
  async function save(values) {
    setBusy(true); setNotice("");
    try { const response = editor ? await updateRoadmapStage(editor.stage_id, values) : await createRoadmapStage(values); const stage = response.stage;
      result.setData((data) => ({ ...data, roadmap: editor ? data.roadmap.map((item) => item.stage_id === stage.stage_id ? stage : item) : [...data.roadmap, stage].sort((a, b) => a.stage_order - b.stage_order) })); setEditor(undefined); setNotice("Roadmap stage saved.");
    } catch (error) { setNotice(error.message || "Could not save this roadmap stage."); } finally { setBusy(false); }
  }
  async function setPublication(stage) {
    const status = !stage.status;
    if (!status && !window.confirm(`Archive roadmap stage “${stage.title}”?`)) return;
    setBusy(true); setNotice("");
    try {
      if (status) await updateRoadmapStage(stage.stage_id, { status }); else await archiveRoadmapStage(stage.stage_id);
      result.setData((data) => ({ ...data, roadmap: data.roadmap.map((item) => item.stage_id === stage.stage_id ? { ...item, status } : item) })); setNotice(status ? "Roadmap stage restored." : "Roadmap stage archived.");
    } catch (error) { setNotice(error.message || "Could not update this stage."); } finally { setBusy(false); }
  }
  return <>
    <div className="cc-actions"><button className="cc-btn" type="button" onClick={() => setEditor(null)}>Add stage</button></div>
    {notice && <p className="cc-status" role="status">{notice}</p>}
    {editor !== undefined && <StageEditor key={editor?.stage_id || "new"} initial={editor} careerId={careerId} busy={busy} onSave={save} onCancel={() => setEditor(undefined)} />}
    <AdminDataState {...result} empty={!stages.length && "No active roadmap stages are recorded for this career."}>
      <AdminTable label="Career roadmap stages" columns={["Stage", "Milestone", "Skill goals", "Status", "Actions"]}>
        {stages.map((stage) => <tr key={stage.stage_id}><td>{stage.stage_order}</td><td><strong>{stage.title}</strong><p>{stage.description}</p></td><td>{stage.required_skills?.join(", ") || "Unspecified"}</td><td>{stage.status ? "Published" : "Archived"}</td><td className="admin-row-actions"><button className="cc-btn secondary" type="button" disabled={busy} onClick={() => setEditor(stage)}>Edit</button><button className="cc-btn secondary" type="button" disabled={busy} onClick={() => setPublication(stage)}>{stage.status ? "Archive" : "Restore"}</button></td></tr>)}
      </AdminTable>
    </AdminDataState>
  </>;
}

export default function ManageRoadmaps() {
  const result = useAdminData(readAdminCareers); const [params, setParams] = useSearchParams(); const [notice, setNotice] = useState("");
  const careers = result.data || []; const requestedCareer = params.get("careerId");
  const selectedCareer = careers.find((career) => career.career_id === requestedCareer) || careers[0];
  return <AdminPage title="Career roadmaps" description="Build and maintain ordered milestones for each career.">
    <AdminDataState {...result} empty={!careers.length && "There are no active careers to review."}>
      {selectedCareer && <><div className="admin-filter"><label htmlFor="roadmap-career">Career</label><select className="cc-select" id="roadmap-career" value={selectedCareer.career_id} onChange={(event) => setParams({ careerId: event.target.value }, { replace: true })}>{careers.map((career) => <option key={career.career_id} value={career.career_id}>{career.title}</option>)}</select></div><RoadmapStages key={selectedCareer.career_id} careerId={selectedCareer.career_id} notice={notice} setNotice={setNotice} /></>}
    </AdminDataState>
  </AdminPage>;
}
