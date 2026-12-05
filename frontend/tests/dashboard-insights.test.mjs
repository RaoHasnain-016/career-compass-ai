import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dashboardMatches, dashboardMatchMessage, deviceRoadmapProgress, firstDashboardAction,
  profileFieldCompletion, storedMatchScore, withDashboardRanking,
} from "../src/data/dashboardInsights.mjs";

test("selection does not replace top-ranked match or borrow unrelated evidence", () => {
  const ranked = [{ career_id: "best", match_score: 74.12 }, { career_id: "planned", match_score: 61 }];
  assert.equal(dashboardMatches(ranked, "planned", false).bestMatch.career_id, "best");
  assert.equal(dashboardMatches(ranked, "planned", false).plannedMatch.career_id, "planned");
  assert.equal(dashboardMatches(ranked, "different", false).plannedMatch, null);
  assert.equal(dashboardMatches([], "stale-school-selection", true).plannedCareerId, "");
  assert.equal(storedMatchScore(ranked[0]), 74.12);
  assert.equal(storedMatchScore({ match_score: 0 }), 0);
  assert.equal(storedMatchScore({}), null);
});

test("a school dashboard suppresses stale career results and survives unavailable rankings", () => {
  const student = { profile: { academic_level: "Matric", selected_career_id: "software" } };
  for (const ranking of [null, { recommendations: [{ career_id: "software", match_score: 80 }] }]) {
    const dashboard = withDashboardRanking(student, ranking);
    assert.equal(dashboard.matchStatus.state, "study_pathways");
    assert.equal(dashboard.plannedCareerId, "");
    assert.deepEqual(dashboard.recommendations, []);
  }
});

test("profile completion retains the existing nine-field calculation", () => {
  assert.equal(profileFieldCompletion(null), 0);
  assert.equal(profileFieldCompletion({ age: 20 }), 0);
  assert.equal(profileFieldCompletion({ age: 20, academic_level: "Bachelor", skills: ["SQL"] }), 33);
  assert.equal(profileFieldCompletion({
    age: 21, academic_level: "Bachelor", class_degree: "BS", marks_cgpa: 3.2, study_preference: "Visual",
    favorite_subjects: ["Mathematics"], weak_subjects: ["Chemistry"], interests: ["Data"], skills: ["SQL"],
  }), 100);
});

test("the dashboard uses recorded scores and shows calculation states without inferring a score from profile completion", () => {
  const base = { profile: { academic_level: "Bachelor" } };
  const empty = withDashboardRanking(base, {
    recommendations: [], matchStatus: { state: "awaiting_calculation", missing_inputs: ["interests"] },
  });
  assert.equal(empty.bestMatch, null);
  assert.equal(dashboardMatchMessage(empty.matchStatus, empty.bestMatch).value, "Ready to calculate");
  assert.deepEqual(dashboardMatchMessage(empty.matchStatus, empty.bestMatch).missingInputs, ["interests"]);
  assert.equal(dashboardMatchMessage(empty.matchStatus, null, true).value, "Calculating…");
  const saved = withDashboardRanking(base, {
    recommendations: [{ career_id: "invalid", match_score: " " }, { career_id: "zero", match_score: 0 }],
  });
  assert.equal(saved.bestMatch.career_id, "zero");
  assert.equal(dashboardMatchMessage(saved.matchStatus, saved.bestMatch).value, "0%");
  const pathways = withDashboardRanking(base, { matchStatus: { state: "study_pathways" } });
  assert.equal(dashboardMatchMessage(pathways.matchStatus, null).value, "Study pathways");
  assert.equal(dashboardMatchMessage(withDashboardRanking(base, null).matchStatus, null).value, "Couldn’t load");
  assert.equal(dashboardMatchMessage({ state: "catalog_empty" }, null).value, "Catalog empty");
  assert.equal(dashboardMatchMessage({ state: "profile_required" }, null).to, "/profile-setup");
});

test("device progress counts only stages of the current roadmap", () => {
  const stages = [{ stage_id: "first" }, { stage_id: "next", title: "Learn SQL" }];
  const progress = deviceRoadmapProgress(stages, ["first", "first", "earlier-career"]);
  assert.equal(progress.percentage, 50);
  assert.equal(progress.next.stage_id, "next");
  assert.equal(deviceRoadmapProgress([], ["old"]).percentage, null);
});

test("next actions point to existing skills, roadmap milestones and school pathways", () => {
  const profile = { academic_level: "Bachelor", interests: ["Data"], favorite_subjects: ["Mathematics"] };
  const career = { plannedCareerId: "chosen", missingSkills: [], nextStage: { stage_id: "next", title: "Learn SQL" } };
  assert.equal(firstDashboardAction(null, career).to, "/profile-setup");
  assert.equal(firstDashboardAction(profile, { ...career, schoolPathways: true }).to, "/recommendations");
  assert.equal(firstDashboardAction(profile, { ...career, missingSkills: ["Data Analysis"] }).to, "/resources?careerId=chosen&skill=Data+Analysis");
  assert.equal(firstDashboardAction(profile, career).to, "/roadmap-stage?careerId=chosen&stageId=next");
});
