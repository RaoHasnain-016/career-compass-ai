export async function getPublicPreview(path, controller) {
  const base = (import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? "/api" : "")).replace(/\/$/, "");
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]);
  const response = await fetch(`${base}/public/${path}`, { signal, credentials: "omit", headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("Public preview unavailable.");
  const data = await response.json();
  return Array.isArray(data.items) ? data.items : [];
}
