import assert from "node:assert/strict";
import test from "node:test";
import {
  careerIdOf, careerLabels, compareCareersPath, eligibilityLabel, matchScoreLabel, uniqueCareerIds,
  uniqueCareerRecords,
} from "../src/services/careerEvidence.mjs";

const ids = [1, 2, 3, 4].map((suffix) => `000000ab-0000-0000-0000-00000000000${suffix}`);

test("career comparison accepts one to three distinct database UUIDs in selection order", () => {
  const path = new URL(compareCareersPath(ids[2], ids[0], ids[2], "school-ics-pk", ids[1], ids[3]), "https://example.test");
  assert.equal(path.pathname, "/compare-careers");
  assert.deepEqual(path.searchParams.getAll("careerId"), [ids[2], ids[0], ids[1]]);
  assert.deepEqual(uniqueCareerIds([ids[0].toUpperCase(), ids[0]]), [ids[0]]);
  assert.equal(compareCareersPath("school-ics-pk"), "/compare-careers");
  assert.equal(careerIdOf({ id: "school-ics-pk" }), "");
});

test("duplicate records retain the server ordering and existing match evidence", () => {
  const first = { career_id: ids[0], match_score: 67.2 };
  const duplicate = { career_id: ids[0].toUpperCase(), match_score: 99 };
  const second = { career: { career_id: ids[1] }, match_score: 64 };
  assert.deepEqual(uniqueCareerRecords([first, duplicate, second]), [first, second]);
});

test("zero match is explicit and unavailable match remains unavailable", () => {
  for (const match_score of [null, undefined, "", " ", false, "unknown", 110]) {
    assert.equal(matchScoreLabel({ match_score }), "Unavailable");
  }
  assert.equal(matchScoreLabel({ match_score: 0, score: 88 }), "0%");
  assert.equal(matchScoreLabel({ match_score: 64.25 }), "64.25%");
  assert.equal(eligibilityLabel({}), "Eligibility details unavailable");
  assert.deepEqual(careerLabels([" Programming ", "", "Programming", null]), ["Programming"]);
});
