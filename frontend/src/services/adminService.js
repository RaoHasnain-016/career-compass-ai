import { get, put } from "./api";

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

export const readAdminUsers = () => readList("/admin/users", "users");
export const readCatalogCareers = () => readList("/careers", "careers", { auth: false });

export async function readAdminSummary() {
  const data = await get("/admin/dashboard");
  if (!data?.stats || !Array.isArray(data.popular_careers)) throw new Error("Invalid admin summary.");
  return data;
}

export const readRecommendationDiagnostics = () => get("/admin/recommendation-diagnostics");

export async function updateAdminUser(id, field, value) {
  const query = new URLSearchParams({ [field]: value });
  const result = await put(`/admin/users/${encodeURIComponent(id)}/${field}?${query}`);
  if (result?.user?.user_id !== id || result.user[field] !== value) {
    throw new Error("The update could not be verified.");
  }
  return result.user;
}
