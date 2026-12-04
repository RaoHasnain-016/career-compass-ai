import { get, post } from "./api";

export async function askChatbot(message, context = {}) {
  const payload = {
    message,
    ...(context.careerId ? { career_id: context.careerId } : {}),
    ...(context.learningCourseId ? { learning_course_id: context.learningCourseId } : {}),
    ...(context.learningLessonId ? { learning_lesson_id: context.learningLessonId } : {}),
    ...(context.educationOpportunityId ? { education_opportunity_id: context.educationOpportunityId } : {}),
    ...(context.pilot ? { mode: "pilot" } : {}),
    ...(context.contextAfterId ? { context_after_id: context.contextAfterId } : {}),
    ...(context.includePriorContext === false ? { include_prior_context: false } : {}),
  };

  return post("/chatbot/ask", payload);
}

export async function getChatState(limit) {
  const response = await get(limit ? `/chatbot/history?limit=${limit}` : "/chatbot/history");
  const history = Array.isArray(response) ? response : response?.history;
  return {
    history: Array.isArray(history) ? history : [],
    pilotAvailable: response?.pilot_available === true,
  };
}

export async function getChatHistory() {
  return (await getChatState()).history;
}
