export const ROADMAP_PROGRESS_EVENT = "careerCompassRoadmapProgressChanged";

function roadmapProgressKey(uid, careerId) {
  return uid && careerId ? `careerCompassRoadmap:${encodeURIComponent(uid)}:${encodeURIComponent(careerId)}` : "";
}

export function readRoadmapCompletion(uid, careerId) {
  const key = roadmapProgressKey(uid, careerId);
  if (!key) return [];
  try {
    const stages = JSON.parse(localStorage.getItem(key));
    return Array.isArray(stages) ? stages.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function writeRoadmapCompletion(uid, careerId, stages) {
  const key = roadmapProgressKey(uid, careerId);
  if (!key) return false;
  try {
    localStorage.setItem(key, JSON.stringify([...new Set(stages)]));
    window.dispatchEvent(new Event(ROADMAP_PROGRESS_EVENT));
    return true;
  } catch {
    return false;
  }
}

export function roadmapCompletionCount(stages, checkedIds) {
  const completed = new Set(checkedIds);
  return stages.filter((stage) => completed.has(stage.stage_id)).length;
}
