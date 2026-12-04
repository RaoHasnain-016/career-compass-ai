import { useEffect, useRef, useState } from "react";
import { getFirebaseUser } from "../services/api";
import { loadLearningPlayer } from "../services/learningPlayerSdk";
import { formatPlaybackTime, playbackEmbedUrl, playbackRecorder, resumePlaybackPosition } from "../services/learningPlayback.mjs";
import { saveLessonPlayback } from "../services/learningStudioService";
import "../styles/learning-video.css";

function usePlaybackVisibility(flush) {
  const callback = useRef(flush);
  const handle = useRef(() => callback.current());
  useEffect(() => { callback.current = flush; }, [flush]);
  useEffect(() => {
    const flushHidden = () => {
      if (document.visibilityState === "hidden") handle.current();
    };
    const onHide = handle.current;
    document.addEventListener("visibilitychange", flushHidden);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("visibilitychange", flushHidden);
      window.removeEventListener("pagehide", onHide);
    };
  }, []);
}

function DirectPlayer({ title, media, resumeAt, recorder, onReady, onError }) {
  const video = useRef(null);
  const played = useRef(false);
  const seekedToResume = useRef(false);
  const [rate, setRate] = useState(1);

  function capture(immediate = false) {
    const player = video.current;
    if (player && played.current) recorder.report(player.currentTime, player.duration, { immediate });
  }

  usePlaybackVisibility(() => capture(true));
  useEffect(() => {
    const player = video.current;
    return () => {
      if (player && played.current) recorder.report(player.currentTime, player.duration, { immediate: true });
      recorder.flush();
    };
  }, [recorder]);

  return (
    <>
      <video
        className="studio-video-media" ref={video} src={media.url} controls playsInline preload="metadata" aria-label={title}
        crossOrigin={media.captions ? "anonymous" : undefined}
        onLoadedMetadata={(event) => {
          const player = event.currentTarget;
          if (!seekedToResume.current && resumeAt && Number.isFinite(player.duration) && player.duration - resumeAt > 2) {
            player.currentTime = resumeAt;
          }
          seekedToResume.current = true;
          onReady();
        }}
        onPlaying={() => { played.current = true; }}
        onTimeUpdate={(event) => { if (!event.currentTarget.paused) capture(); }}
        onPause={() => capture(true)}
        onSeeked={() => capture(true)}
        onEnded={() => capture(true)}
        onError={onError}
      >
        {media.captions && <track kind="captions" src={media.captions.url} srcLang={media.captions.language} label={media.captions.language} />}
      </video>
      <label className="studio-playback-rate">Playback speed
        <select className="cc-select" value={rate} onChange={(event) => {
          const selected = Number(event.target.value);
          if (video.current) video.current.playbackRate = selected;
          setRate(selected);
        }}>
          {[0.5, 0.75, 1, 1.25, 1.5, 2].map((value) => <option key={value} value={value}>{value}×</option>)}
        </select>
      </label>
    </>
  );
}

function YoutubePlayer({ frame, Player, capture, ready, fail }) {
  let playing = false;
  let played = false;
  const player = new Player(frame, {
    events: {
      onReady: ready,
      onError: fail,
      onStateChange(event) {
        playing = event.data === window.YT?.PlayerState?.PLAYING;
        played ||= playing;
        if (played && (event.data === window.YT?.PlayerState?.PAUSED || event.data === window.YT?.PlayerState?.ENDED)) {
          sample(true);
        }
      },
    },
  });
  function sample(immediate) {
    if (played && typeof player.getCurrentTime === "function") {
      capture(player.getCurrentTime(), player.getDuration(), immediate);
    }
  }
  const interval = setInterval(() => { if (playing) sample(false); }, 3000);
  return {
    flush: () => sample(true),
    destroy() {
      clearInterval(interval);
      player.destroy();
    },
  };
}

