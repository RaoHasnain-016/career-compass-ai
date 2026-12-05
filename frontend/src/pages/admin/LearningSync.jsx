import { useState } from "react";
import { get, post, put } from "../../services/api";
import { AdminDataState, AdminTable, useAdminData } from "./AdminData";

const path = "/learning/admin/sync";
const load = () => get(path);
const countLabels = {
  discovered: "Found", new: "Drafts added", duplicates: "Duplicates", rejected: "Rejected",
  refreshed: "Refreshed", broken: "Broken", expired: "Expired", temporary_failures: "Temporary failures",
};

function time(value) {
  return value ? <time dateTime={value}>{new Date(value).toLocaleString()}</time> : "—";
}

export default function LearningSync() {
  const result = useAdminData(load);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState(null);

  async function change(source, action) {
    setBusy(source.id);
    setNotice(null);
    try {
      const endpoint = `${path}/${encodeURIComponent(source.id)}`;
      if (action === "refresh") await post(endpoint);
      else await put(endpoint, { enabled: !source.enabled });
      result.refresh();
    } catch (failure) {
      setNotice({ text: failure.message || "The content source could not be updated.", error: true });
    } finally {
      setBusy("");
    }
  }

  return <section className="cc-card learning-sync-summary" aria-labelledby="learning-sync-title">
    <h2 id="learning-sync-title">Content sources and refresh</h2>
    <p>Discovered resources enter the catalog as drafts for source review.</p>
    {notice && <p className="cc-status" role={notice.error ? "alert" : "status"}>{notice.text}</p>}
    {result.data && !result.data.scheduler_enabled && <p className="cc-status">Automatic execution is unavailable in this environment.</p>}
    <AdminDataState {...result} empty={result.data?.items?.length === 0 && "No automatic learning sources are registered."}>
      {result.data?.items?.length > 0 && <AdminTable label="Learning source health" columns={["Source", "Last result", "Records", "Schedule"]}>
        {result.data.items.map((source) => <tr key={source.id}>
          <td><strong>{source.name}</strong><p>{!source.configured ? "Configuration needed" : source.enabled ? "Automatic refresh on" : "Automatic refresh off"}</p></td>
          <td>{source.status?.replaceAll("_", " ")}<p>Last success {time(source.last_success_at)}</p>
            {source.last_failure_at && <p>Last failure {time(source.last_failure_at)}</p>}
            {source.last_error && <p>{source.last_error}</p>}</td>
          <td>{Object.entries(countLabels).map(([key, label]) => <p key={key}>{label} {source.last_counts?.[key] ?? 0}</p>)}</td>
          <td><p>Next {time(source.next_run_at)}</p>
            <div className="cc-actions">
              <button type="button" className="cc-btn secondary" disabled={Boolean(busy) || !source.configured || !source.enabled}
                aria-label={`Refresh ${source.name}`} onClick={() => { void change(source, "refresh"); }}>Queue refresh</button>
              <button type="button" className="cc-btn secondary" disabled={Boolean(busy) || (!source.configured && !source.enabled)}
                aria-label={`${source.enabled ? "Pause" : "Enable"} automatic refresh for ${source.name}`}
                onClick={() => { void change(source, "toggle"); }}>{source.enabled ? "Pause" : "Enable"}</button>
            </div>
          </td>
        </tr>)}
      </AdminTable>}
    </AdminDataState>
  </section>;
}
