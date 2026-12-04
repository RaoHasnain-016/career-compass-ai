import { adminMetrics, readAdminSummary, readRecommendationDiagnostics } from "../../services/adminService";
import { AdminDataState, AdminPage, AdminTable, useAdminData } from "./AdminData";

function csvCell(value) {
  const text = String(value ?? "");
  const safe = /^\s*[=+@-]/.test(text) || /^[\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

function downloadReport(data) {
  const rows = [
    ["Metric", "Count"],
    ...adminMetrics.filter(([key]) => Number.isFinite(data.stats[key])).map(([key, label]) => [label, data.stats[key]]),
    [],
    ["Career", "Field", "Recommendations"],
    ...data.popular_careers.map(({ title, field, recommendation_count }) => [title, field, recommendation_count]),
  ];
  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "career-compass-summary.csv";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function AdminReports() {
  const result = useAdminData(readAdminSummary);
  const diagnostics = useAdminData(readRecommendationDiagnostics);
  return (
    <AdminPage title="Reports" description="Review the most recommended careers and export a summary of the available counts.">
      <AdminDataState {...result}>
        {result.data && <>
          <div className="cc-actions admin-actions">
            <button type="button" className="cc-btn" onClick={() => downloadReport(result.data)}>Download CSV</button>
          </div>
          {result.data.popular_careers.length ? (
            <AdminTable label="Most recommended careers" columns={["Career", "Field", "Recommendations"]}>
              {result.data.popular_careers.map((career) => (
                <tr key={JSON.stringify([career.title, career.field])}>
                  <td>{career.title}</td><td>{career.field || "Unspecified"}</td><td>{career.recommendation_count}</td>
                </tr>
              ))}
            </AdminTable>
          ) : <p className="cc-status">No career recommendations have been recorded.</p>}
        </>}
      </AdminDataState>
      <section aria-labelledby="recommendation-diagnostics-heading">
        <h2 id="recommendation-diagnostics-heading">Recommendation diagnostics</h2>
        <p>Calculation status across active student accounts.</p>
        <AdminDataState {...diagnostics}>
          {diagnostics.data && <dl className="admin-metrics">
            {[
              ["active_careers", "Active careers"],
              ["with_matches", "Students with saved matches"],
              ["without_matches", "Students awaiting matches"],
              ["study_pathways", "Students using study pathways"],
              ["profile_required", "Students without a profile"],
            ].map(([key, label]) => (
              <div className="cc-card" key={key}>
                <dt>{label}</dt>
                <dd>{Number.isFinite(diagnostics.data[key]) ? diagnostics.data[key].toLocaleString() : "Unavailable"}</dd>
              </div>
            ))}
          </dl>}
        </AdminDataState>
      </section>
    </AdminPage>
  );
}
