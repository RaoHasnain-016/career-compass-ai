export const INACTIVITY_TIMEOUT_MS = 20 * 60 * 1000;
export const INACTIVE_SESSION_MESSAGE = "You were signed out after 20 minutes of inactivity. Please sign in again.";

const inMemoryActivity = new Map();
const activityKey = (user) => `careerCompassLastActivity:${user.uid}`;
const signInTime = (user) => user.metadata?.lastSignInTime ?? null;

export function lastSessionActivity(user) {
  const key = activityKey(user);
  const session = signInTime(user);
  const local = inMemoryActivity.get(key);
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(key));
  } catch {
    // Keep tracking activity within the tab if browser storage is unavailable.
  }
  const times = [saved, local]
    .filter((entry) => entry?.session === session && Number.isFinite(entry.at))
    .map((entry) => entry.at);
  return times.length ? Math.max(...times) : null;
}

export function recordSessionActivity(user, now = Date.now()) {
  const key = activityKey(user);
  const entry = { session: signInTime(user), at: now };
  inMemoryActivity.set(key, entry);
  try {
    localStorage.setItem(key, JSON.stringify(entry));
  } catch {
    // The in-memory entry keeps navigation within this tab working.
  }
}

export function isSessionInactive(user, now = Date.now()) {
  const last = lastSessionActivity(user);
  return last !== null && now - last >= INACTIVITY_TIMEOUT_MS;
}
