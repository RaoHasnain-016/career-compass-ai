import { get } from "./api";
import { getMyRecommendationRanking } from "./recommendationService";
import { getStudentProfile } from "./profileService";

export async function getRoadmap(careerId) {
  if (!careerId) return { career: null, roadmap: [] };

  const response = await get(`/roadmaps/${encodeURIComponent(careerId)}`, { auth: false });

  return {
    career: response?.career || null,
    roadmap: Array.isArray(response?.roadmap)
      ? response.roadmap
      : Array.isArray(response)
      ? response
      : [],
  };
}

export async function getTopRecommendedCareerId() {
  const [{ recommendations, discoveryPath, matchStatus }, profile] = await Promise.all([
    getMyRecommendationRanking(),
    getStudentProfile().catch(() => null),
  ]);
  if (discoveryPath) return "";
  if (profile?.selected_career_id && matchStatus?.active_career_relevant !== false) return profile.selected_career_id;
  return recommendations[0]?.career_id || recommendations[0]?.career?.career_id || "";
}
