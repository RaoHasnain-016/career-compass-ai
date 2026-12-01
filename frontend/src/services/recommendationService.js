import { get, post, put } from "./api";

export function normalizeRecommendations(response) {
  if (!response) return [];
  if (Array.isArray(response)) return response;
  if (Array.isArray(response.recommendations)) return response.recommendations;
  if (Array.isArray(response.data)) return response.data;
  return [];
}

export async function getMyRecommendations() {
  const { recommendations } = await getMyRecommendationRanking();
  return recommendations;
}

export async function getMyRecommendationRanking(ranking = "rules") {
  const query = ranking === "rules" ? "" : `?ranking=${encodeURIComponent(ranking)}`;
  const response = await get(`/recommendations/me${query}`);
  return {
    recommendations: normalizeRecommendations(response),
    rankingSource: response?.ranking_source,
    modelRankingAvailable: response?.model_ranking_available === true,
    discoveryPath: response?.discovery_path === "/career-discovery?view=matches" ? response.discovery_path : null,
  };
}

export async function generateCareerRecommendations() {
  return post("/recommendations/generate");
}

export async function updateRecommendationFeedback(careerId, feedback) {
  return put(`/recommendations/${encodeURIComponent(careerId)}/feedback`, { feedback });
}

export async function getCareer(careerId) {
  if (!careerId) throw new Error("Career id is required.");
  return get(`/careers/${careerId}`, { auth: false });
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

export async function getSavedCareers() {
  const response = await get("/saved-careers");
  if (Array.isArray(response)) return response;
  if (Array.isArray(response?.saved_careers)) return response.saved_careers;
  if (Array.isArray(response?.data)) return response.data;
  return [];
}
