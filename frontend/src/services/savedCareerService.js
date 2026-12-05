import { del, get, post, put } from "./api";

export function normalizeSavedCareers(response) {
  if (!response) return [];
  if (Array.isArray(response)) return response;
  if (Array.isArray(response.saved_careers)) return response.saved_careers;
  if (Array.isArray(response.savedCareers)) return response.savedCareers;
  if (Array.isArray(response.data)) return response.data;
  return [];
}

export async function getSavedCareers() {
  const response = await get("/saved-careers");
  return normalizeSavedCareers(response);
}

export async function saveCareer(careerId) {
  if (!careerId) throw new Error("Career id is required.");

  try {
    return await post(`/saved-careers/${careerId}`);
  } catch (error) {
    if (
      error.status === 400 &&
      String(error.message || "").toLowerCase().includes("already")
    ) {
      return { message: "Career already saved" };
    }

    throw error;
  }
}

export async function removeSavedCareer(careerId) {
  if (!careerId) throw new Error("Career id is required.");
  try {
    return await del(`/saved-careers/${careerId}`);
  } catch (error) {
    if (error.status !== 404 || error.message !== "Saved career not found") throw error;
  }
}

export async function getSavedDiscoveryOptions() {
  const response = await get("/saved-careers/discovery");
  if (!Array.isArray(response?.saved_options)) throw new Error("Invalid saved options response.");
  return response.saved_options;
}

export const saveDiscoveryOption = (id) => put(`/saved-careers/discovery/${encodeURIComponent(id)}`);
export const removeDiscoveryOption = (id) => del(`/saved-careers/discovery/${encodeURIComponent(id)}`);
