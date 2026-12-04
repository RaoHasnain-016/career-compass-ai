import { useState } from "react";
import { Link } from "react-router-dom";
import { readCatalogCareers } from "../../services/adminService";
import { AdminDataState, AdminPage, AdminSearch, AdminTable, includesSearch, useAdminData } from "./AdminData";

export default function ManageCareers() {
  const result = useAdminData(readCatalogCareers);
  const [query, setQuery] = useState("");
  const careers = result.data?.filter(({ title, field }) => includesSearch(query, title, field)) || [];
  return (
    <AdminPage title="Career catalog" description="Browse the active careers students can explore.">
      <AdminSearch id="career-filter" label="Search by career or field" value={query} onChange={setQuery} />
      <AdminDataState {...result} empty={!careers.length && (query.trim() ? "No careers match this search." : "There are no active careers.")}>
        <AdminTable label="Active career catalog" columns={["Career", "Field", "Required education", "Roadmap"]}>
          {careers.map((career) => (
            <tr key={career.career_id}>
              <td><Link to={`/career/${encodeURIComponent(career.career_id)}`}>{career.title}</Link></td>
              <td>{career.field || "Unspecified"}</td>
              <td>{career.required_education || "Unspecified"}</td>
              <td><Link to={`/admin/roadmaps?careerId=${encodeURIComponent(career.career_id)}`}>View roadmap</Link></td>
            </tr>
          ))}
        </AdminTable>
      </AdminDataState>
    </AdminPage>
  );
}
