import { get } from "./api";
import { withDashboardRanking } from "../data/dashboardInsights.mjs";
import { getMyRecommendationRanking } from "./recommendationService";
import { getStudentProfile } from "./profileService";
import { getRecommendedResources } from "./resourceService";
import { getRoadmap } from "./roadmapService";
import { getSavedCareers } from "./savedCareerService";

export async function getDashboardData() {
  const [profile, ranking, savedCareers] = await Promise.allSettled([
    getStudentProfile(),
    getMyRecommendationRanking(),
    getSavedCareers(),
  ]);
  return withDashboardRanking({
    profile: profile.value ?? null,
    profileUnavailable: profile.status === "rejected" && profile.reason?.status !== 404,
    savedCareers: savedCareers.value ?? null,
  }, ranking.value || null);
}

export async function getDashboardPathways() {
  return get("/recommendations/pathways");
}

export async function getDashboardPlan(careerId) {
  const [roadmap, resources] = await Promise.allSettled([
    getRoadmap(careerId), getRecommendedResources(careerId),
  ]);
  return {
    career: roadmap.value?.career || resources.value?.career || null,
    stages: roadmap.value?.roadmap || [],
    roadmapUnavailable: roadmap.status === "rejected",
    resources: resources.value?.resources || [],
    resourcesUnavailable: resources.status === "rejected",
    requiredSkills: resources.value?.requiredSkills || [],
    missingSkills: resources.value?.missingSkills || [],
  };
}
