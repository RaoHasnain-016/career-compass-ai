const directHosts = /^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i;
const youtubeId = /^[A-Za-z0-9_-]{11}$/;
const vimeoId = /^[1-9][0-9]{0,11}$/;
const maxSeconds = 864000;

function approvedVideoUrl(value) {
  if (typeof value !== "string" || /[\s\\]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port
      && directHosts.test(url.hostname) && !/\.(?:localhost|local|internal)$/i.test(url.hostname)) return url;
  } catch {
    // Invalid URLs from an unavailable source use the provider page instead.
  }
  return null;
}

export function learningPlayback(lesson) {
  const media = lesson?.playback;
  if (lesson && !Object.hasOwn(lesson, "playback") && lesson.embeddable && youtubeId.test(lesson.video_id || "")) {
    return { provider: "youtube", id: lesson.video_id };
  }
  if (media?.approved !== true) return null;
  const url = approvedVideoUrl(media.url);
  if (!url) return null;
  if (media.provider === "youtube" && url.hostname === "www.youtube.com" && url.pathname === "/watch") {
    const id = url.searchParams.get("v");
    return youtubeId.test(id || "") ? { provider: "youtube", id } : null;
  }
  if (media.provider === "vimeo" && url.hostname === "vimeo.com" && !url.search && !url.hash) {
    const id = url.pathname.slice(1);
    return vimeoId.test(id) ? { provider: "vimeo", id } : null;
  }
  if (media.provider === "html5" && !url.search && !url.hash && /\.(mp4|webm)$/i.test(url.pathname)) {
    const captions = approvedVideoUrl(media.captions_url);
    return {
      provider: "html5",
      url: url.href,
      captions: captions?.origin === url.origin && !captions.search && !captions.hash
        && /\.vtt$/i.test(captions.pathname) && /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/i.test(media.captions_language || "")
        ? { url: captions.href, language: media.captions_language }
        : null,
    };
  }
  return null;
}

export function playbackEmbedUrl(media, position, origin) {
  if (media.provider === "youtube") {
    const params = new URLSearchParams({ enablejsapi: "1", origin, playsinline: "1", start: String(Math.floor(position)) });
    return `https://www.youtube-nocookie.com/embed/${media.id}?${params}`;
  }
  return `https://player.vimeo.com/video/${media.id}?dnt=1`;
}

export function formatPlaybackTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainder = String(total % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${remainder}` : `${minutes}:${remainder}`;
}

export function resumePlaybackPosition(record) {
  const position = record?.position_seconds;
  if (!Number.isFinite(position) || position < 0 || position > maxSeconds) return 0;
  const duration = record?.duration_seconds;
  // When a video was last played to the end, the next session starts at its beginning.
  return Number.isFinite(duration) && duration - position < 3 ? 0 : position;
}

function normalizedPosition(position, duration) {
  if (!Number.isFinite(position) || position < 0 || position > maxSeconds) return null;
  const length = Number.isFinite(duration) && duration > 0 && duration <= maxSeconds ? duration : null;
  return {
    position_seconds: Math.round((length === null ? position : Math.min(position, length)) * 100) / 100,
    duration_seconds: length === null ? null : Math.round(length * 100) / 100,
  };
}

export function playbackRecorder(write, { now = Date.now, onError = () => {} } = {}) {
  let latest = null;
  let saved = null;
  let sentAt = -Infinity;
  let inFlight = false;
  let flushAfter = false;

  function flush(force = false) {
    if (!latest || (saved && Math.abs(latest.position_seconds - saved.position_seconds) < 1
      && latest.duration_seconds === saved.duration_seconds)) return;
    if (inFlight) {
      flushAfter ||= force;
      return;
    }
    if (!force && now() - sentAt < 15000) return;
    if (force && now() - sentAt < 1000 && !saved) return;
    const sample = latest;
    sentAt = now();
    inFlight = true;
    Promise.resolve().then(() => write(sample)).then(() => {
      saved = sample;
    }).catch(onError).finally(() => {
      inFlight = false;
      if (flushAfter) {
        flushAfter = false;
        flush(true);
      }
    });
  }

  return {
    report(position, duration, { immediate = false } = {}) {
      const sample = normalizedPosition(position, duration);
      if (sample) {
        latest = sample;
        flush(immediate);
      }
    },
    flush() { flush(true); },
  };
}
