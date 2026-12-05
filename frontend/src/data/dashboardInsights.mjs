import { matchScoreOf } from "../services/careerEvidence.mjs";
import { studentStageFor } from "./educationCatalog.js";

export function dashboardCareerId(career) {
  return career?.career_id || career?.career?.career_id || "";
}

export function dashboardMatches(recommendations, selectedCareerId, schoolPathways) {
  const bestMatch = schoolPathways ? null : recommendations.reduce((best, candidate) => {
    const score = storedMatchScore(candidate);
    return score !== null && score > (storedMatchScore(best) ?? -1) ? candidate : best;
  }, null);
  const selected = schoolPathways ? null : recommendations.find((item) => dashboardCareerId(item) === selectedCareerId);
  return {
    bestMatch,
    plannedMatch: schoolPathways ? null : selectedCareerId ? selected || null : bestMatch,
    plannedCareerId: schoolPathways ? "" : selectedCareerId || dashboardCareerId(bestMatch),
  };
}

export function withDashboardRanking(base, ranking) {
  const academicStage = studentStageFor(base.profile?.academic_level);
  const schoolPathways = academicStage === "school"
    || (academicStage === "exploring" && studentStageFor(base.profile?.class_degree) === "school")
    || ranking?.matchStatus?.state === "study_pathways" || Boolean(ranking?.discoveryPath);
  const recommendations = schoolPathways ? [] : ranking?.recommendations || [];
  const selected = ranking?.matchStatus?.active_career_relevant === false ? "" : base.profile?.selected_career_id;
  const matches = dashboardMatches(recommendations, selected, schoolPathways);
  let matchStatus = ranking?.matchStatus;
  if (schoolPathways) {
    matchStatus = { ...matchStatus, state: "study_pathways" };
  } else if (!ranking || (!matches.bestMatch && (
    recommendations.length > 0 || matchStatus?.state === "available"
  ))) {
    matchStatus = { state: "unavailable" };
  } else if (!matchStatus) {
    const fallbackState = schoolPathways ? "study_pathways" : matches.bestMatch ? "available"
      : base.profile ? "awaiting_calculation" : base.profileUnavailable ? "unavailable" : "profile_required";
    matchStatus = { state: fallbackState };
  }
  return { ...base, ...matches, schoolPathways, recommendations, matchStatus };
}

export function profileFieldCompletion(profile) {
  const count = (value) => Array.isArray(value) ? value.length : list(value).length;
  if (!profile || !(profile.profile_id || profile.academic_level || count(profile.skills) || count(profile.interests))) {
    return 0;
  }
  const fields = [
    profile.age, profile.academic_level, profile.class_degree, profile.marks_cgpa, profile.study_preference,
    count(profile.favorite_subjects), count(profile.weak_subjects), count(profile.interests), count(profile.skills),
  ];
  return Math.round(100 * fields.filter(Boolean).length / fields.length);
}

export function list(value) {
  if (Array.isArray(value)) return value.filter(Boolean);
  return typeof value === "string" ? value.split(",").map((item) => item.trim()).filter(Boolean) : [];
}

export const storedMatchScore = matchScoreOf;

const missingInputLabels = {
  favorite_subjects: "subjects", interests: "interests", skills: "skills",
  academic_level: "education stage", marks_cgpa: "grades",
};

const matchMessages = {
  study_pathways: { value: "Study pathways", detail: "Explore options for your next education stage.", to: "/recommendations" },
  profile_required: { value: "Profile needed", detail: "Save a student profile to calculate career matches.", to: "/profile-setup" },
  insufficient_profile: { value: "More profile detail needed", detail: "Add your current qualification and subjects or interests.", to: "/profile-setup" },
  awaiting_calculation: { value: "Ready to calculate", detail: "No career matches have been generated.", to: "/recommendation-loading" },
  catalog_empty: { value: "Catalog empty", detail: "Matches need active careers in the catalog.", to: "/career-discovery" },
  unavailable: { value: "Couldn’t load", detail: "Retry loading your career matches.", to: "/recommendations" },
};

export function dashboardMatchMessage(matchStatus, match, generating = false) {
  if (generating) return { value: "Calculating…", detail: "Checking your saved profile against the career catalog.", to: "/recommendations" };
  const score = storedMatchScore(match);
  if (score !== null) {
    return { value: `${score.toLocaleString("en", { maximumFractionDigits: 2 })}%`, detail: match.title || "Best saved career match", to: "/recommendations" };
  }
  const message = matchMessages[matchStatus?.state] || matchMessages.unavailable;
  const inputs = (matchStatus?.missing_inputs || []).map((key) => missingInputLabels[key]).filter(Boolean);
  return { ...message, missingInputs: inputs };
}

export function deviceRoadmapProgress(stages, checkedIds) {
  const checked = new Set(checkedIds);
  const completed = stages.filter((stage) => checked.has(stage.stage_id)).length;
  return {
    completed,
    next: stages.find((stage) => !checked.has(stage.stage_id)),
    percentage: stages.length ? Math.round(completed / stages.length * 100) : null,
  };
}

export function firstDashboardAction(profile, { schoolPathways, plannedCareerId, missingSkills, nextStage }) {
  if (!profile?.academic_level || !list(profile.favorite_subjects).length || !list(profile.interests).length) {
    return { title: "Update your academic profile", copy: "Add your education stage, subjects and interests for more relevant guidance.", to: "/profile-setup" };
  }
  if (schoolPathways || !plannedCareerId) {
    return { title: "Review your recommended starting points", copy: "Compare what you can study next and which careers each route could lead to.", to: "/recommendations" };
  }
  if (missingSkills.length) {
    const query = new URLSearchParams({ careerId: plannedCareerId, skill: missingSkills[0] });
    return { title: `Build ${missingSkills[0]}`, copy: "This requirement has no match in your recorded skills. Start with a learning resource or add it to your profile if you already use it.", to: `/resources?${query}` };
  }
  if (nextStage) {
    const query = new URLSearchParams({ careerId: plannedCareerId, stageId: nextStage.stage_id });
    return { title: nextStage.title, copy: "Open this milestone to review the next activities in your plan.", to: `/roadmap-stage?${query}` };
  }
  return { title: "Explore study options", copy: "Review the programmes and pathways available for your education stage.", to: "/universities" };
}
