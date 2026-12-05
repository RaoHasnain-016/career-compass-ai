// Run from frontend with Node 24 and Chrome or Edge. BROWSER_BIN overrides the Edge path.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";

const fixtures = {
  "qa-firebase": `
    export const auth = {get currentUser() {
      const role = sessionStorage.getItem("qa-role") || "student";
      if (role === "guest") return null;
      return {uid: "qa-" + role, displayName: "QA Student", email: "qa@example.invalid",
        emailVerified: role !== "unverified",
        metadata: {lastSignInTime: sessionStorage.getItem("qa-sign-in-time")},
        providerData: [{providerId: role === "unverified" ? "password" : "google.com"}],
        reload: async () => {}, getIdToken: async () => role};
    }};
    export const googleProvider = {};
  `,
  "qa-firebase-auth": `
    export const onAuthStateChanged = (auth, fn) => { queueMicrotask(() => fn(auth.currentUser)); return () => {}; };
    export const createUserWithEmailAndPassword = signInWithEmailAndPassword;
    export async function signInWithEmailAndPassword(auth) {
      if (!sessionStorage.getItem("qa-enable-sign-in")) throw new Error("Unavailable in browser smoke test");
      sessionStorage.setItem("qa-role", "student");
      sessionStorage.setItem("qa-sign-in-time", new Date().toUTCString());
      return {user: auth.currentUser};
    }
    export const signInWithPopup = signInWithEmailAndPassword;
    export const signOut = async () => { sessionStorage.setItem("qa-role", "guest"); };
    export const updateProfile = async () => {};
    export const sendEmailVerification = async () => {};
    export const sendPasswordResetEmail = async () => {};
  `,
};

const enginePathwayFixture = process.argv.includes("--pathway-explorer") ? JSON.parse(execFileSync("python", ["-B", "-c", `
import json
from app.services.pathway_plan_service import build_pathway_recommendations

profile = dict(academic_level="Matric", class_degree="Class 10", country="Pakistan", age="16", marks_cgpa=83,
               favorite_subjects=["Computer Science", "Mathematics"], weak_subjects=["Biology"],
               interests=["Software & apps", "Technology"], skills=["Programming"],
               study_preference="Video-based learning | Career direction: Technology")
print(json.dumps({"profile": profile, "pathways": build_pathway_recommendations(profile)}))
`], { cwd: fileURLToPath(new URL("../../backend", import.meta.url)), encoding: "utf8" })) : null;
const healthFixture = process.argv.includes("--health-assessment") ? JSON.parse(execFileSync("python", ["-B", "-c", `
import json
from types import SimpleNamespace
from unittest.mock import Mock
from app.services.career_assessment_service import assessment_state, record_assessment_answer
from app.services.learning_service import learning_signals, recommend_courses
from app.services.learning_sources import curated_courses
from app.services.pathway_plan_service import build_pathway_recommendations

profile = SimpleNamespace(academic_level="Matric", class_degree="Science", country="Pakistan", age="16", marks_cgpa=78,
    favorite_subjects=["Biology", "Chemistry", "English", "General Science"], weak_subjects=["Mathematics", "Computer Science"],
    interests=[], skills=["Scientific Observation", "Communication"], selected_career_id=None,
    study_preference="Video-based learning | Education stream: Science | Career direction: Health & Science")
db = Mock()
db.scalar.return_value = profile
catalog = curated_courses()
courses = recommend_courses(catalog, learning_signals(db, "health-student"), profile_only=True)
home = {"recommendations": courses, "personalized_formats": {
    kind: [course for course in courses if course["format"] == kind] for kind in ("course", "path", "article", "video", "playlist", "project")
}, "practical_courses": [item for item in catalog if item.get("practical_course")]}
payload = {"profile": vars(profile).copy(), "pathways": build_pathway_recommendations(profile), "home": home}
states = [assessment_state(profile)]
for question, choice in (("focus", "health"), ("approach", "evidence"), ("experience", "new")):
    profile.study_preference, state = record_assessment_answer(profile, question, choice)
    states.append(state)
print(json.dumps({**payload, "states": states}))
`], { cwd: fileURLToPath(new URL("../../backend", import.meta.url)), encoding: "utf8",
  env: { ...process.env, PYTHON_DOTENV_DISABLED: "1", DATABASE_URL: "sqlite+pysqlite:///:memory:", PYTHONUTF8: "1" } })) : null;