function VimeoPlayer({ frame, Player, capture, ready, fail, resumeAt }) {
  const player = new Player(frame);
  let played = false;
  let latest;
  function sample(event, immediate = false) {
    if (event) latest = event;
    if (played && latest) capture(latest.seconds, latest.duration, immediate);
  }
  player.on("play", () => { played = true; });
  player.on("timeupdate", (event) => sample(event));
  for (const event of ["pause", "seeked", "ended"]) player.on(event, (data) => sample(data, true));
  player.on("error", fail);
  player.ready().then(async () => {
    if (resumeAt > 0) {
      const length = await player.getDuration();
      if (length - resumeAt > 2) await player.setCurrentTime(resumeAt);
    }
    ready();
  }).catch(fail);
  return { flush: () => sample(null, true), destroy: () => { void player.destroy().catch(() => {}); } };
}

function EmbeddedPlayer({ title, media, resumeAt, recorder, onReady, onError }) {
  const container = useRef(null);
  const adapter = useRef(null);
  const { provider, id } = media;
  usePlaybackVisibility(() => { adapter.current?.flush(); recorder.flush(); });

  useEffect(() => {
    let closed = false;
    let failed = false;
    const frame = document.createElement("iframe");
    frame.title = title;
    frame.className = "studio-video-media";
    frame.allowFullscreen = true;
    frame.allow = "encrypted-media; fullscreen; picture-in-picture";
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    const timeout = setTimeout(fail, 18000);
    function fail() {
      if (closed || failed) return;
      failed = true;
      clearTimeout(timeout);
      onError();
    }
    function ready() {
      if (closed || failed) return;
      clearTimeout(timeout);
      onReady();
    }
    function capture(position, duration, immediate) {
      if (!closed && !failed) recorder.report(position, duration, { immediate });
    }
    frame.onerror = fail;
    loadLearningPlayer(provider).then((Player) => {
      if (closed || failed || !container.current) return;
      frame.src = playbackEmbedUrl({ provider, id }, resumeAt, window.location.origin);
      container.current.appendChild(frame);
      const connect = provider === "youtube" ? YoutubePlayer : VimeoPlayer;
      adapter.current = connect({ frame, Player, capture, ready, fail, resumeAt });
    }).catch(fail);
    return () => {
      clearTimeout(timeout);
      adapter.current?.flush();
      recorder.flush();
      closed = true;
      adapter.current?.destroy();
      adapter.current = null;
      frame.remove();
    };
  }, [id, onError, onReady, provider, recorder, resumeAt, title]);

  return <div className="studio-video-frame" ref={container} />;
}

export default function LearningVideoPlayer({ courseId, lessonId, media, title, record, onSaved }) {
  const [status, setStatus] = useState("Loading video…");
  const [unavailable, setUnavailable] = useState(false);
  const [notSaved, setNotSaved] = useState(false);
  const report = useRef(onSaved);
  useEffect(() => { report.current = onSaved; }, [onSaved]);
  const [resumeAt] = useState(() => resumePlaybackPosition(record));
  const [recorder] = useState(() => {
    const viewer = getFirebaseUser();
    return playbackRecorder(async (position) => {
      if (!viewer || getFirebaseUser()?.uid !== viewer.uid) return;
      const result = await saveLessonPlayback(courseId, lessonId, position);
      setNotSaved(false);
      report.current?.(lessonId, result.playback);
    }, { onError: () => setNotSaved(true) });
  });
  const [events] = useState(() => ({
    onReady: () => setStatus(""),
    onError: () => { setUnavailable(true); setStatus(""); },
  }));
  const playerProps = { media, title, resumeAt, recorder, ...events };

  return (
    <div className="studio-video-player">
      {status && <p className="studio-hint" role="status">{status}</p>}
      {unavailable ? <p className="studio-video-alert" role="alert">In-app playback is unavailable for this lesson. Open the provider link below to watch it.</p>
        : media.provider === "html5" ? <DirectPlayer {...playerProps} /> : <EmbeddedPlayer {...playerProps} />}
      {notSaved && <p className="studio-video-alert" role="status">Your current playback position could not be saved. It will be retried while you watch.</p>}
      {!unavailable && record?.position_seconds > 0 &&
        <p className="studio-hint">Saved position {formatPlaybackTime(record.position_seconds)}
          {record.duration_seconds ? ` of ${formatPlaybackTime(record.duration_seconds)}` : ""}</p>}
    </div>
  );
}
