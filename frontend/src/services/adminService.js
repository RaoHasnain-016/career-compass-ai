import { del, get, post, put } from "./api";

export const adminMetrics = [
  ["total_users", "Accounts"], ["total_students", "Students"], ["total_admins", "Administrators"],
  ["total_profiles", "Student profiles"], ["total_careers", "Active careers"],
  ["total_resources", "Active learning resources"], ["total_video_resources", "Active video resources"],
  ["total_roadmap_stages", "Active roadmap stages"], ["total_recommendations", "Recommendations"],
  ["total_saved_careers", "Saved careers"], ["total_chat_messages", "Chat messages"],
];

async function readList(path, key, options) {
  const result = await get(path, options);
  if (!Array.isArray(result?.[key])) throw new Error("Invalid catalog response.");
  return result[key];
}

export const readAdminUsers = ({ cursor, limit = 100 } = {}) => {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set("cursor", cursor);
  return get(`/admin/users?${params}`);
};
export const readCatalogCareers = () => readList("/careers", "careers", { auth: false });
export const readAdminCareers = () => readList("/admin/careers", "careers");
export const readAdminResources = () => readList("/admin/resources", "resources");
export const readAdminRoadmap = (careerId) => get(`/admin/roadmaps/${encodeURIComponent(careerId)}`);
export const createCareer = (values) => post("/careers", values);
export const updateCareer = (id, values) => put(`/careers/${encodeURIComponent(id)}`, values);
export const archiveCareer = (id) => del(`/careers/${encodeURIComponent(id)}`);
export const createResource = (values) => post("/resources", values);
export const updateResource = (id, values) => put(`/resources/${encodeURIComponent(id)}`, values);
export const archiveResource = (id) => del(`/resources/${encodeURIComponent(id)}`);
export const createRoadmapStage = (values) => post("/roadmaps", values);
export const updateRoadmapStage = (id, values) => put(`/roadmaps/${encodeURIComponent(id)}`, values);
export const archiveRoadmapStage = (id) => del(`/roadmaps/${encodeURIComponent(id)}`);

export async function readAdminSummary() {
  const data = await get("/admin/dashboard");
  if (!data?.stats || !Array.isArray(data.popular_careers)) throw new Error("Invalid admin summary.");
  return data;
}

export const readRecommendationDiagnostics = () => get("/admin/recommendation-diagnostics");

export async function updateAdminUser(id, field, value) {
  const query = new URLSearchParams({ [field]: value });
  const result = await put(`/admin/users/${encodeURIComponent(`firebase:${id}`)}/${field}?${query}`);
  if (result?.user?.firebase_uid !== id || result.user[field] !== value) {
    throw new Error("The update could not be verified.");
  }
  return result.user;
}
