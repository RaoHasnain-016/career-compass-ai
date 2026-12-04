import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { readCatalogCareers } from "../../services/adminService";
import { getRoadmap } from "../../services/roadmapService";
import { AdminDataState, AdminPage, AdminTable, useAdminData } from "./AdminData";

function RoadmapStages({ careerId }) {
  const load = useCallback(() => getRoadmap(careerId), [careerId]);
  const result = useAdminData(load);
  const stages = result.data?.roadmap || [];
  return (
    <AdminDataState {...result} empty={!stages.length && "No active roadmap stages are recorded for this career."}>
      <AdminTable label="Career roadmap stages" columns={["Stage", "Milestone", "Skill goals"]}>
        {stages.map((stage) => (
          <tr key={stage.stage_id}>
            <td>{stage.stage_order}</td><td><strong>{stage.title}</strong><p>{stage.description}</p></td>
            <td>{stage.required_skills?.join(", ") || "Unspecified"}</td>
          </tr>
        ))}
      </AdminTable>
    </AdminDataState>
  );
}

export default function ManageRoadmaps() {
  const result = useAdminData(readCatalogCareers);
  const [params, setParams] = useSearchParams();
  const requestedCareer = params.get("careerId");
  const careers = result.data || [];
  const selectedCareer = careers.find((career) => career.career_id === requestedCareer) || careers[0];
  return (
    <AdminPage title="Career roadmaps" description="Review the active milestones for a career.">
      <AdminDataState {...result} empty={!careers.length && "There are no active careers to review."}>
        {selectedCareer && <>
          <div className="admin-filter">
            <label htmlFor="roadmap-career">Career</label>
            <select className="cc-select" id="roadmap-career" value={selectedCareer.career_id}
              onChange={(event) => setParams({ careerId: event.target.value }, { replace: true })}>
              {careers.map((career) => <option key={career.career_id} value={career.career_id}>{career.title}</option>)}
            </select>
          </div>
          <RoadmapStages key={selectedCareer.career_id} careerId={selectedCareer.career_id} />
        </>}
      </AdminDataState>
    </AdminPage>
  );
}
