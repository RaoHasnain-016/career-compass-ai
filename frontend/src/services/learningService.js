import { get, post, put } from "./api";

const courseRoute = (id) => `/learning/courses/${encodeURIComponent(id)}`;
const adminCourses = "/learning/admin/courses";

export const learningItemPath = (id) => `/learning/item/${encodeURIComponent(id)}`;
export const getLearningHome = (options) => get("/learning/hub", options);
export const getLearningCourse = (id, options) => get(courseRoute(id), options);
export const updateLearningState = (id, state) => put(`${courseRoute(id)}/state`, state);

export function getLearningCatalog(filters = {}, options) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== "" && value != null) params.set(key, value);
  }
  return get(`/learning/catalog${params.size ? `?${params}` : ""}`, options);
}

export const discoverLearningOnline = (query, options) =>
  get(`/learning/discover?${new URLSearchParams({ q: query })}`, options);
export const discoverYoutubeLibrary = (options) => get("/learning/youtube-library", options);

export const getAdminLearningCourses = () => get(adminCourses);
export const createLearningCourse = (course) => post(adminCourses, course);
export const updateLearningCourse = (id, course) => put(`${adminCourses}/${encodeURIComponent(id)}`, course);
export const discoverLearningPlaylists = (query) => get(`/learning/admin/discover?${new URLSearchParams({ q: query })}`);
export const importLearningPlaylist = (id) => post(`/learning/admin/import/${encodeURIComponent(id)}`);
export const refreshLearningCourse = (id) => post(`/learning/admin/refresh/${encodeURIComponent(id)}`);
export const reviewLearningCourse = (id) => post(`/learning/admin/review/${encodeURIComponent(id)}`);
