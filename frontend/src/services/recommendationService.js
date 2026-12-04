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

export function normalizeRecommendationRanking(response) {
  return {
    recommendations: normalizeRecommendations(response),
    rankingSource: response?.ranking_source,
    modelRankingAvailable: response?.model_ranking_available === true,
    discoveryPath: response?.discovery_path === "/career-discovery?view=matches" ? response.discovery_path : null,
    matchStatus: response?.match_status || null,
  };
}

export async function getMyRecommendationRanking(ranking = "rules") {
  const query = ranking === "rules" ? "" : `?ranking=${encodeURIComponent(ranking)}`;
  return normalizeRecommendationRanking(await get(`/recommendations/me${query}`));
}

export async function generateCareerRecommendations() {
  return post("/recommendations/generate");
}

export function recommendationCalculationError(error) {
  if (error?.status === 404 && /no career records found/i.test(error.message)) return "There are no active careers in the catalog yet.";
  if (error?.status === 404 && /student profile not found/i.test(error.message)) return "Save your student profile before calculating matches.";
  if (error?.status === 401 || error?.status === 403) return "Sign in again to calculate your career matches.";
  return "Career matches could not be calculated. Try again.";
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
