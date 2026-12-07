import { useEffect, useState } from "react";
import { FaArrowRight, FaPlay, FaSyncAlt } from "react-icons/fa";
import { discoverYoutubeLibrary } from "../services/learningService";
import "../styles/youtube-learning-library.css";

function VideoCard({ video }) {
  const published = video.published_at && Date.parse(video.published_at);
  return (
    <li className="youtube-learning-card">
      <a href={video.video_url} target="_blank" rel="noopener noreferrer" aria-label={`Watch ${video.title} on YouTube`}>
        <div className="youtube-learning-artwork">
          <img src={video.thumbnail_url} alt="" loading="lazy" decoding="async" />
          <span className="youtube-learning-play"><FaPlay aria-hidden="true" /></span>
        </div>
        <div className="youtube-learning-copy">
          <span className="youtube-learning-channel">{video.channel_title || "YouTube educator"}</span>
          <h4>{video.title}</h4>
          {Number.isFinite(published) && <time dateTime={video.published_at}>{new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(published)}</time>}
        </div>
      </a>
    </li>
  );
}

export default function YouTubeLearningLibrary() {
  const [opened, setOpened] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ status: "idle" });

  useEffect(() => {
    if (!opened) return undefined;
    const controller = new AbortController();
    setState({ status: "loading" });
    discoverYoutubeLibrary({ signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setState({ status: data.status || "ready", data });
    }).catch(() => {
      if (!controller.signal.aborted) setState({ status: "error" });
    });
    return () => controller.abort();
  }, [opened, attempt]);

  const total = state.data?.total || 0;
  return (
    <section className="youtube-learning-library" aria-labelledby="youtube-library-title" aria-busy={state.status === "loading"}>
      <header className="youtube-library-header">
        <div>
          <span className="youtube-library-eyebrow">LIVE VIDEO LIBRARY</span>
          <h2 id="youtube-library-title">Explore video courses</h2>
          <p>Long-form lessons from YouTube, organized into eight subject areas.</p>
        </div>
        {!opened ? (
          <button className="cc-btn" type="button" onClick={() => setOpened(true)}><FaPlay aria-hidden="true" /> Load 100+ videos</button>
        ) : state.status === "error" ? (
          <button className="cc-btn secondary" type="button" onClick={() => setAttempt((value) => value + 1)}><FaSyncAlt aria-hidden="true" /> Retry video search</button>
        ) : null}
      </header>
      {!opened && <p className="youtube-library-hint">Load on demand to keep your dashboard fast. Videos open on YouTube.</p>}
      {opened && state.status === "loading" && <p className="youtube-library-status" role="status">Finding fresh video lessons across the subject categories…</p>}
      {opened && state.status === "setup_required" && <p className="youtube-library-status" role="status">YouTube search needs a backend API key. Check the local backend configuration.</p>}
      {opened && state.status === "error" && <p className="youtube-library-status" role="alert">YouTube lessons could not be loaded. Your saved learning catalogue is still available.</p>}
      {opened && state.data && state.status !== "setup_required" && state.status !== "error" && (
        <>
          <p className="youtube-library-summary" role="status"><strong>{total.toLocaleString()} videos found</strong><span>Live YouTube results · grouped by subject · select a card to watch</span></p>
          {state.data.categories?.map((category) => category.items?.length > 0 && (
            <section className="youtube-learning-shelf" key={category.id} aria-labelledby={`youtube-category-${category.id}`}>
              <header><h3 id={`youtube-category-${category.id}`}>{category.title}</h3><span>{category.items.length} videos</span></header>
              <ul>{category.items.map((video) => <VideoCard key={video.id} video={video} />)}</ul>
            </section>
          ))}
          {total < 100 && <p className="youtube-library-status">YouTube returned {total} unique videos this time. Try again later for more results.</p>}
          <p className="youtube-library-disclaimer">These are third-party YouTube videos, not courses hosted by Career Compass. Check each creator’s content before following a lesson.</p>
        </>
      )}
      {opened && state.data?.status === "setup_required" && <a className="youtube-library-local-link" href="/learning?browse=1">Browse the existing learning catalogue <FaArrowRight aria-hidden="true" /></a>}
    </section>
  );
}
