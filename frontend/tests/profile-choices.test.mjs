import assert from "node:assert/strict";
import { test } from "node:test";
import { educationOptionsFor, profileChoicesFor, studentStageFor } from "../src/data/educationCatalog.js";

test("computing choices progress from school foundations to higher education and applied training", () => {
  const stages = [
    ["Matric", "Computer Science", "Games & animation", "Scratch"],
    ["Intermediate", "ICS", "Web Development", "Algorithms"],
    ["Diploma / DAE", "Computer / IT Technology", "Computer networks", "Network troubleshooting"],
    ["Bachelor", "Computing & Technology", "Cloud Computing", "Software testing"],
    ["Master", "", "Distributed systems", "System architecture"],
  ];
  const prompts = new Set();

  for (const [academic_level, education_stream, interest, skill] of stages) {
    const choices = profileChoicesFor({ academic_level, education_stream, career_direction: "Technology" });
    assert.ok(choices.interests.includes(interest), academic_level);
    assert.ok(choices.skills.includes(skill), academic_level);
    assert.equal(choices.skills.includes("Scratch"), academic_level === "Matric");
    prompts.add(choices.skillPrompt);
  }

  assert.equal(prompts.size, stages.length);
});

test("DAE specialist choices reflect the department and a student's independent career interest", () => {
  const civil = profileChoicesFor({ academic_level: "Diploma / DAE", education_stream: "Civil Technology", career_direction: "Engineering" });
  const electronics = profileChoicesFor({ academic_level: "Diploma / DAE", education_stream: "Electronics Technology", career_direction: "Technology" });
  assert.ok(civil.skills.includes("Site surveying"));
  assert.ok(!civil.skills.includes("Circuit testing"));
  assert.ok(electronics.skills.includes("Circuit testing"));
  assert.ok(electronics.interests.includes("Cybersecurity"));
  assert.ok(!electronics.skills.includes("Site surveying"));
  assert.equal(new Set(electronics.skills).size, electronics.skills.length);
});

test("education systems use the right stages and generic degree streams fall back to the programme name", () => {
  const locales = [
    ["United States", "High School Senior", "senior_secondary"],
    ["United Kingdom", "Sixth Form / A Level", "senior_secondary"],
    ["Canada", "Undergraduate", "undergraduate"],
    ["Australia", "Postgraduate", "postgraduate"],
    ["India", "Secondary (Class 9–10)", "school"],
    ["Other", "Technical / Vocational Certificate", "diploma"],
  ];

  for (const [country, level, stage] of locales) {
    assert.ok(educationOptionsFor(country).levels.includes(level));
    assert.equal(studentStageFor(level), stage);
  }

  const choices = profileChoicesFor({ academic_level: "Undergraduate", education_stream: "Degree programme", class_degree: "BS Software Engineering" });
  assert.ok(choices.skills.includes("Software testing"));
});
