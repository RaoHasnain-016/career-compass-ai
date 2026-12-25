async function getPublic(path, controller, timeout = 5000) {
  const base = (import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? "/api" : "")).replace(/\/$/, "");
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeout)]);
  const response = await fetch(`${base}/public/${path}`, { signal, credentials: "omit", headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("Public preview unavailable.");
  return response.json();
}

export async function getPublicPreview(path, controller) {
  const data = await getPublic(path, controller);
  if (!Array.isArray(data?.items)) throw new Error("Invalid public preview.");
  return data.items;
}

export const getPublicFeedback = (controller) => getPublicPreview("feedback", controller);
export const getPublicEducation = (controller) => getPublicPreview("education", controller);
export const getPublicStats = (controller) => getPublic("stats", controller);

export async function getPublicLearningCatalog(controller) {
  const data = await getPublic("learning?limit=60", controller, 8000);
  if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.total_count) || data.total_count < 0) throw new Error("Invalid learning catalogue.");
  return { items: data.items, totalCount: data.total_count };
}
