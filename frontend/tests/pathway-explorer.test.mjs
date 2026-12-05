import assert from "node:assert/strict";
import { test } from "node:test";
import {
  outlineRows, pathwayOutline, readPathwayExploration, searchPathwayRoutes, selectPathwayRoutes, writePathwayExploration,
} from "../src/data/pathwayExplorer.mjs";

const career = { id: "shared-role", title: "Software Developer", stage: "Career outcome", outcomes: ["Software Developer"] };
const routeStages = [
  { id: "start", title: "Prepare", stage: "Secondary school" },
  { id: "ics", title: "Intermediate in Computer Science", stage: "Senior secondary", branches: [
    { id: "computer-science", title: "Computer Science", stage: "Undergraduate study", branches: [career] },
    { id: "software-engineering", title: "Software Engineering", stage: "Undergraduate study", branches: [career] },
  ] },
];

test("connects preparation to qualifications and keeps shared outcomes on their own branches", () => {
  const { root, nodes } = pathwayOutline(routeStages);
  assert.equal(root.node.id, "start");
  const degree = nodes.get("start/ics/software-engineering");
  assert.equal(degree.parent.node.id, "ics");
  assert.notEqual(nodes.get("start/ics/computer-science/shared-role"), nodes.get("start/ics/software-engineering/shared-role"));
  const visible = outlineRows(degree, true);
  assert.deepEqual(visible.map((row) => row.options.map(({ node }) => node.id)), [
    ["start"], ["ics"], ["computer-science", "software-engineering"], ["shared-role"],
  ]);
  assert.equal(outlineRows(degree, false).length, 3);
});

test("search and education filters find real nodes and preserve route ranking", () => {
  const routes = selectPathwayRoutes({
    primary_paths: [{ id: "ics", title: "Computing", field: "Technology", stages: routeStages }],
    alternatives: [{ id: "biology", title: "Biology preparation", plan: { id: "biology", title: "Biology", field: "Health", stages: [] } }],
  });
  const matches = searchPathwayRoutes(routes, { text: "software engineering", stage: "Undergraduate study", type: "recommended", field: "Technology" });
  assert.equal(matches[0].route.rank, 0);
  assert.equal(matches[0].entry.node.id, "software-engineering");
  assert.deepEqual(searchPathwayRoutes(routes, { text: "software engineering", stage: "Secondary school" }), []);
});

test("exploration history is isolated by browser account and education context", () => {
  const values = new Map();
  globalThis.localStorage = { getItem: (key) => values.get(key) ?? null, setItem: (key, data) => values.set(key, data) };
  const selection = { id: "study-route", key: "start/ics/software-engineering" };
  writePathwayExploration("student-a:school:PK", selection, [selection]);
  assert.deepEqual(readPathwayExploration("student-a:school:PK"), { location: selection, recent: [selection] });
  assert.deepEqual(readPathwayExploration("student-b:school:PK"), {});
  assert.deepEqual(readPathwayExploration("student-a:diploma:PK"), {});
});
