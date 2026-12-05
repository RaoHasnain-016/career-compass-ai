const uuidPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export function careerIdOf(record) {
  const value = record?.career_id ?? record?.career?.career_id;
  return typeof value === "string" && uuidPattern.test(value) ? value.toLowerCase() : "";
}

export function uniqueCareerIds(values) {
  return [...new Set(values.map((career_id) => careerIdOf({ career_id })).filter(Boolean))].slice(0, 3);
}

export function compareCareersPath(...ids) {
  const params = new URLSearchParams();
  uniqueCareerIds(ids).forEach((id) => params.append("careerId", id));
  return params.size ? `/compare-careers?${params}` : "/compare-careers";
}

export function uniqueCareerRecords(rows) {
  const byId = new Map();
  for (const row of rows) {
    const id = careerIdOf(row);
    if (id && !byId.has(id)) byId.set(id, row);
  }
  return [...byId.values()];
}

export function matchScoreOf(record) {
  const value = record?.match_score ?? record?.score;
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const score = Number(value);
  return Number.isFinite(score) && score >= 0 && score <= 100 ? score : null;
}

export function matchScoreLabel(record) {
  const score = matchScoreOf(record);
  return score === null ? "Unavailable" : `${score}%`;
}

export function careerLabels(values) {
  const list = typeof values === "string" ? values.split(",") : values;
  return Array.isArray(list) ? [...new Set(list.filter((item) => typeof item === "string").map((item) => item.trim()).filter(Boolean))] : [];
}

export const eligibilityLabels = {
  eligible: "Basic academic requirement met",
  near_eligible: "Close to estimated academic requirement",
  foundation_stage: "Further study or training first",
  below_requirement: "Below estimated academic requirement",
  requires_verification: "Academic requirement needs verification",
};

export function eligibilityLabel(record) {
  return eligibilityLabels[record?.eligibility_status] || "Eligibility details unavailable";
}
