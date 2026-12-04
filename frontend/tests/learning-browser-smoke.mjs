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
  const lessons = [{ id: "intro", title: "Start here", source_url: "https://example.org/intro",
    playback: { provider: "youtube", url: "https://www.youtube.com/watch?v=AAAAAAAAAAA", approved: true } },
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
  const opportunity = {
    id: "00000000-0000-0000-0000-000000000012", title: "QA Undergraduate Scholarship",
    summary: "A synthetic scholarship notice for the education browser fixture.",
    category: "scholarship", source: "QA University", organization: "QA University", country: "Pakistan",
    url: "https://example.org/scholarship", eligibility: "Undergraduate students",
    published_at: "2026-12-03T10:00:00Z", last_verified_at: "2026-12-03T10:30:00Z",
    deadline: "2026-12-31", verification_status: "verified", status: "published", saved: false,
  };
  const notification = {
    ...opportunity, id: `education:${opportunity.id}`, read: false, priority: "normal",
    url: `/education-updates?opportunity=${opportunity.id}`,
  };
  const progress = { total_lessons: 2, completed_lesson_ids: [], percentage: 0, saved: false, dismissed: false };
  const projectProgress = { total_lessons: 1, completed_lesson_ids: [], percentage: 0 };
  const categories = [{ name: "Programming", count: 1 }, { name: "Academic skills", count: 1 }, { name: "Data", count: 1 }];
  const active = () => ({ ...course, progress: { ...progress } });
  const notes = {};
  const playback = {};
  let evidence = null;
  let latestResult = null;
  let plan = null;
  let scheduledDay;
  const knowledgeCheck = () => ({
    version: "qa-1",
    questions: [{ id: "strategy", prompt: "Which step makes an answer easier to check?", options: [{ id: "evidence", label: "Record evidence" }, { id: "guess", label: "Guess only" }] }],
    latest_result: latestResult, attempts: latestResult ? [latestResult] : [],
  });
  const planner = () => ({
    profile_stage: "school", career_options: [{ id: analyst.career_id, title: analyst.title, field: analyst.field }],
    plan: plan && {
      ...plan, career_title: plan.career_id ? analyst.title : null, completed_tasks: 0, available_tasks: 1, total_tasks: 2,
      weeks: [{ number: 1, objective: "Learn by practising", skills: ["Python"], tasks: [
        { available: true, course_id: course.id, lesson_id: "practice", course_title: course.title, lesson_title: "Practice together", exercise: "Record the result you observed.", completed: false, scheduled_day: scheduledDay || plan.study_days?.[0] },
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
      case "/student-updates/notifications": return json({ items: [notification], unread_count: 1 });
      case "/student-updates/notifications/history": return json({ items: [], has_more: false });
      case "/student-updates/notifications/preferences":
        return json({ disabled_categories: [], reminder_days: [7, 3, 1], timezone: "UTC" });
      case "/student-updates/universities": return json({ domestic: [], international: [] });
      case "/student-updates/education": {
        const query = (search.get("q") || "").toLowerCase();
        const items = opportunity.title.toLowerCase().includes(query) ? [opportunity] : [];
        return json({ items, total: items.length, limit: 12, categories: { scholarship: "Scholarships" }, stage: "undergraduate" });
      }
      case `/student-updates/education/${opportunity.id}`: return json(opportunity);
      case "/admin/education-content/sources": return json({ items: [] });
      case "/admin/education-content/announcements": return json({ items: [], fields: [], has_more: false });
      case "/career-discovery/catalog": return json({
        results: [], fields: [], total: 0, match_count: 0, eligible_count: 0, catalog_count: 0,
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
      case "/learning/planner/reschedule":
        scheduledDay = body.study_day;
        return json(planner());
      case "/learning/portfolio":
        return json({ projects: evidence?.in_portfolio ? [{ ...project, available: true, project: evidence }] : [] });
      case "/learning/catalog": {
        const items = [active(), article, project].filter((item) =>
          (!search.has("format") || item.format === search.get("format")) &&
          (!search.has("category") || item.category === search.get("category")) &&
          (!search.has("q") || item.title.toLowerCase().includes(search.get("q").toLowerCase())));
        return json({ items, categories, offset: 0, total: items.length, facets: { formats: ["playlist", "article", "project"] } });
      }
      case "/learning/courses/qa-python": return json(active());
      case "/learning/courses/qa-article": return json(article);
      case "/learning/courses/qa-project": return json({ ...project, progress: projectProgress });
      case "/learning/courses/qa-python/studio": return json({ notes, playback, project: null, knowledge_check: knowledgeCheck() });
      case "/learning/courses/qa-python/playback": {
        const { lesson_id, ...position } = body;
        playback[lesson_id] = { ...position, watched_at: "2026-12-03T10:00:00Z" };
        return json({ playback: playback[lesson_id] });
      }
      case "/learning/courses/qa-article/studio": return json({ notes: {}, project: null, knowledge_check: null });
      case "/learning/courses/qa-project/studio": return json({ notes: {}, project: evidence, knowledge_check: null });
      case "/learning/courses/qa-python/notes":
        notes[body.lesson_id] = body.text;
        return json({ notes });
      case "/learning/courses/qa-python/knowledge-check":
        if (body.version !== "qa-1" || !body.answers.strategy) return json({ detail: "Invalid test answer" }, 422);
        latestResult = { attempt_id: "qa-attempt", score: 1, total: 1, passed: true,
          feedback: [{ question_id: "strategy", correct: true, correct_answer: "Record evidence", explanation: "Evidence lets you revisit the result." }] };
        return json(latestResult);
      case "/learning/courses/qa-project/project":
        evidence = { ...body, status: projectProgress.completed_at ? "completed" : "submitted", submitted_at: "2026-12-03T10:00:00Z" };
        return json({ project: evidence });
      case "/learning/courses/qa-project/portfolio":
        if (body.listed && !projectProgress.completed_at) return json({ detail: "Project steps must be complete" }, 409);
        evidence.in_portfolio = body.listed;
        return json({ project: evidence });
      case "/learning/courses/qa-project/state": {
        projectProgress.last_lesson_id = body.lesson_id;
        projectProgress.last_accessed_at = "2026-12-03T10:00:00Z";
        if (body.action === "complete") {
          projectProgress.completed_lesson_ids = [body.lesson_id];
          projectProgress.completed_at = projectProgress.last_accessed_at;
          projectProgress.percentage = 100;
        }
        return json({ progress: projectProgress });
      }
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
  await cdp("Network.enable");
  await cdp("Network.setBlockedURLs", { urls: ["https://www.youtube-nocookie.com/*"] });
  const installMockPlayer = () => evaluate(`
    window.YT = {
      PlayerState: { PLAYING: 1, PAUSED: 2 },
      Player: class {
        constructor(frame, { events }) {
          let position = 0;
          queueMicrotask(() => events.onReady());
          window.qaProvider = {
            pauseAt(value) {
              events.onStateChange({ data: 1 });
              position = value;
              events.onStateChange({ data: 2 });
            },
            fail() { events.onError({ data: 101 }); },
          };
          this.getCurrentTime = () => position;
        }
        getDuration() { return 300; }
        destroy() {}
      },
    };
    true;
  `);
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
  assert.equal(await evaluate('Boolean(document.querySelector(".studio-video-frame"))'), false);
  await installMockPlayer();
  await clickText("Play video");
  await until(() => evaluate("Boolean(window.qaProvider)"), "mock video player");
  await evaluate("window.qaProvider.pauseAt(63)");
  await waitForText("Saved position 1:03");
  assert.equal(await screenFits(), true, `320px overflow in video player: ${await evaluate(
    `[...document.querySelectorAll("main *")].filter((node) => node.getBoundingClientRect().right > innerWidth).slice(0, 8).map((node) => node.className).join(", ")`
  )}`);
  await navigate("/learning/item/qa-python");
  await waitForText("Resume video at 1:03");
  await installMockPlayer();
  await clickText("Resume video at 1:03");
  await until(() => evaluate("Boolean(window.qaProvider)"), "mock video resume");
  assert.equal(await evaluate('new URL(document.querySelector(".studio-video-media").src).searchParams.get("start")'), "63");
  await evaluate("window.qaProvider.fail()");
  await waitForText("In-app playback is unavailable");
  assert.equal(await evaluate('document.querySelector(".learning-viewer a").href'), "https://example.org/intro");
  await waitForText("0 of 2 lessons complete");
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
  await waitForText("Attempt history");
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
  await navigate("/learning/item/qa-python?lesson=practice");
  await clickText("Ask AI about lesson");
  await until(() => evaluate('document.querySelector("textarea")?.value.includes("understand this lesson")'), "lesson chat prompt");
  await until(() => evaluate('document.querySelector(\'button[aria-label="Send message"]\')?.disabled === false'), "lesson chat send action");
  await evaluate('document.querySelector(\'button[aria-label="Send message"]\').click()');
  await waitForText("Learning catalog guidance");
  assert.equal(lastChat.learning_lesson_id, "practice");
  assert.equal(await screenFits(), true, "320px overflow in chatbot");
  assert.equal(await evaluate('matchMedia("(prefers-reduced-motion: reduce)").matches'), true);

  await navigate("/learning-plan");
  await waitForText("Create learning plan");
  await evaluate(`(() => {
    const goal = document.querySelector(".studio-planner-fields select");
    goal.value = "00000000-0000-0000-0000-000000000001";
    goal.dispatchEvent(new Event("change", { bubbles: true }));
    const days = document.querySelectorAll(".studio-study-days input");
    days[0].click();
    days[2].click();
  })()`);
  await clickText("Create learning plan");
  await waitForText("Learning plan saved.");
  await waitForText("This planned lesson is no longer available.");
  await until(() => evaluate('Boolean(document.querySelector(".studio-reschedule summary"))'), "reschedule control");
  await evaluate('document.querySelector(".studio-reschedule summary").click(); document.querySelector(".studio-move-task select[name=day]").value = "3"');
  await clickText("Move lesson");
  await waitForText("Lesson rescheduled.");
  await waitForText("Wednesday");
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
  await clickText("Start project");
  await clickText("Mark step complete");
  await waitForText("1 of 1 steps complete");
  await fill("#studio-evidence textarea", "I prepared a short analysis of sample data.");
  await fill("#studio-evidence label:nth-of-type(3) textarea", "I learned to write down the assumptions.");
  await fill("#studio-evidence input", "https://example.org/evidence");
  await clickText("Save project evidence");
  await waitForText("Project evidence saved to your account.");
  assert.equal(await evaluate('document.querySelector("#studio-evidence a").href'), "https://example.org/evidence");
  assert.equal(await screenFits(), true, "320px overflow in project studio");
  await clickText("Add to private portfolio");
  await waitForText("Remove from portfolio");
  await navigate("/learning/projects?view=portfolio");
  await waitForText("I prepared a short analysis of sample data.");
  await waitForText("I learned to write down the assumptions.");
  await clickText("Remove from portfolio");
  await waitForText("Your portfolio is empty");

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

  await navigate("/education-updates");
  await waitForHeading("Education Updates");
  await waitForText("QA Undergraduate Scholarship");
  assert.equal(await evaluate('document.querySelector(".education-opportunity a").href'), "https://example.org/scholarship");
  assert.equal(await screenFits(), true, "320px overflow in education updates");
  await navigate("/notifications");
  await waitForHeading("Notifications");
  await waitForText("QA Undergraduate Scholarship");
  assert.equal(await screenFits(), true, "320px overflow in notification inbox");
  await clickText("Preferences");
  await waitForText("Remind me before verified deadlines");
  assert.equal(await screenFits(), true, "320px overflow in notification preferences");

  await navigate("/search");
  await waitForHeading("Search workspace");
  await fill('.workspace-search-form input[name="q"]', "Python");
  await evaluate('document.querySelector(".workspace-search-form button[type=submit]").click()');
  await waitForText("QA Python Playlist");
  await waitForText("No matching results in this area.");
  assert.equal(await screenFits(), true, "320px overflow in workspace search");
  assert.equal(await evaluate('document.querySelectorAll(".workspace-search-section").length'), 3);
  await evaluate(`(() => {
    const scope = document.querySelector('.workspace-search-form select[name="scope"]');
    scope.value = "learning";
    scope.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await until(() => evaluate('new URL(location.href).searchParams.get("scope") === "learning" && document.querySelectorAll(".workspace-search-section").length === 1'), "learning-only search scope");
  await waitForText("QA Python Playlist");
  assert.equal(await evaluate('document.querySelectorAll(".workspace-search-section").length'), 1);
  assert.equal(await evaluate('new URL(location.href).searchParams.get("q")'), "Python");
  await fill('.workspace-search-form input[name="q"]', "not-in-fixture");
  await evaluate('document.querySelector(".workspace-search-form button[type=submit]").click()');
  await waitForText("No matching results in this area.");
  assert.equal(await screenFits(), true, "320px overflow in scoped search filters");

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
  await navigate("/admin/education");
  await waitForHeading("Education content");
  await waitForText("No announcements have been added.");
  assert.equal(await screenFits(), true, "1440px overflow in education admin announcements");
  await clickText("Sources");
  await waitForText("Register a source");
  assert.equal(await screenFits(), true, "1440px overflow in education admin sources");
  console.log("Browser smoke PASS: workspace routes, scoped search, education feed and notifications at 320 px, learning screens at 768 px, dashboard and learning/education administration at 1440 px, mock video resume and fallback, calculation, playlist progress, share, notes, checks, rescheduling, private portfolio, and course/lesson chatbot prompts.");
} finally {
  ws?.close();
  browser.kill();
  server.httpServer.closeAllConnections();
  await server.close();
}
