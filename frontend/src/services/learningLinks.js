export function resourcesPath(query = {}) {
  const params = new URLSearchParams(Object.entries(query).filter(([, value]) => value));
  return params.size ? `/resources?${params}` : "/resources";
}

export function roadmapStagePath(careerId, stageId) {
  return `/roadmap-stage?${new URLSearchParams({ careerId, stageId })}`;
}

export function webResourceUrl(value) {
  try {
    const url = new URL(value);
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {
    // Some roadmap resources are provided as names only.
  }
  return null;
}
