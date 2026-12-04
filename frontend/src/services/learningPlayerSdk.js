const pending = new Map();
const sources = {
  youtube: "https://www.youtube.com/iframe_api",
  vimeo: "https://player.vimeo.com/api/player.js",
};

export function loadLearningPlayer(provider) {
  const installed = provider === "youtube" ? window.YT?.Player : window.Vimeo?.Player;
  if (installed) return Promise.resolve(installed);
  if (pending.has(provider)) return pending.get(provider);

  const request = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const previous = window.onYouTubeIframeAPIReady;
    const timeout = setTimeout(() => finish(), 12000);
    const youtubeReady = () => {
      try { previous?.(); } finally { finish(window.YT?.Player); }
    };
    function finish(player) {
      clearTimeout(timeout);
      if (provider === "youtube" && window.onYouTubeIframeAPIReady === youtubeReady) {
        window.onYouTubeIframeAPIReady = previous;
      }
      if (player) resolve(player);
      else {
        script.remove();
        reject(new Error("The video provider could not be loaded."));
      }
    }
    if (provider === "youtube") window.onYouTubeIframeAPIReady = youtubeReady;
    else script.onload = () => finish(window.Vimeo?.Player);
    script.onerror = () => finish();
    script.src = sources[provider];
    script.async = true;
    document.head.appendChild(script);
  }).catch((error) => {
    pending.delete(provider);
    throw error;
  });
  pending.set(provider, request);
  return request;
}
