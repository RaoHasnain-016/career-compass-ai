// Run from frontend with Node 24 and Chrome or Edge. BROWSER_BIN overrides the Edge path.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";

const fixtures = {
  "qa-firebase": `
    export const auth = {currentUser: {uid: "qa-student", displayName: "QA Student",
      emailVerified: true, providerData: [{providerId: "google.com"}],
      getIdToken: async () => sessionStorage.getItem("qa-role") || "student"}};
    export const googleProvider = {};
  `,
  "qa-firebase-auth": `
    export const onAuthStateChanged = (auth, fn) => { queueMicrotask(() => fn(auth.currentUser)); return () => {}; };
    export const createUserWithEmailAndPassword = signInWithEmailAndPassword;
    export function signInWithEmailAndPassword() { throw new Error("Unavailable in browser smoke test"); }
    export const signInWithPopup = signInWithEmailAndPassword;
    export const signOut = async () => {};
    export const updateProfile = async () => {};
  `,
};

let lastChat;
function createFixtureResponses() {
  const analyst = { career_id: "00000000-0000-0000-0000-000000000001", title: "Synthetic Analyst", field: "Data", match_score: 0 };
  let matches = { recommendations: [], match_status: { state: "awaiting_calculation" } };
  const lessons = [{ id: "intro", title: "Start here", source_url: "https://example.org/intro" },
    { id: "practice", title: "Practice together", source_url: "https://example.org/practice" }];
  const course = {
    id: "qa-python", format: "playlist", title: "QA Python Playlist", category: "Programming", provider: "QA Provider",
    source_url: "https://example.org/playlist", difficulty: "beginner", language: "en", lesson_count: 2, lessons,
    skills: ["Python"], publication_status: "published", verification_status: "verified",
    reason: "Matches a subject you selected: Python.",
  };
  const article = {
    ...course, id: "qa-article", format: "article", title: "QA Editorial Reading", category: "Academic skills",
    provider: "QA Learning Center", source_url: "https://example.org/article", lesson_count: 1,
    lessons: [{ id: "read", title: "Reading exercise", source_url: "https://example.org/read" }],
    description: "A short reading guide for research practice.", outcomes: ["Review sources critically."],
  };
  const project = {
    ...course, id: "qa-project", format: "project", title: "QA Analysis Project", category: "Data",
    source_url: "https://example.org/project", lesson_count: 1,
    lessons: [{ id: "build", title: "Prepare your analysis", source_url: "https://example.org/build" }],
  };
  const flatResource = { resource_id: "qa-legacy", resource_type: "article", title: "QA Linked Resource", skill: "Data", platform: "QA Provider", url: "https://example.org/resource" };
  const progress = { total_lessons: 2, completed_lesson_ids: [], percentage: 0, saved: false, dismissed: false };
  const categories = [{ name: "Programming", count: 1 }, { name: "Academic skills", count: 1 }, { name: "Data", count: 1 }];
  const active = () => ({ ...course, progress: { ...progress } });
  const notes = {};
  let evidence = null;
  let latestResult = null;
  let plan = null;
  const knowledgeCheck = () => ({
    version: "qa-1",
    questions: [{ id: "strategy", prompt: "Which step makes an answer easier to check?", options: [{ id: "evidence", label: "Record evidence" }, { id: "guess", label: "Guess only" }] }],
    latest_result: latestResult,
  });
  const planner = () => ({
    profile_stage: "school", career_options: [{ id: analyst.career_id, title: analyst.title, field: analyst.field }],
    plan: plan && {
      ...plan, career_title: plan.career_id ? analyst.title : null, completed_tasks: 0, available_tasks: 1, total_tasks: 2,
      weeks: [{ number: 1, objective: "Learn by practising", skills: ["Python"], tasks: [
        { available: true, course_id: course.id, lesson_id: "practice", course_title: course.title, lesson_title: "Practice together", exercise: "Record the result you observed.", completed: false },
        { available: false, course_id: "retired", lesson_id: "retired", completed: false },
      ] }],
    },
  });
  const planned = () => ({
    personalized: true, recommendations: [active(), project], foundations: [article], recently_added: [active(), article, project],
    featured: [article], recently_verified: [article, project], categories,
    continue_learning: progress.last_accessed_at && !progress.completed_at ? [active()] : [],
    saved: progress.saved ? [active()] : [], recently_viewed: progress.last_accessed_at ? [active()] : [],
    completed: progress.completed_at ? [active()] : [],
    achievements: progress.last_accessed_at ? [{ id: "first-start", title: "First item started", description: "Opened your first lesson." }] : [],
    stats: { started: Number(Boolean(progress.last_accessed_at)), completed: Number(Boolean(progress.completed_at)),
      lessons_completed: progress.completed_lesson_ids.length, active_learning_days: Number(Boolean(progress.last_accessed_at)) },
  });
  return (path, body, role, search) => {
    const json = (data, status = 200) => Response.json(data, { status });
    switch (path) {
      case "/auth/firebase-login":
      case "/auth/me": return json({ role });
      case "/student/profile": return json({ profile: { academic_level: "Bachelor", favorite_subjects: ["Python"], skills: ["Python"], interests: ["Data"] } });
      case "/student-updates/notifications": return json({ items: [], unread_count: 0 });
      case "/student-updates/universities": return json({ domestic: [], international: [] });
      case "/career-discovery/catalog": return json({
        results: [], fields: [], total: 0, eligible_count: 0, catalog_count: 0,
        education_stage: "undergraduate", country: "Pakistan",
      });
      case "/recommendations/me": return json(matches);
      case "/recommendations/generate":
        matches = { recommendations: [analyst], match_status: { state: "available" } };
        return json(matches);
      case "/recommendations/pathways": return json({ primary_paths: [] });
      case `/roadmaps/${analyst.career_id}`: return json({ career: analyst, roadmap: [] });
      case `/resources/recommended/${analyst.career_id}`: return json({ career: analyst, resources: [flatResource] });
      case `/resources/videos/${analyst.career_id}`: return json({ career: analyst, videos: [] });
      case "/resources": return json([flatResource]);
      case "/saved-careers": return json([]);
      case "/learning/hub": return json(planned());
      case "/learning/planner":
        if (body) plan = body;
        return json(planner());
      case "/learning/catalog": {
        const items = [active(), article, project].filter((item) =>
          (!search.has("format") || item.format === search.get("format")) && (!search.has("category") || item.category === search.get("category")));
        return json({ items, categories, offset: 0, total: items.length, facets: { formats: ["playlist", "article", "project"] } });
      }
      case "/learning/courses/qa-python": return json(active());
      case "/learning/courses/qa-article": return json(article);
      case "/learning/courses/qa-project": return json(project);
      case "/learning/courses/qa-python/studio": return json({ notes, project: null, knowledge_check: knowledgeCheck() });
      case "/learning/courses/qa-article/studio": return json({ notes: {}, project: null, knowledge_check: null });
      case "/learning/courses/qa-project/studio": return json({ notes: {}, project: evidence, knowledge_check: null });
      case "/learning/courses/qa-python/notes":
        notes[body.lesson_id] = body.text;
        return json({ notes });
      case "/learning/courses/qa-python/knowledge-check":
        if (body.version !== "qa-1" || !body.answers.strategy) return json({ detail: "Invalid test answer" }, 422);
        latestResult = { score: 1, total: 1, passed: true, feedback: [{ question_id: "strategy", correct: true, explanation: "Evidence lets you revisit the result." }] };
        return json(latestResult);
      case "/learning/courses/qa-project/project":
        evidence = { ...body, submitted_at: "2026-12-03T10:00:00Z" };
        return json({ project: evidence });
      case "/learning/courses/qa-python/state": {
        if (body.saved !== undefined) progress.saved = body.saved;
        if (body.dismissed !== undefined) progress.dismissed = body.dismissed;
        if (body.action) {
          progress.last_accessed_at = "2026-12-03T10:00:00Z";
          progress.last_lesson_id = body.lesson_id;
          progress.last_lesson_title = lessons.find((lesson) => lesson.id === body.lesson_id).title;
        }
        if (body.action === "complete") progress.completed_lesson_ids.push(body.lesson_id);
        progress.percentage = progress.completed_lesson_ids.length * 50;
        if (progress.percentage === 100) progress.completed_at = progress.last_accessed_at;
        return json({ progress });
      }
      case "/chatbot/history": return json({ history: [] });
      case "/chatbot/ask":
        lastChat = body;
        return json({ response: "From your learning catalog: [QA Python Playlist](/learning/item/qa-python).", reply_mode: "learning_guidance" });
      case "/learning/admin/courses": return json({ items: [active()] });
      case "/learning/admin/overview": return json({
        publication: { published: 1, draft: 0, archived: 0 },
        verification: { verified: 1, reviewed: 0, unverified: 0, expired: 0, broken: 0 },
        providers: [{ name: course.provider, count: 1 }], categories,
      });
      default: return json({ detail: "Unconfigured browser test route" }, 404);
    }
  };
}

