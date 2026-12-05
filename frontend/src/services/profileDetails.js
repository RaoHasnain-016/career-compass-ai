const preferenceFields = {
  "weekly study hours": "weekly_study_hours",
  "preferred language": "preferred_language",
  "career goal timeline": "career_goal_timeline",
  "education stream": "education_stream",
  "current institution": "current_institution",
  country: "country",
  "academic scale": "academic_scale",
  "career direction": "career_direction",
  "decision context": "decision_context",
  "learning priority": "learning_priority",
};

export const learningPriorities = {
  balanced: "Use my full profile",
  skill_gaps: "Close skill gaps for my next step",
  school_subjects: "Strengthen my subjects",
  career_interests: "Explore my career interests",
};

export const scoreMaximum = { percentage: 100, "GPA out of 4": 4, "GPA out of 5": 5 };

export function readProfilePreferences(value) {
  const parts = String(value || "").split("|").map((item) => item.trim());
  const preferences = { study_preference: "" };

  for (const part of parts) {
    const separator = part.indexOf(":");
    const key = part.slice(0, separator).trim().toLowerCase();
    const field = separator > -1 && Object.hasOwn(preferenceFields, key) ? preferenceFields[key] : null;
    if (field) preferences[field] = part.slice(separator + 1).trim();
    else if (part && !preferences.study_preference) preferences.study_preference = part;
  }

  return preferences;
}

export function profileItems(value) {
  const items = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
  return items.filter((item) => typeof item === "string").map((item) => item.trim()).filter(Boolean);
}

export function validAcademicScore(value, scale) {
  const score = Number(value);
  const maximum = Object.hasOwn(scoreMaximum, scale) ? scoreMaximum[scale] : 0;
  return Number.isFinite(score) && score > 0 && score <= maximum;
}

export function isStudentProfileMissing(error) {
  return error?.status === 404 && /student profile not found/i.test(error.message || "");
}

function profileDraftKey(uid) {
  return uid ? `careerCompassProfileDraft:${encodeURIComponent(uid)}` : "";
}

export function readProfileDraft(uid) {
  const key = profileDraftKey(uid);
  if (!key) return null;
  try {
    const draft = JSON.parse(localStorage.getItem(key));
    return draft && typeof draft === "object" && !Array.isArray(draft) ? draft : null;
  } catch {
    return null;
  }
}

export function writeProfileDraft(uid, form) {
  const key = profileDraftKey(uid);
  if (!key) return false;
  try {
    localStorage.setItem(key, JSON.stringify(form));
    return true;
  } catch {
    return false;
  }
}

export function clearProfileDraft(uid) {
  const key = profileDraftKey(uid);
  if (!key) return;
  try {
    localStorage.removeItem(key);
  } catch {
    // The saved profile is independent of browser storage.
  }
}
