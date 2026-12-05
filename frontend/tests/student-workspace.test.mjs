import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clearProfileDraft, isStudentProfileMissing, readProfileDraft, readProfilePreferences,
  validAcademicScore, writeProfileDraft,
} from "../src/services/profileDetails.js";
import { resourcesPath, roadmapStagePath, webResourceUrl } from "../src/services/learningLinks.js";
import {
  readRoadmapCompletion, roadmapCompletionCount, ROADMAP_PROGRESS_EVENT, writeRoadmapCompletion,
} from "../src/services/roadmapProgress.js";

function installBrowserStorage() {
  const entries = new Map();
  const storage = {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => entries.delete(key),
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  Object.defineProperty(globalThis, "window", { configurable: true, value: new EventTarget() });
  return storage;
}

test("profile drafts are scoped by account and old unowned drafts are ignored", () => {
  const storage = installBrowserStorage();
  storage.setItem("careerCompassProfileDraft", JSON.stringify({ skills: ["Legacy draft"] }));
  assert.equal(readProfileDraft("student-a"), null);
  assert.equal(writeProfileDraft("", { age: 16 }), false);
  assert.equal(writeProfileDraft("student-a", { skills: ["Programming"] }), true);
  assert.deepEqual(readProfileDraft("student-a"), { skills: ["Programming"] });
  assert.equal(readProfileDraft("student-b"), null);
  writeProfileDraft("student-b", { skills: ["Research"] });
  clearProfileDraft("student-a");
  assert.equal(readProfileDraft("student-a"), null);
  assert.deepEqual(readProfileDraft("student-b"), { skills: ["Research"] });
});

test("profile preference text supports stored fields, legacy text, and missing-profile errors", () => {
  assert.deepEqual(readProfilePreferences("Project-based learning | Weekly study hours: 5 | Academic Scale: GPA out of 4 | Learning priority: skill_gaps"), {
    study_preference: "Project-based learning", weekly_study_hours: "5", academic_scale: "GPA out of 4", learning_priority: "skill_gaps",
  });
  assert.deepEqual(readProfilePreferences("Career direction: Technology | Preferred language: Urdu"), {
    study_preference: "", career_direction: "Technology", preferred_language: "Urdu",
  });
  assert.equal(isStudentProfileMissing({ status: 404, message: "Student profile not found. Please create profile first." }), true);
  assert.equal(isStudentProfileMissing({ status: 404, message: "User not found. Please login first." }), false);
  assert.equal(isStudentProfileMissing({ status: 503, message: "Unavailable" }), false);
});

test("score validation respects academic scales and rejects malformed values", () => {
  assert.ok(validAcademicScore("100", "percentage"));
  assert.ok(validAcademicScore("4.25", "GPA out of 5"));
  for (const [score, scale] of [["102", "percentage"], [4.25, "GPA out of 4"], ["NaN", "percentage"], ["Infinity", "percentage"], [0, "GPA out of 5"], [80, "unknown"]]) {
    assert.equal(validAcademicScore(score, scale), false);
  }
});

test("roadmap checks are scoped by user and career and count only current stages", () => {
  installBrowserStorage();
  let updates = 0;
  window.addEventListener(ROADMAP_PROGRESS_EVENT, () => { updates += 1; });
  assert.equal(writeRoadmapCompletion("student-a", "tech", ["new-stage", "archived-stage", "new-stage"]), true);
  assert.deepEqual(readRoadmapCompletion("student-a", "law"), []);
  assert.deepEqual(readRoadmapCompletion("student-b", "tech"), []);
  assert.equal(roadmapCompletionCount([{ stage_id: "new-stage" }], readRoadmapCompletion("student-a", "tech")), 1);
  assert.equal(updates, 1);
});

test("learning links preserve the selected topic and identify the exact roadmap stage", () => {
  const resources = new URL(resourcesPath({ pathwayId: "school-ics-pk", stageId: "bs-computing", skill: "Data & AI" }), "https://local.test");
  assert.equal(resources.pathname, "/resources");
  assert.equal(resources.searchParams.get("skill"), "Data & AI");
  assert.equal(resources.searchParams.get("stageId"), "bs-computing");
  assert.equal(roadmapStagePath("software", "first"), "/roadmap-stage?careerId=software&stageId=first");
  assert.equal(webResourceUrl("https://example.com/guide"), "https://example.com/guide");
  assert.equal(webResourceUrl("read the course handbook"), null);
  assert.equal(webResourceUrl("data:text/html,resource"), null);
});
