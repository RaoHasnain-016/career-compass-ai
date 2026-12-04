import { adminMetrics, readAdminSummary } from "../../services/adminService";
import { AdminDataState, AdminPage, useAdminData } from "./AdminData";

export default function AdminDashboard() {
  const result = useAdminData(readAdminSummary);
  return (
    <AdminPage title="Admin overview" description="Review the current records across the platform.">
      <AdminDataState {...result}>
        {result.data && <dl className="admin-metrics">
          {adminMetrics.map(([key, title]) => (
            <div className="cc-card" key={key}>
              <dt>{title}</dt>
              <dd>{Number.isFinite(result.data.stats[key]) ? result.data.stats[key].toLocaleString() : "Unavailable"}</dd>
            </div>
          ))}
        </dl>}
      </AdminDataState>
    </AdminPage>
  );
}
