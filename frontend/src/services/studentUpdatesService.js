import { del, get, getFirebaseUser, post, put } from "./api";

export const EDUCATION_CATEGORIES = {
  announcement: "University announcements",
  admissions: "Admissions",
  scholarship: "Scholarships",
  entry_test: "Entry tests",
  application_deadline: "Application deadlines",
  event: "University events",
  workshop: "Workshops",
  internship: "Internships",
  research: "Research opportunities",
  conference: "Conferences",
  online_course: "Online courses",
  government: "Government announcements",
  international: "International study",
};

export const EDUCATION_STAGES = {
  school: "Secondary school",
  senior_secondary: "Higher secondary",
  diploma: "Diploma or vocational",
  undergraduate: "Undergraduate",
  postgraduate: "Postgraduate",
};

export const NOTIFICATION_CATEGORIES = {
  education: "Education updates",
  deadline: "Deadline reminders",
  career_news: "Career news",
  profile: "Profile",
  recommendation: "Recommendations",
  learning: "Learning",
  roadmap: "Roadmap",
  account: "Account",
  ...EDUCATION_CATEGORIES,
};

export const STUDENT_NOTIFICATIONS_CHANGED = "career-compass:notifications-changed";
const inboxMaxAge = 30_000;
let inboxCache;

export function notifyStudentNotificationsChanged() {
  inboxCache = undefined;
  window.dispatchEvent(new Event(STUDENT_NOTIFICATIONS_CHANGED));
}

export function getStudentNotifications({ fresh = false } = {}) {
  const owner = getFirebaseUser()?.uid;
  if (owner && inboxCache?.owner === owner) {
    if (inboxCache.pending) return inboxCache.pending;
    if (!fresh && Date.now() - inboxCache.checked < inboxMaxAge) return Promise.resolve(inboxCache.data);
  }
  const pending = get("/student-updates/notifications");
  if (owner) {
    const entry = { owner, pending };
    inboxCache = entry;
    void pending.then((data) => {
      if (inboxCache === entry) inboxCache = { owner, data, checked: Date.now() };
    }, () => {
      if (inboxCache === entry) inboxCache = undefined;
    });
  } else {
    inboxCache = undefined;
  }
  return pending;
}

export const markStudentNotificationsRead = (ids) =>
  post("/student-updates/notifications/read", { ids }).then((result) => {
    inboxCache = undefined;
    return result;
  });

export const recordRoadmapCheck = (stageId) =>
  put(`/student-updates/notifications/roadmap/${encodeURIComponent(stageId)}`);

export const getUniversitySuggestions = (options) => get("/student-updates/universities", options);

const educationPath = "/student-updates/education";
const notificationPath = "/student-updates/notifications";
const adminEducationPath = "/admin/education-content";

export function getEducationUpdates(params = {}, options) {
  const filters = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== "" && value != null) filters.set(key, value);
  });
  return get(`${educationPath}?${filters}`, options);
}

export const getEducationOpportunity = (id, options) => get(`${educationPath}/${encodeURIComponent(id)}`, options);
export const setEducationOpportunitySaved = (id, saved) => {
  const path = `${educationPath}/${encodeURIComponent(id)}/saved`;
  return saved ? put(path) : del(path);
};

export const getNotificationHistory = (offset = 0, options) => get(`${notificationPath}/history?offset=${offset}`, options);
export const setNotificationArchived = (id, archived) => {
  const path = `${notificationPath}/archive/${encodeURIComponent(id)}`;
  return archived ? put(path) : del(path);
};
export const getNotificationPreferences = (options) => get(`${notificationPath}/preferences`, options);
export const saveNotificationPreferences = (preferences) => put(`${notificationPath}/preferences`, preferences);

export const getEducationSources = () => get(`${adminEducationPath}/sources`);
export const writeEducationSource = (id, body) => id
  ? put(`${adminEducationPath}/sources/${id}`, body)
  : post(`${adminEducationPath}/sources`, body);
export const checkEducationSource = (id) => post(`${adminEducationPath}/sources/${id}/check`);
export const getAdminAnnouncements = (offset = 0) => get(`${adminEducationPath}/announcements?offset=${offset}`);
export const writeAdminAnnouncement = (id, body) => id
  ? put(`${adminEducationPath}/announcements/${id}`, body)
  : post(`${adminEducationPath}/announcements`, body);
export const reviewAdminAnnouncement = (id, body) => post(`${adminEducationPath}/announcements/${id}/review`, body);
export const checkAdminAnnouncement = (id) => post(`${adminEducationPath}/announcements/${id}/check`);
export const refreshHecAnnouncements = () => post(`${adminEducationPath}/refresh-hec`);
