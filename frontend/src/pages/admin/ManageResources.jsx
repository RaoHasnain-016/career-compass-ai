import { useState } from "react";
import { getAllResources } from "../../services/resourceService";
import { webResourceUrl } from "../../services/learningLinks";
import { AdminDataState, AdminPage, AdminSearch, AdminTable, includesSearch, useAdminData } from "./AdminData";

export default function ManageResources() {
  const result = useAdminData(getAllResources);
  const [query, setQuery] = useState("");
  const resources = result.data?.filter((item) => includesSearch(query, item.title, item.platform, item.skill)) || [];
  return (
    <AdminPage title="Learning resource catalog" description="Browse active links, providers, and related skills.">
      <AdminSearch id="resource-filter" label="Search by title, provider or skill" value={query} onChange={setQuery} />
      <AdminDataState {...result} empty={!resources.length && (query.trim() ? "No resources match this search." : "There are no active learning resources.")}>
        <AdminTable label="Active learning resources" columns={["Resource", "Provider", "Skill", "Difficulty"]}>
          {resources.map((item) => {
            const url = webResourceUrl(item.url);
            return (
              <tr key={item.resource_id}>
                <td>{url ? <a href={url} target="_blank" rel="noopener noreferrer">{item.title}</a> : item.title}</td>
                <td>{item.platform || "Unspecified"}</td><td>{item.skill || "Unspecified"}</td>
                <td>{item.difficulty || "Unspecified"}</td>
              </tr>
            );
          })}
        </AdminTable>
      </AdminDataState>
    </AdminPage>
  );
}