async function until(check, label) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const result = await check().catch(() => false);
    if (result) return result;
    await delay(120);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

const fixtureResponse = createFixtureResponses();
const server = await createServer({
  configFile: false, envFile: false, server: { host: "127.0.0.1", port: 55694, strictPort: true },
  define: { "import.meta.env.VITE_API_BASE_URL": JSON.stringify("/api") },
  plugins: [react(), {
    name: "offline-smoke-fixtures",
    enforce: "pre",
    resolveId(id) {
      if (id.endsWith("/firebase/firebase")) return "\0qa-firebase";
      if (id === "firebase/auth") return "\0qa-firebase-auth";
    },
    load(id) { return fixtures[id.slice(1)]; },
    configureServer(server) {
      server.middlewares.use("/api", async (request, response) => {
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;
        const url = new URL(request.url, "http://fixture.test");
        const role = request.headers.authorization?.slice(7) || "student";
        const fixture = fixtureResponse(url.pathname, body, role, url.searchParams);
        response.writeHead(fixture.status, { "content-type": "application/json" });
        response.end(await fixture.text());
      });
    },
  }],
});
await server.listen();
const port = server.httpServer.address().port;
const origin = `http://127.0.0.1:${port}`;
const profile = await mkdtemp(join(tmpdir(), "career-learning-browser-"));
const binary = process.env.BROWSER_BIN || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const browser = spawn(binary, ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-background-networking",
  "--remote-allow-origins=*",
  "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { windowsHide: true, stdio: "ignore" });

let ws;
try {
  const debugging = await until(async () => (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0], "local browser");
  const targets = await (await fetch(`http://127.0.0.1:${debugging}/json/list`, { signal: AbortSignal.timeout(5000) })).json();
  ws = new WebSocket(targets.find((target) => target.type === "page").webSocketDebuggerUrl);
  await Promise.race([
    new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; }),
    delay(5000, null, { ref: false }).then(() => { throw new Error("Browser socket did not connect"); }),
  ]);
  let id = 0;
  let loggedErrors = 0;
  const pending = new Map();
  ws.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === "Runtime.exceptionThrown" && loggedErrors++ < 5) {
      console.error(message.params.exceptionDetails.exception?.description);
    }
    if (pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
    }
  };
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const callId = ++id;
    const timeout = setTimeout(() => {
      pending.delete(callId);
      reject(new Error(`Browser command timed out: ${method}`));
    }, 8000);
    timeout.unref();
    pending.set(callId, { resolve: (result) => { clearTimeout(timeout); resolve(result); },
      reject: (error) => { clearTimeout(timeout); reject(error); } });
    ws.send(JSON.stringify({ id: callId, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || expression);
    return result.result.value;
  };
  const waitForText = (value) => until(() => evaluate(`document.body.innerText.includes(${JSON.stringify(value)})`), value);
  const waitForHeading = (value) => until(
    () => evaluate(`document.querySelector("main h1")?.textContent.includes(${JSON.stringify(value)})`), value,
  );
  const clickText = (value) => until(() => evaluate(`(() => {
    const control = [...document.querySelectorAll("button, a")].find((el) =>
      el.textContent.trim() === ${JSON.stringify(value)} && !el.disabled && el.getClientRects().length > 0);
    if (!control) return false;
    control.click();
    return true;
  })()`), value);
  const fill = (selector, value) => evaluate(`(() => {
    const node = document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), "value").set.call(node, ${JSON.stringify(value)});
    node.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  const navigate = (path) => cdp("Page.navigate", { url: origin + path });
  const width = (value) => cdp("Emulation.setDeviceMetricsOverride", { width: value, height: 850, deviceScaleFactor: 1, mobile: false });
  const screenFits = () => evaluate("document.documentElement.scrollWidth <= innerWidth + 1");
  await cdp("Runtime.enable");
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });

  await width(320);
  for (const [path, title] of [["/dashboard", "Your learning hub"], ["/learning", "Playlists and videos"],
    ["/learning?category=Programming", "Catalog results"], ["/learning/item/qa-python", "Curriculum"]]) {
    await navigate(path);
    await waitForText(path.includes("?category") ? "1–1 of 1 results" : title);
    assert.equal(await screenFits(), true, `320px overflow on ${path}`);
    if (path === "/dashboard") {
      await until(() => evaluate(`[...document.querySelectorAll(".overview-learning-spotlight img")].some(
        (image) => image.complete && image.naturalWidth > 0 && image.currentSrc.includes("/learning-artwork/")
      )`), "responsive dashboard artwork");
    }
  }
  await clickText("Start learning");
  await waitForText("0 of 2 lessons complete");
  assert.equal(await evaluate("document.activeElement.textContent.trim()"), "Start here");
  await clickText("Mark lesson complete");
  await waitForText("1 of 2 lessons complete");
  await clickText("Next lesson");
  await waitForText("Lesson 2 of 2");
  await clickText("Save");
  await waitForText("Saved");
  await waitForText("Lesson notes");
  await fill('#studio-notes textarea', "Practice note saved only in the test account.");
  await clickText("Save note");
  await waitForText("Note saved to your account.");
  await evaluate('document.querySelector(\'input[value="evidence"]\').click()');
  await clickText("Check answers");
  await waitForText("Check passed");
  await evaluate(`Object.defineProperties(navigator, {
    share: { value: undefined, configurable: true },
    clipboard: { value: { writeText: async (url) => { window.qaCopied = url; } }, configurable: true },
  })`);
  await clickText("Share");
  await waitForText("Link copied.");
  assert.equal(await evaluate("window.qaCopied"), origin + "/learning/item/qa-python");
  assert.equal(await evaluate('document.querySelector(".learning-viewer a").href'), "https://example.org/practice");
  await evaluate('document.querySelector(".student-brand").click()');
  await waitForText("50% complete");
  await waitForText("Practice together");
  await clickText("Resume learning");
  await waitForText("Lesson 2 of 2");
  await clickText("Ask AI");
  await until(() => evaluate('document.querySelector("textarea")?.value.includes("start this course")'), "course chat prompt");
  await until(() => evaluate('document.querySelector(\'button[aria-label="Send message"]\')?.disabled === false'), "enabled send action");
  await evaluate('document.querySelector(\'button[aria-label="Send message"]\').click()');
  await waitForText("Learning catalog guidance");
  assert.equal(lastChat.learning_course_id, "qa-python");
  assert.equal(await screenFits(), true, "320px overflow in chatbot");
  assert.equal(await evaluate('matchMedia("(prefers-reduced-motion: reduce)").matches'), true);

  await navigate("/learning-plan");
  await waitForText("Create learning plan");
  await evaluate(`(() => {
    const goal = document.querySelector(".studio-planner-fields select");
    goal.value = "00000000-0000-0000-0000-000000000001";
    goal.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await clickText("Create learning plan");
  await waitForText("Learning plan saved.");
  await waitForText("This planned lesson is no longer available.");
  await clickText("Practice together");
  await waitForText("Lesson 2 of 2");
  await waitForText("Lesson notes");
  assert.equal(await evaluate('document.querySelector("#studio-notes textarea").value'), "Practice note saved only in the test account.");
  await waitForText("Check passed");

  await navigate("/learning/projects");
  await waitForHeading("Project Lab");
  await waitForText("QA Analysis Project");
  await clickText("QA Analysis Project");
  await waitForText("Project evidence");
  await fill("#studio-evidence textarea", "I prepared a short analysis of sample data.");
  await fill("#studio-evidence input", "https://example.org/evidence");
  await clickText("Save project evidence");
  await waitForText("Project evidence saved to your account.");
  assert.equal(await evaluate('document.querySelector("#studio-evidence a").href'), "https://example.org/evidence");
  assert.equal(await screenFits(), true, "320px overflow in project studio");

  await navigate("/learning/item/qa-article");
  await waitForHeading("QA Editorial Reading");
  await waitForText("Reading guide");
  assert.equal(await evaluate('document.querySelector(".studio-contents")?.getAttribute("aria-label")'), "On this page");
  assert.equal(await screenFits(), true, "320px overflow in article reader");

  const existingRoutes = [
    ["/recommendations", "Career Recommendations"], ["/career-discovery", "Career Discovery"],
    ["/roadmap", "Career roadmap"], ["/skill-gap", "Skill gap analysis"],
    ["/resources", "Learning Resources"], ["/resource/qa-legacy", "QA Linked Resource"],
    ["/profile", "My profile"], ["/universities", "University & study options"],
    ["/notifications", "Notifications"], ["/settings", "Settings"],
  ];
  for (const [path, heading] of existingRoutes) {
    await navigate(path);
    await waitForHeading(heading);
    assert.equal(await screenFits(), true, `320px overflow on ${path}`);
  }

  await width(768);
  for (const [path, heading] of [["/learning", "Learning Hub"], ["/learning/item/qa-python", "QA Python Playlist"], ["/learning-plan", "Learning Planner"]]) {
    await navigate(path);
    await waitForHeading(heading);
    assert.equal(await screenFits(), true, `768px overflow on ${path}`);
  }

  await width(1440);
  await navigate("/admin/learning");
  await waitForText("Your learning hub");
  await waitForText("Ready to calculate");
  await clickText("Calculate career matches");
  await waitForText("Career matches updated.");
  await waitForText("Synthetic Analyst");
  assert.equal(await evaluate('document.querySelector(".overview-metrics .overview-metric strong")?.textContent'), "0%");
  assert.equal(await screenFits(), true, "1440px overflow on dashboard");
  await evaluate('sessionStorage.setItem("qa-role", "admin")');
  await navigate("/admin/learning");
  await waitForHeading("Learning content");
  await waitForText("Catalog health");
  await clickText("Add learning item");
  await waitForText("Create draft");
  assert.equal(await screenFits(), true, "desktop admin overflow");
  console.log("Browser smoke PASS: workspace routes at 320 px, learning screens at 768 px, dashboard/admin at 1440 px, calculation, playlist progress, share, notes, checks, planned lessons, project evidence, and chatbot.");
} finally {
  ws?.close();
  browser.kill();
  server.httpServer.closeAllConnections();
  await server.close();
}