let lastChat;
let pathwayMode = "ready";
function createFixtureResponses() {
  const analyst = { career_id: "00000000-0000-0000-0000-000000000001", title: "Synthetic Analyst", field: "Data", match_score: 0 };
  const shortlistTest = process.argv.includes("--shortlist");
  let assessmentStep = 0;
  const pathway = {
    id: "qa-computing-pathway", title: "QA Computing Pathway", kind: "pathway", route_type: "Study pathway",
    field: "Technology", description: "Explore computing through further education.",
    education_requirement: "Finish your current qualification.", skills: ["Programming"],
    next_steps: ["Compare computing subject options."], stages: [], available: true,
  };
  const savedByRole = { career: new Set(), discovery: new Set() };
  const pathwayBookmarks = new Map();
  const enginePlans = enginePathwayFixture
    ? [...enginePathwayFixture.pathways.primary_paths, ...enginePathwayFixture.pathways.alternatives.map(({ plan }) => plan)] : [];
  function findStage(stages, id) {
    for (const node of stages) {
      if (node.id === id) return node;
      const child = findStage(node.branches || [], id);
      if (child) return child;
    }
    return null;
  }
  const stage = { stage_id: "00000000-0000-0000-0000-000000000002", career_id: analyst.career_id,
    stage_order: 1, title: "Build a starter project", description: "Collect a small example dataset.", required_skills: ["Data"] };
  const study = { id: "study-qa", institution: "QA University", title: "Data science degree",
    country: "Pakistan", url: "https://example.org/official-study", level: "Bachelor", note: "Review the programme requirements." };
  let matches = shortlistTest ? { recommendations: [analyst], match_status: { state: "available" } }
    : { recommendations: [], match_status: { state: "awaiting_calculation" } };
  const lessons = [{ id: "intro", title: "Start here", source_url: "https://example.org/intro",
    playback: { provider: "youtube", url: "https://www.youtube.com/watch?v=AAAAAAAAAAA", approved: true } },
    { id: "practice", title: "Practice together", source_url: "https://example.org/practice" }];
  const course = {
    id: "qa-python", format: "playlist", title: "QA Python Playlist", category: "Programming", provider: "QA Provider",
    source_url: "https://example.org/playlist", difficulty: "beginner", language: "en", lesson_count: 2, lessons,
    skills: ["Python"], publication_status: "published", verification_status: "verified",
    reason: "Matches a subject you selected: Python.", catalog_added_at: "2026-12-03T09:00:00Z",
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
  const formatItems = Object.fromEntries(["course", "path", "video"].map((format) => [`qa-${format}`,
    { ...course, id: `qa-${format}`, format, title: `QA ${format} item` }]));
  const unrelated = { ...article, id: "qa-unrelated", title: "QA Unrelated Featured Guide", reason: null };
  const practical = { ...formatItems["qa-course"], id: "qa-practical", title: "QA Practical Marketing Course",
    reason: null, outcomes: ["Create a sample marketing brief."] };
  const opportunity = {
    id: "00000000-0000-0000-0000-000000000012", title: "QA Undergraduate Scholarship",
    summary: "A synthetic scholarship notice for the education browser fixture.",
    category: "scholarship", source: "QA University", organization: "QA University", country: "Pakistan",
    url: "https://example.org/scholarship", eligibility: "Undergraduate students",
    published_at: "2026-12-03T10:00:00Z", last_verified_at: "2026-12-03T10:30:00Z",
    deadline: "2026-12-31", verification_status: "verified", status: "published", saved: false,
    location: "Islamabad", application_url: "https://example.org/apply",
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
  let emailEnabled = false;
  let deliveryStatus = "permanently_failed";
  let sourceStatus = "succeeded";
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
    featured: [unrelated, article], recently_verified: [article, project], categories,
    learner_context: { career_goal: "QA Analyst", learning_priority: "skill_gaps", target_skills: ["Python"] },
    skill_gap_courses: [{ skill: "Python", items: [active()] }],
    personalized_formats: { course: [formatItems["qa-course"]], video: [formatItems["qa-video"]], playlist: [active()],
      article: [article], project: [project] },
    practical_courses: [practical],
    continue_learning: progress.last_accessed_at && !progress.completed_at ? [active()] : [],
    saved: progress.saved ? [active()] : [], recently_viewed: progress.last_accessed_at ? [active()] : [],
    completed: progress.completed_at ? [active()] : [],
    achievements: progress.last_accessed_at ? [{ id: "first-start", title: "First item started", description: "Opened your first lesson." }] : [],
    stats: { started: Number(Boolean(progress.last_accessed_at)), completed: Number(Boolean(progress.completed_at)),
      lessons_completed: progress.completed_lesson_ids.length, active_learning_days: Number(Boolean(progress.last_accessed_at)) },
  });
  return (path, body, role, search, method) => {
    const json = (data, status = 200) => Response.json(data, { status });
    if (enginePathwayFixture && path.startsWith("/saved-careers/discovery")) {
      const saved = pathwayBookmarks.get(role) || new Set();
      pathwayBookmarks.set(role, saved);
      if (method === "GET") return json({ saved_options: enginePlans.filter(({ id }) => saved.has(id)) });
      const plan = enginePlans.find(({ id }) => path === `/saved-careers/discovery/${id}`);
      if (!plan) return json({ detail: "Unavailable" }, 404);
      if (method === "PUT") { saved.add(plan.id); return json({ saved_option: plan }); }
      if (method === "DELETE") { saved.delete(plan.id); return new Response(null, { status: 204 }); }
    }
    const formatId = path.split("/")[3];
    if (path.startsWith("/learning/courses/") && formatItems[formatId]) {
      return json(path.endsWith("/studio") ? { notes: {} } : formatItems[formatId]);
    }
    switch (path) {
      case "/auth/firebase-login":
      case "/auth/me": return json({ role });
      case "/student/profile":
        if (enginePathwayFixture && pathwayMode === "incomplete") return json({ detail: "Student profile not found." }, 404);
        return json({ profile: healthFixture?.profile || enginePathwayFixture?.profile || { academic_level: "Bachelor", favorite_subjects: ["Python"], skills: ["Python"], interests: ["Data"] } });
      case "/student-updates/notifications": return json({ items: [notification], unread_count: 1 });
      case "/student-updates/notifications/history": return json({ items: [], has_more: false });
      case "/student-updates/notifications/preferences":
        return json({ disabled_categories: [], reminder_days: [7, 3, 1], timezone: "UTC" });
      case "/student-updates/notification-channels":
        if (body) emailEnabled = body.email_enabled;
        return json({ email_available: true, email_verified: true, email_enabled: emailEnabled,
          push_available: true, push_public_key: "example-key-unused-in-fixture", push_subscribed: false });
      case "/student-updates/universities": return json({ domestic: [study], international: [], sources: [], stage: "undergraduate" });
      case "/student-updates/education": {
        const query = (search.get("q") || "").toLowerCase();
        const items = opportunity.title.toLowerCase().includes(query)
          && (!search.has("location") || opportunity.location.toLowerCase().includes(search.get("location").toLowerCase()))
          && (!search.has("deadline_from") || opportunity.deadline >= search.get("deadline_from"))
          && (!search.has("deadline_to") || opportunity.deadline <= search.get("deadline_to")) ? [opportunity] : [];
        return json({ items, total: items.length, limit: 12, categories: { scholarship: "Scholarships" }, stage: "undergraduate" });
      }
      case `/student-updates/education/${opportunity.id}`: return json(opportunity);
      case "/admin/education-content/sources": return json({ items: [] });
      case "/admin/education-content/announcements": return json({ items: [], fields: [], has_more: false });
      case "/admin/education-content/refresh-status": return json({ status: "succeeded", counts: { imported: 0 } });
      case "/admin/users": return json({ users: [] });
      case "/admin/dashboard": return json({ stats: { total_users: 2 }, popular_careers: [] });
      case "/admin/recommendation-diagnostics": return json({ active_careers: 1 });
      case "/admin/notification-delivery": return json({
        counts: { [deliveryStatus]: 1 }, channels: { in_app: true, email: true, push: false }, total: 1,
        items: [{ delivery_id: "00000000-0000-0000-0000-000000000022", event_id: "qa-scholarship-notice",
          title: "QA delivery notice", event_type: "education", channel: "email", status: deliveryStatus,
          attempt_count: 4, can_retry: deliveryStatus === "permanently_failed" }],
      });
      case "/admin/notification-delivery/00000000-0000-0000-0000-000000000022/retry":
        deliveryStatus = "retry_scheduled";
        return json({ status: deliveryStatus });
      case "/admin/notification-delivery/00000000-0000-0000-0000-000000000022/attempts":
        return json({ items: [{ number: 1, result: "retry_scheduled", provider_status: "timeout" }] });
      case "/careers": return json({ careers: [analyst] });
      case `/careers/${analyst.career_id}`: return json(analyst);
      case "/career-discovery/matches":
      case "/career-discovery/catalog": return json({
        results: shortlistTest ? [pathway] : [], fields: [], total: Number(shortlistTest),
        match_count: Number(shortlistTest), eligible_count: Number(shortlistTest), catalog_count: Number(shortlistTest),
        education_stage: "undergraduate", country: "Pakistan",
      });
      case "/recommendations/me": return json(enginePathwayFixture || healthFixture ? {
        recommendations: [], match_status: { state: "study_pathways" }, discovery_path: "/career-discovery?view=matches",
      } : matches);
      case "/recommendations/generate":
        matches = { recommendations: [analyst], match_status: { state: "available" } };
        return json(matches);
      case "/recommendations/pathways":
        if (healthFixture) return json(healthFixture.pathways);
        if (enginePathwayFixture) {
          if (pathwayMode === "error") return json({ detail: "Fixture pathway error" }, 503);
          if (pathwayMode === "incomplete") return json({ status: "profile_needed", primary_paths: [], alternatives: [] });
          return json(enginePathwayFixture.pathways);
        }
        return json(shortlistTest ? {
          primary_paths: [pathway], alternatives: [], status: "ready", education_stage: "undergraduate", country: "PK",
        } : { primary_paths: [] });
      case "/recommendations/assessment":
        if (!healthFixture) return json({ status: "profile_needed" });
        if (method === "PUT") {
          const state = healthFixture.states[assessmentStep];
          if (body.reset) assessmentStep = 0;
          else {
            if (body.question_id !== state.question?.id || !state.question.choices.some(({ id }) => id === body.choice)) {
              return json({ detail: "Choose the current answer." }, 422);
            }
            assessmentStep++;
          }
        }
        return json(healthFixture.states[assessmentStep]);
      case "/resources/pathways": {
        const plan = enginePlans.find(({ id }) => id === search.get("pathway_id"));
        const node = plan && findStage(plan.stages, search.get("stage_id"));
        if (!node) return json({ detail: "Unavailable stage" }, 404);
        return json({ status: "ready", career: { title: node.title, field: plan.field }, required_skills: node.resource_topics,
          missing_skills: node.skills, recorded_skills: node.recorded_skills, recommended_resources: [flatResource], video_courses: [] });
      }
      case `/roadmaps/${analyst.career_id}`: return json({ career: analyst, roadmap: [stage] });
      case `/resources/recommended/${analyst.career_id}`: return json({ career: analyst, resources: [flatResource] });
      case `/resources/videos/${analyst.career_id}`: return json({ career: analyst, videos: [] });
      case "/resources": return json([flatResource]);
      case "/saved-careers": return json({ saved_careers: savedByRole.career.has(role) ? [analyst] : [] });
      case "/saved-careers/discovery": return json({ saved_options: savedByRole.discovery.has(role) ? [pathway] : [] });
      case `/saved-careers/${analyst.career_id}`:
        if (method === "DELETE") { savedByRole.career.delete(role); return json({ message: "Removed" }); }
        if (method === "POST") { savedByRole.career.add(role); return json({ saved_career: analyst }); }
        return json({ detail: "Unhandled action" }, 405);
      case `/saved-careers/discovery/${pathway.id}`:
        if (method === "DELETE") { savedByRole.discovery.delete(role); return new Response(null, { status: 204 }); }
        if (method === "PUT") { savedByRole.discovery.add(role); return json({ saved_option: pathway }); }
        return json({ detail: "Unhandled action" }, 405);
      case "/learning/hub": return json(healthFixture?.home || planned());
      case "/public/education": return json({ items: search.has("empty") ? [] : [{
        title: opportunity.title, url: opportunity.url, category: "Scholarships", source: opportunity.source,
        published_at: opportunity.published_at, deadline: opportunity.deadline,
      }] });
      case "/public/learning": return json({ items: [{ id: "qa-course", title: "QA Newly Published Course",
        format: "course", provider: "QA Provider", category: "Data", difficulty: "beginner", skills: ["SQL"], lesson_count: 2,
      }] });
      case "/learning/planner":
        if (body) plan = body;
        return json(planner());
      case "/learning/planner/reschedule":
        scheduledDay = body.study_day;
        return json(planner());
      case "/learning/portfolio":
        return json({ projects: evidence?.in_portfolio ? [{ ...project, available: true, project: evidence }] : [] });
      case "/learning/catalog": {
        const source = search.get("collection") === "practical" ? [practical] : [active(), article, project];
        const items = source.filter((item) =>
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
      case "/learning/admin/sync": return json({
        scheduler_enabled: true, items: [{ id: "qa-feed", name: "QA editorial feed", configured: true, enabled: true,
          status: sourceStatus, last_counts: { new: 1, duplicates: 2 } }],
      });
      case "/learning/admin/sync/qa-feed":
        sourceStatus = method === "POST" ? "queued" : "idle";
        return json({ id: "qa-feed", status: sourceStatus }, 202);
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
const browserTestRoot = await mkdtemp(join(tmpdir(), "career-learning-browser-"));
const server = await createServer({
  configFile: false, envFile: false, cacheDir: join(browserTestRoot, "vite-cache"),
  server: { host: "127.0.0.1", port: Number(process.env.QA_BROWSER_PORT || 55694), strictPort: true },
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
        const fixture = fixtureResponse(url.pathname, body, role, url.searchParams, request.method);
        response.writeHead(fixture.status, { "content-type": "application/json" });
        response.end(await fixture.text());
      });
    },
  }],
});
await server.listen();
const port = server.httpServer.address().port;
const origin = `http://127.0.0.1:${port}`;
const profile = join(browserTestRoot, "edge");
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
    }, 20000);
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
  const fill = (selector, value) => until(() => evaluate(`(() => {
    const node = document.querySelector(${JSON.stringify(selector)});
    if (!node) return false;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), "value").set.call(node, ${JSON.stringify(value)});
    node.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  })()`), selector);
  const navigate = (path) => cdp("Page.navigate", { url: origin + path });
  const width = (value) => cdp("Emulation.setDeviceMetricsOverride", { width: value, height: 850, deviceScaleFactor: 1, mobile: false });
  const screenFits = () => evaluate("document.documentElement.scrollWidth <= innerWidth + 1");
  await cdp("Runtime.enable");
  await cdp("Network.enable");
  await cdp("Network.setBlockedURLs", { urls: ["https://*"] });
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

  if (healthFixture) {
    for (const viewport of [320, 768, 1440]) {
      await width(viewport);
      await navigate("/dashboard");
      await waitForText("Biology Foundations");
      await waitForText("Introduction to Anatomy and Physiology");
      assert.equal(await evaluate('document.querySelector(".overview-learning").innerText.includes("Learn JavaScript")'), false);
      assert.equal(await evaluate('document.querySelector(".overview-learning").innerText.includes("Introduction to Programming with Scratch")'), false);
      assert.equal(await screenFits(), true, `Health dashboard fits at ${viewport}px`);
      await navigate("/recommendations");
      await waitForText(healthFixture.pathways.primary_paths[0].title);
      await clickText("Career assessment");
      await waitForText("Question 1 of 3");
      assert.equal(await screenFits(), true, `Assessment fits at ${viewport}px`);
    }
    const choose = (choice) => evaluate(`document.querySelector(${JSON.stringify(`input[value="${choice}"]`)}).click()`);
    await choose("health");
    await clickText("Continue");
    await waitForText("human biology");
    await choose("evidence");
    await clickText("Continue");
    await waitForText("school assignment");
    await choose("new");
    await clickText("See results");
    await waitForText("Explore Health and life sciences");
    await navigate("/career-assessment");
    await waitForText("Explore Health and life sciences");
    await clickText("Retake assessment");
    await waitForText("Question 1 of 3");
    console.log("Health recommendation browser PASS: real engine fixtures, scoped dashboard, adaptive assessment, reload and reset, 320/768/1440 px.");
  } else if (enginePathwayFixture) {
    const pathway = enginePathwayFixture.pathways.primary_paths[0];
    const alternative = enginePathwayFixture.pathways.alternatives[0];
    const degreeTitle = "BS Data Science or BS Artificial Intelligence";
    const waitForStage = (title) => until(() => evaluate(
      `document.querySelector("#pathway-node-title")?.textContent === ${JSON.stringify(title)}`
    ), `stage details for ${title}`);
    const clickNode = (title) => until(() => evaluate(`(() => {
      const node = [...document.querySelectorAll(".pw-node")].find((button) => button.querySelector("strong")?.textContent === ${JSON.stringify(title)});
      if (!node) return false;
      node.click(); return true;
    })()`), `interactive node ${title}`);
    const clickByLabel = (label) => until(() => evaluate(`(() => {
      const button = [...document.querySelectorAll("button[aria-label]")].find((item) => item.getAttribute("aria-label") === ${JSON.stringify(label)});
      if (!button || button.disabled) return false;
      button.click(); return true;
    })()`), label);

    for (const viewport of [320, 768, 1440]) {
      await width(viewport);
      await navigate("/recommendations");
      await waitForHeading("Your Career Recommendations");
      await waitForText("Your Profile at a Glance");
      await clickText("Reset to current education");
      await until(() => evaluate('document.querySelector(".pw-node strong")?.textContent.includes("Matric")'), "actual current education");
      await waitForStage(pathway.stages[0].title);
      await clickText("Next stage");
      await waitForStage(pathway.stages[1].title);
      await clickText("Hide next branches");
      await until(() => evaluate('![...document.querySelectorAll(".pw-node strong")].some((node) => node.textContent === "BS Software Engineering")'), "collapsed computing branches");
      await clickText("Show next branches");
      await clickNode("BS Software Engineering");
      await waitForStage("BS Software Engineering");
      await clickNode(degreeTitle);
      await waitForStage(degreeTitle);
      await clickByLabel("Zoom in");
      await until(() => evaluate('document.querySelector(".pw-zoom span")?.textContent === "114%"'), "zoom increased");
      assert.equal(await screenFits(), true, `Pathway explorer fits at ${viewport}px`);
    }

    await clickText("Close details");
    assert.equal(await evaluate('document.querySelector("#pathway-node-detail") === null'), true);
    await clickText("View stage details");
    await waitForStage(degreeTitle);
    await clickText("Previous stage");
    await waitForStage(pathway.stages[1].title);
    await clickNode("BS Computer Science");
    await waitForStage("BS Computer Science");
    await until(() => evaluate('Boolean(document.querySelector(\'#pathway-node-detail a[href="https://www.nu.edu.pk/Admissions/EligibilityCriteria"]\'))'), "official FAST-NUCES reference");
    await clickText("Compare this stage");
    await clickNode(degreeTitle);
    await waitForStage(degreeTitle);
    await clickText("Compare this stage");
    await until(() => evaluate('document.querySelectorAll(".pw-comparison-card").length === 2'), "compare computing branches");
    await clickText("Clear comparison");
    if (process.argv.includes("--pathway-screenshot")) {
      await evaluate('document.getElementById("pathway-explorer").scrollIntoView(); document.fonts.ready.then(() => true)');
      const { data } = await cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      const screenshot = join(browserTestRoot, "pathway-explorer-desktop.png");
      await writeFile(screenshot, Buffer.from(data, "base64"));
      console.log(screenshot);
    }
    await clickText("Open study roadmap");
    await waitForHeading("Study roadmap");
    await waitForStage(degreeTitle);
    await clickText("View skill gap");
    await waitForHeading("Skill gap analysis");
    await waitForText("Probability");
    assert.equal(await evaluate('new URL(location.href).searchParams.get("stageId")'), "bs-data-ai-pk");
    await clickText("Stage resources");
    await waitForHeading("Learning Resources");
    await waitForText("QA Linked Resource");
    await navigate("/recommendations");
    await waitForStage(degreeTitle);
    await waitForText("Recently explored");
    await clickText("Browse learning");
    await waitForHeading("Learning Hub");
    assert.equal(await evaluate('Boolean(new URL(location.href).searchParams.get("skill"))'), true);
    await navigate("/recommendations");
    await waitForStage(degreeTitle);
    await clickText("Ask AI about this stage");
    await waitForHeading("AI Career Assistant");
    await until(() => evaluate(`document.querySelector("textarea")?.value.includes(${JSON.stringify(degreeTitle)})`), "stage-specific assistant prompt");
    await navigate("/recommendations");
    await waitForStage(degreeTitle);
    await clickText("Explore related careers");
    await waitForHeading("Career Discovery");
    assert.equal(await evaluate('new URL(location.href).searchParams.get("view")'), "matches");
    await navigate("/recommendations");
    await waitForStage(degreeTitle);

    await fill(".pw-search input", "BS Data Science");
    await until(() => evaluate('document.querySelector(".pw-result-stage")?.textContent.includes("BS Data Science")'), "searching the actual branch title");
    await clickText("Clear pathway filters");
    await clickByLabel(`Compare ${pathway.title}`);
    await clickByLabel(`Compare ${alternative.title}`);
    await waitForText("Further qualifications and specializations");
    assert.equal(await evaluate('document.querySelectorAll(".pw-comparison-card").length'), 2);
    await clickText("Clear comparison");
    await clickByLabel(`Explore ${alternative.title}`);
    await waitForStage(alternative.plan.stages[0].title);
    await clickText("Next stage");
    await waitForStage(alternative.plan.stages[1].title);
    await clickNode("MBBS or BDS");
    await waitForStage("MBBS or BDS");
    await waitForText("MDCAT");
    await clickText("Return to recommended route");
    await waitForStage(pathway.stages[0].title);
    await clickByLabel(`Save ${pathway.title}`);
    await waitForText(`${pathway.title} saved to your shortlist.`);
    await navigate("/recommendations");
    await until(() => evaluate(`[...document.querySelectorAll("button[aria-pressed=true]")].some((button) => button.getAttribute("aria-label") === ${JSON.stringify(`Save ${pathway.title}`)})`), "saved state after reload");
    await clickByLabel(`Save ${pathway.title}`);
    await waitForText(`${pathway.title} removed from your shortlist.`);

    pathwayMode = "error";
    await clickText("Refresh recommendations");
    await waitForText("The previous routes are still available.");
    await waitForStage(pathway.stages[0].title);
    pathwayMode = "ready";
    await clickText("Retry pathways");
    await until(() => evaluate('!document.querySelector(".pw-error")'), "pathway retry clears error");
    pathwayMode = "incomplete";
    await navigate("/recommendations");
    await waitForText("Complete your profile");
    assert.equal(await evaluate('Boolean(document.querySelector(".pw-map"))'), false);
    assert.equal(loggedErrors, 0, "Unexpected pathway browser exceptions");
    console.log("Pathway explorer browser PASS: real Matric graph, sibling branches, sources, details, zoom, mobile/tablet/desktop, search, comparison, persistence, resources, skill gap, roadmap, refresh and incomplete profile.");
  } else if (process.argv.includes("--shortlist")) {
    const saveButton = (title) => `button[aria-label="Save ${title}"]`;
    const waitForBookmark = (title, value) => until(
      () => evaluate(`document.querySelector(${JSON.stringify(saveButton(title))})?.getAttribute("aria-pressed") === ${JSON.stringify(String(value))}`),
      `${title} saved state ${value}`,
    );
    const toggle = (title) => until(
      () => evaluate(`(() => { const button = document.querySelector(${JSON.stringify(saveButton(title))}); if (!button || button.disabled) return false; button.click(); return true; })()`),
      `active shortlist button for ${title}`,
    );
    await width(390);
    await navigate("/career-discovery");
    await waitForHeading("Career Discovery");
    await toggle("QA Computing Pathway");
    await waitForBookmark("QA Computing Pathway", true);
    await waitForText("QA Computing Pathway saved to your shortlist.");
    await navigate("/recommendations");
    await waitForHeading("Career Recommendations");
    await waitForBookmark("QA Computing Pathway", true);
    await toggle("Synthetic Analyst");
    await waitForBookmark("Synthetic Analyst", true);
    await navigate("/saved-careers");
    await waitForText("Compare computing subject options.");
    await waitForText("Synthetic Analyst");
    assert.equal(await screenFits(), true, "Shortlist fits a 390px screen");
    await fill('.shortlist-filters input', "Programming");
    await until(() => evaluate(`!document.querySelector('.shortlist-grid a[href^="/career/"]')`), "filtering shortlist by pathway skill");
    await evaluate(`document.querySelector('button[aria-label="Remove QA Computing Pathway from shortlist"]').click(); true`);
    await waitForText("QA Computing Pathway removed from your shortlist.");
    await navigate("/career-discovery?view=matches");
    await waitForBookmark("QA Computing Pathway", false);
    await navigate("/career/00000000-0000-0000-0000-000000000001");
    await waitForBookmark("Synthetic Analyst", true);
    await toggle("Synthetic Analyst");
    await waitForBookmark("Synthetic Analyst", false);
    await navigate("/saved-careers");
    await waitForText("Your shortlist is empty");
    assert.equal(loggedErrors, 0, "Unexpected shortlist browser exceptions");
    console.log("Shortlist browser PASS: mobile discovery and recommendation saving, saved state on pathway/detail screens, search, and removal.");
  } else if (process.argv.includes("--session-idle")) {
    const expiredNotice = "You were signed out after 20 minutes of inactivity.";
    const markInactive = () => evaluate(`
      sessionStorage.setItem("qa-role", "student");
      sessionStorage.removeItem("qa-sign-in-time");
      localStorage.setItem("careerCompassLastActivity:qa-student", JSON.stringify({session: null, at: Date.now() - 1200001}));
      true;
    `);
    await width(390);
    await navigate("/learning?view=saved");
    await waitForText("Saved learning");
    await evaluate(`(() => {
      const actualNow = Date.now;
      const returnTime = actualNow() + 1200001;
      Date.now = () => returnTime;
      try { window.dispatchEvent(new Event("pointerdown")); } finally { Date.now = actualNow; }
      return true;
    })()`);
    await waitForHeading("Welcome back");
    await waitForText(expiredNotice);
    assert.equal(await evaluate("location.pathname"), "/login");
    await clickText("Sign up");
    await waitForHeading("Create your account");
    assert.equal(await evaluate("location.pathname"), "/signup");

    await markInactive();
    await navigate("/learning?view=saved");
    await waitForHeading("Welcome back");
    await waitForText(expiredNotice);
    assert.equal(await evaluate("location.pathname"), "/login");
    await evaluate('sessionStorage.setItem("qa-enable-sign-in", "1"); true');
    await fill('input[type="email"]', "qa@example.invalid");
    await fill('input[type="password"]', "synthetic-password");
    await evaluate('document.querySelector(".login-page form").requestSubmit(); true');
    await until(() => evaluate('location.pathname === "/dashboard" && document.querySelector("main h1")?.textContent.includes("Welcome back")'), "dashboard after signing in again");

    for (const [path, heading] of [["/login", "Welcome back"], ["/signup", "Create your account"]]) {
      await markInactive();
      await navigate(path);
      await waitForHeading(heading);
      await waitForText(expiredNotice);
      assert.equal(await evaluate("location.pathname"), path);
      assert.equal(await evaluate('Boolean(document.querySelector("form input[type=email]"))'), true);
    }
    assert.equal(loggedErrors, 0, "Unexpected session routing exceptions");
    console.log("Session browser PASS: late interaction, persisted inactivity after reopening, visible login/signup, and dashboard after signing in again.");
  } else if (process.argv.includes("--homepage")) {
    const readPath = () => evaluate("location.pathname + location.search + location.hash");
    if (process.argv.includes("--share-image")) {
      await cdp("Emulation.setDeviceMetricsOverride", { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false });
      await navigate("/");
      await waitForHeading("Your Future Deserves a Clearer Direction.");
      await until(() => evaluate('document.querySelector(".lp-preview-course img")?.naturalWidth > 0'), "hero course artwork");
      await evaluate("document.fonts.ready.then(() => true)");
      await cdp("Emulation.setScrollbarsHidden", { hidden: true });
      const { data } = await cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      await writeFile(new URL("../public/homepage-share.png", import.meta.url), Buffer.from(data, "base64"));
      await cdp("Emulation.setScrollbarsHidden", { hidden: false });
    }
    for (const viewport of [320, 390, 768, 1024, 1440]) {
      await width(viewport);
      await navigate("/");
      await waitForHeading("Your Future Deserves a Clearer Direction.");
      for (const selector of ["#solutions", "#how-it-works", "#learning", "#education-updates", ".lp-final", ".lp-footer"]) {
        await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView(); true`);
        assert.equal(await screenFits(), true, `Horizontal overflow at ${viewport}px in ${selector}`);
        if (selector === "#education-updates") {
          await waitForText("QA Undergraduate Scholarship");
          await waitForText("Deadline Dec 31, 2026");
        }
        if (selector === "#learning") {
          await until(() => evaluate('[...document.querySelectorAll(".lp-course-track img")].slice(0, 2).every((img) => img.complete && img.naturalWidth > 0)'), "course images");
        }
      }
    }

    const sections = { Home: "home", Platform: "solutions", "How It Works": "how-it-works", Learning: "learning", "Education Updates": "education-updates" };
    for (const [label, target] of Object.entries(sections)) {
      await evaluate(`[...document.querySelectorAll(".lp-desktop-nav a")].find((a) => a.textContent === ${JSON.stringify(label)}).click(); true`);
      assert.equal(await readPath(), "/#" + target);
    }
    await clickText("Explore the Platform");
    assert.equal(await readPath(), "/#solutions");
    for (const [selector, path] of [
      [".lp-nav-actions .lp-signin", "/login"], [".lp-nav-actions .lp-button", "/signup"],
      [".lp-hero-actions .lp-button-primary", "/signup"], [".lp-final .lp-button", "/signup"],
      [".lp-profile-result a", "/career-discovery?view=matches"], [".lp-skill-preview > a", "/learning?skill=SQL"],
      [".lp-preview-course a", "/learning/item/postgresql-sql-tutorial"],
      [".lp-learning-links .lp-button", "/learning?collection=profile"], [".lp-learning-links .lp-text-link", "/learning?sort=recent"],
      [".lp-playlist a", "/learning/item/harvard-cs50p-lecture-playlist?lesson=lecture-0"],
      [".lp-assistant-grid .lp-button", "/chatbot"], [".lp-education-grid .lp-button", "/education-updates"],
      [".lp-plan-preview > div:first-child a", "/learning-plan"], [".lp-plan-preview > div:last-child a", "/learning/projects"],
      ...["/career-discovery", "/roadmap", "/chatbot", "/learning", "/learning/projects", "/education-updates", "/about", "/contact", "/terms"]
        .map((path) => [`.lp-footer a[href="${path}"]`, path]),
    ]) {
      await navigate("/");
      await waitForHeading("Your Future Deserves a Clearer Direction.");
      await evaluate(`sessionStorage.setItem("qa-role", ${JSON.stringify(path === "/login" || path === "/signup" ? "guest" : "student")}); true`);
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).click(); true`);
      await until(async () => (await readPath()) === path, path);
      await until(() => evaluate('Boolean(document.querySelector("main h1, .login-page, .signup-page"))'), `rendered destination ${path}`);
    }

    await width(390);
    for (const [label, target] of Object.entries(sections)) {
      await navigate("/");
      await waitForHeading("Your Future Deserves a Clearer Direction.");
      await evaluate('document.querySelector(".lp-nav-inner button").click(); true');
      assert.equal(await evaluate("document.querySelector('.lp-drawer').open"), true);
      await evaluate(`[...document.querySelectorAll(".lp-drawer nav a")].find((a) => a.textContent === ${JSON.stringify(label)}).click(); true`);
      assert.equal(await readPath(), "/#" + target);
      assert.equal(await evaluate("document.querySelector('.lp-drawer').open"), false);
    }
    await evaluate('document.querySelector(".lp-nav-inner button").click(); true');
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await until(() => evaluate("!document.querySelector('.lp-drawer').open"), "Escape closes mobile menu");
    await clickText("Skill gaps");
    await waitForText("Missing for Data Analyst");
    await clickText("Roadmap");
    await waitForText("1 of 5 milestones checked in this demo");
    await clickText("Courses & paths");
    await waitForText("Digital Marketing Fundamentals");
    await clickText("Videos & articles");
    await waitForText("Study Skills and Time Management");
    await clickText("Recently added");
    await waitForText("QA Newly Published Course");
    await clickText("Practice SQL");
    await waitForText("two related tables");
    await evaluate('document.querySelector(".lp-playlist li:nth-child(2) button").click(); document.querySelector(".lp-play-preview").click(); true');
    await until(() => evaluate('document.querySelector(".lp-video-frame iframe")?.src.includes("/embed/_b6NgY_pMdw")'), "approved lesson embed");
    assert.equal(loggedErrors, 0, "Unexpected homepage browser exceptions");

    console.log("Homepage browser PASS: 320, 390, 768, 1024 and 1440px, desktop/mobile navigation, signup/login, student-workspace CTAs, verified-headline rendering, course artwork, previews and approved video frame.");
  } else if (process.argv.includes("--route-audit")) {
    const careerId = "00000000-0000-0000-0000-000000000001";
    const stageId = "00000000-0000-0000-0000-000000000002";
    const opportunityId = "00000000-0000-0000-0000-000000000012";
    const pages = {
      guest: [
        ["/", "Clearer Direction."], ["/login", "Welcome back"], ["/signup", "Create your account"],
        ["/forgot-password", "Reset Your Password"], ["/contact", "Contact support"],
        ["/about", "Career Compass AI"], ["/terms", "Responsible AI Guidance"],
        ["/loading", "Open workspace"], ["/qa-page-missing", "Page not found"],
        ["/dashboard", "Welcome back", "/login"], ["/admin/delivery", "Welcome back", "/login"],
      ],
      unverified: [["/verify-email", "Verify your email"], ["/dashboard", "Verify your email", "/verify-email"]],
      student: [
        ["/welcome", "Start your career journey"], ["/dashboard", "Your learning hub"], ["/profile-setup", "Build your career profile"],
        ["/interests", "Build your career profile", "/profile-setup?step=interests"],
        ["/skills", "Build your career profile", "/profile-setup?step=skills"],
        ["/assessment-summary", "My profile"], ["/recommendation-loading", "Find your next path"],
        ["/recommendations", "Career Recommendations"], ["/career-discovery", "Career Discovery"],
        [`/career/${careerId}`, "Synthetic Analyst"], ["/career/invalid", "Career unavailable"], ["/saved-careers", "Saved Careers"],
        ["/compare-careers", "Compare Careers"], [`/roadmap?careerId=${careerId}`, "Build a starter project"],
        [`/roadmap-stage?careerId=${careerId}&stageId=${stageId}`, "Build a starter project"],
        ["/skill-gap", "Skill gap analysis"], ["/resources", "Learning Resources"], ["/resource/qa-legacy", "QA Linked Resource"],
        ["/learning", "Complete playlists"], ["/search", "Search workspace"], ["/learning-plan", "Learning Planner"],
        ["/learning/projects", "Project Lab"], ["/learning/projects?view=portfolio", "Private portfolio"],
        ["/learning/item/qa-python", "QA Python Playlist"], ["/learning/item/qa-course", "QA course item"],
        ["/learning/item/qa-video", "QA video item"], ["/learning/item/qa-path", "QA path item"],
        ["/learning/item/qa-article", "QA Editorial Reading"], ["/learning/item/qa-project", "QA Analysis Project"],
        ["/learning/item/missing", "Learning item unavailable"],
        ["/chatbot", "AI Career Assistant"], ["/chat-history", "Chat History"],
        ["/profile", "My profile"], ["/settings", "Settings"], ["/notifications", "Notifications"],
        ["/education-updates", "QA Undergraduate Scholarship"],
        [`/education-updates?opportunity=${opportunityId}`, "QA Undergraduate Scholarship"],
        ["/universities", "University & study options"], ["/universities?option=study-qa", "Study programme"],
        ["/help", "Help & FAQ"], ["/no-recommendation", "Explore your options"],
        ["/admin/delivery", "Your learning hub", "/dashboard"],
      ],
      admin: [
        ["/admin", "Admin overview"], ["/admin/users", "User accounts"], ["/admin/careers", "Career catalog"],
        ["/admin/roadmaps", "Career roadmaps"], ["/admin/resources", "Learning resource catalog"], ["/admin/learning", "Learning content"],
        ["/admin/education", "Education content"], ["/admin/reports", "Reports"], ["/admin/delivery", "Notification delivery"],
      ],
    };
    await navigate("/");
    await waitForText("Shape Your Future");
    const failures = [];
    for (const viewport of [390, 768, 1440]) {
      await width(viewport);
      let passed = 0;
      for (const [role, routes] of Object.entries(pages)) {
        await evaluate(`sessionStorage.setItem("qa-role", ${JSON.stringify(role)})`);
        for (const [path, text, destination = path] of routes) {
          try {
            await navigate(path);
            const screen = await until(() => evaluate(`(() => {
              const main = document.querySelectorAll("main");
              if (location.pathname + location.search !== ${JSON.stringify(destination)} || main.length !== 1 ||
                !main[0].innerText.includes(${JSON.stringify(text)})) return null;
              return { contentWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth };
            })()`), `${role} ${path} ${text}`);
            assert.ok(screen.contentWidth <= screen.viewportWidth + 1, `horizontal overflow at ${screen.contentWidth}px`);
            passed += 1;
          } catch (error) {
            const failure = `${viewport}px ${role} ${path}: ${error.message}`;
            console.error(failure);
            failures.push(failure);
          }
        }
      }
      console.log(`Route audit ${viewport}px: ${passed}/${Object.values(pages).flat().length} passed`);
    }
    assert.deepEqual(failures, []);
  } else {
  await width(320);
  for (const [path, title] of [["/dashboard", "Your learning hub"], ["/learning", "Complete playlists"],
    ["/learning?category=Programming", "Catalog results"], ["/learning/item/qa-python", "Curriculum"]]) {
    await navigate(path);
    await waitForText(path.includes("?category") ? "1–1 of 1 results" : title);
    assert.equal(await screenFits(), true, `320px overflow on ${path}`);
    if (path === "/dashboard") {
      await waitForText("Close skill gaps for my next step");
      await waitForText("Videos and playlists");
      await waitForText("Articles and guides");
      await waitForText("Create a sample marketing brief.");
      assert.equal(await evaluate('document.querySelector("main").innerText.includes("QA Unrelated Featured Guide")'), false);
      assert.equal(await evaluate('document.querySelector("main").scrollWidth <= document.querySelector("main").clientWidth + 1'), true);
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
  assert.equal(await evaluate('document.querySelector(\'.education-opportunity a[href="https://example.org/scholarship"]\')?.href'), "https://example.org/scholarship");
  assert.equal(await screenFits(), true, "320px overflow in education updates");
  await navigate("/education-updates?location=Islamabad&deadline_to=2026-12-31");
  await waitForText("QA Undergraduate Scholarship");
  await navigate("/education-updates?location=Unmatched");
  await waitForText("No verified updates match these filters.");
  await navigate("/education-updates?opportunity=00000000-0000-0000-0000-000000000012");
  await waitForText("Apply on official website");
  assert.equal(await evaluate('document.querySelector(\'a[href="https://example.org/apply"]\')?.href'), "https://example.org/apply");
  await navigate("/notifications");
  await waitForHeading("Notifications");
  await waitForText("QA Undergraduate Scholarship");
  assert.equal(await screenFits(), true, "320px overflow in notification inbox");
  await clickText("Preferences");
  await waitForText("Remind me before verified deadlines");
  assert.equal(await screenFits(), true, "320px overflow in notification preferences");
  await waitForText("Delivery channels");
  await clickText("Enable email");
  await waitForText("Email updates enabled.");
  await clickText("Disable email");
  await waitForText("Email updates disabled.");
  await evaluate(`Object.defineProperty(Notification, "permission", { value: "default", configurable: true });
    Object.defineProperty(Notification, "requestPermission", { value: async () => "denied", configurable: true }); true`);
  await clickText("Enable on this device");
  await waitForText("This browser did not grant permission.");

  await navigate("/search");
  await waitForHeading("Search workspace");
  await fill('.workspace-search-form input[name="q"]', "Python");
  await evaluate('document.querySelector(".workspace-search-form button[type=submit]").click()');
  await waitForText("QA Python Playlist");
  await waitForText("No matching results in this area.");
  assert.equal(await screenFits(), true, "320px overflow in workspace search");
  assert.equal(await evaluate('document.querySelectorAll(".workspace-search-section").length'), 4);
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
  await navigate("/search?scope=study&q=Data");
  await waitForText("QA University");
  await clickText("Programme details");
  await waitForHeading("Study programme");
  await waitForText("Review the programme requirements.");
  assert.equal(await screenFits(), true, "320px overflow in programme details");
  await evaluate('(() => { const summary = document.querySelector(".student-account-menu summary"); summary.focus(); summary.click(); })()');
  assert.equal(await evaluate('document.querySelector(".student-account-menu").open'), true);
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await until(() => evaluate('!document.querySelector(".student-account-menu")?.open'), "escape closes account menu");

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
  await waitForText("QA editorial feed");
  await clickText("Queue refresh");
  await waitForText("queued");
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
  await navigate("/admin/delivery");
  await waitForHeading("Notification delivery");
  await waitForText("QA delivery notice");
  await evaluate('document.querySelector(".delivery-attempts summary").click()');
  await waitForText("timeout");
  await clickText("Retry");
  await waitForText("Retry queued.");
  assert.equal(await screenFits(), true, "1440px overflow in delivery dashboard");
  console.log("Browser smoke PASS: workspace routes, scoped search, education feed and notifications at 320 px, learning screens at 768 px, dashboard and learning/education administration at 1440 px, mock video resume and fallback, calculation, playlist progress, share, notes, checks, rescheduling, private portfolio, and course/lesson chatbot prompts.");
  }
} finally {
  ws?.close();
  browser.kill();
  server.httpServer.closeAllConnections();
  await server.close();
}
