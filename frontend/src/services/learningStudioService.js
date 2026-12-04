import { get, post, put } from "./api";

const coursePath = (id, action) => `/learning/courses/${encodeURIComponent(id)}/${action}`;

export const getLearningStudio = (id, options) => get(coursePath(id, "studio"), options);
export const saveLessonNote = (id, lessonId, text) => put(coursePath(id, "notes"), { lesson_id: lessonId, text });
export const saveProjectEvidence = (id, evidence) => put(coursePath(id, "project"), evidence);
export const submitKnowledgeCheck = (id, payload) => post(coursePath(id, "knowledge-check"), payload);
export const getLearningPlan = (options) => get("/learning/planner", options);
export const saveLearningPlan = (plan) => put("/learning/planner", plan);
