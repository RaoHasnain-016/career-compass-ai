import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { FaBookOpen, FaExternalLinkAlt, FaPlayCircle, FaSearch } from "react-icons/fa";
import StudentLayout from "../layouts/StudentLayout";
import { LearningArtwork } from "../components/LearningRail";
import { getPathwayResources, getRecommendedResources, getRecommendedVideos } from "../services/resourceService";
import { getTopRecommendedCareerId } from "../services/roadmapService";
import { webResourceUrl } from "../services/learningLinks.js";
import "../styles/resources-page.css";

const formats = [
  { id: "video", label: "Videos", heading: "Video lessons" },
  { id: "article", label: "Articles", heading: "Articles and guides" },
  { id: "course", label: "Courses", heading: "Courses" },
  { id: "other", label: "Other", heading: "Other learning resources" },
];
const youtubeHosts = new Set(["www.youtube.com", "youtube.com", "m.youtube.com", "youtu.be", "www.youtube-nocookie.com", "youtube-nocookie.com"]);
const loadingFeed = { status: "loading" };
const emptyResults = { resources: loadingFeed, videos: loadingFeed, pathway: false };
const allFilters = { search: "", skill: "", difficulty: "", source: "" };
const emptyList = [];

function textKey(value) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function resourceFormat(item, hostname, video) {
  const declaredType = textKey(item.resource_type);
  if (video || youtubeHosts.has(hostname) || /\b(videos?|playlist|webinar)\b/.test(declaredType)) return "video";
  if (/\b(articles?|guides?|documentation|books?|readings?)\b/.test(declaredType)) return "article";
  if (/\b(courses?|certificates?|classes?)\b/.test(declaredType)) return "course";
  return "other";
}

function normalizeItem(item, focusSkills, video = false) {
  const url = webResourceUrl(item.url || item.video_url);
  if (!url) return null;

  const category = resourceFormat(item, new URL(url).hostname, video);
  const skill = item.skill || "";
  return {
    id: item.resource_id || item.video_resource_id || item.youtube_video_id || url,
    catalogId: item.resource_id,
    title: item.title || "Learning resource",
    source: item.channel_title || item.platform || item.source || "Resource",
    url,
    skill,
    difficulty: item.difficulty || "",
    field: item.career_field || "",
    category,
    label: category === "video" ? "Video" : item.resource_type || "Resource",
    focusSkill: focusSkills.has(textKey(skill)),
    thumbnail: video ? webResourceUrl(item.thumbnail_url) : null,
    description: item.description || "",
  };
}

function resourceItems(resources, videos, missingSkills) {
  const focusSkills = new Set(missingSkills.map(textKey));
  const items = [
    ...videos.map((item) => normalizeItem(item, focusSkills, true)),
    ...resources.map((item) => normalizeItem(item, focusSkills)),
  ].filter(Boolean);

  items.sort((first, second) => Number(second.focusSkill) - Number(first.focusSkill));
  const seen = new Set();
  return items.filter((item) => {
    if (seen.has(item.url)) return false;
    seen.add(item.url);
    return true;
  });
}

function ResourceCards({ items }) {
  return (
    <div className="resource-card-grid">
      {items.map((item) => (
        <article key={`${item.id}:${item.url}`} className="resource-result-card">
          <LearningArtwork item={{ id: item.id, title: item.title, skills: [item.skill, item.field], format: item.category, thumbnail_url: item.thumbnail }} decorative hideLabel />
          <div className="resource-card-body">
            <p className="resource-card-source">
              {item.category === "video" ? <FaPlayCircle aria-hidden="true" /> : <FaBookOpen aria-hidden="true" />}
              <span>{item.label} · {item.source}</span>
            </p>
            <h3>{item.title}</h3>
            {(item.skill || item.difficulty || item.field) && (
              <p className="resource-card-skills">
                {[item.skill, item.difficulty, item.field].filter(Boolean).join(" · ")}
                {item.focusSkill && <span>Suggested topic</span>}
              </p>
            )}
            {item.description && <p className="resource-card-description">{item.description}</p>}
          </div>
          <div className="resource-card-actions">
            <a href={item.url} target="_blank" rel="noreferrer" aria-label={`Open ${item.title}`}>
              Open resource <FaExternalLinkAlt aria-hidden="true" />
            </a>
            {item.catalogId && <Link to={`/resource/${encodeURIComponent(item.catalogId)}`} aria-label={`Details for ${item.title}`}>Details</Link>}
          </div>
        </article>
      ))}
    </div>
  );
}

function YouTubeTopics({ title, skills }) {
  return (
    <section className="resource-topic-list" aria-labelledby="resource-youtube-heading">
      <h2 id="resource-youtube-heading">Search YouTube by topic</h2>
      <ul>
        {(skills.length ? skills : [title]).map((topic) => (
          <li key={topic}>
            <a
              href={"https://www.youtube.com/results?search_query=" + encodeURIComponent(
                skills.length ? topic + " beginner tutorial" : topic + " introduction",
              )}
              target="_blank"
              rel="noreferrer"
            >
              {topic} <FaExternalLinkAlt aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ResourceLibrary({ requestedCareerId, pathwayId, stageId, requestedFormat, requestedSkill }) {
  const [result, setResult] = useState(emptyResults);
  const [attempt, setAttempt] = useState(0);
  const [format, setFormat] = useState(requestedFormat);
  const [filters, setFilters] = useState({ ...allFilters, skill: requestedSkill });

  useEffect(() => {
    let active = true;
    setResult(emptyResults);

    function updateFeed(feed, value) {
      if (active) setResult((current) => ({ ...current, [feed]: value }));
    }

    function feedFrom(promise, feed) {
      return promise.then((data) => {
        updateFeed(feed, { status: "ready", data });
      }).catch((error) => {
        updateFeed(feed, { status: "error", code: error?.status });
      });
    }

    async function loadResources() {
      try {
        const careerId = pathwayId || stageId ? "" : requestedCareerId || await getTopRecommendedCareerId();
        if (!active) return;

        if (!careerId) {
          const data = await getPathwayResources({ pathwayId, stageId, live: false });
          if (!active) return;
          const feed = { status: "ready", data };
          const needsVideoLookup = Boolean(data.career && data.requiredSkills.length && !data.videos.length);
          setResult({
            resources: feed, videos: needsVideoLookup ? emptyResults.videos : feed, pathway: true,
          });
          if (needsVideoLookup) await feedFrom(getPathwayResources({ pathwayId, stageId }), "videos");
          return;
        }

        await Promise.all([
          feedFrom(getRecommendedResources(careerId), "resources"),
          feedFrom(getRecommendedVideos(careerId), "videos"),
        ]);
      } catch (error) {
        if (active) {
          const feed = { status: "error", code: error?.status };
          setResult({ resources: feed, videos: feed, pathway: Boolean(pathwayId || stageId) });
        }
      }
    }

    void loadResources();
    return () => { active = false; };
  }, [attempt, requestedCareerId, pathwayId, stageId]);

  const { resources: resourceFeed, videos: videoFeed } = result;
  const career = resourceFeed.data?.career || videoFeed.data?.career;
  const missingSkills = resourceFeed.data?.missingSkills || videoFeed.data?.missingSkills || emptyList;
  const requiredSkills = resourceFeed.data?.requiredSkills || videoFeed.data?.requiredSkills || emptyList;
  const resources = resourceFeed.data?.resources || emptyList;
  const videos = videoFeed.data?.videos || emptyList;
  const items = useMemo(() => resourceItems(resources, videos, missingSkills), [resources, videos, missingSkills]);
  const filtered = items.filter((item) =>
    (format === "all" || item.category === format)
    && (!filters.skill || textKey(item.skill) === textKey(filters.skill))
    && (!filters.difficulty || item.difficulty === filters.difficulty)
    && (!filters.source || item.source === filters.source)
    && textKey([item.title, item.skill, item.field, item.source, item.description].join(" ")).includes(textKey(filters.search))
  );
  const hasFilters = Boolean(textKey(filters.search) || filters.skill || filters.difficulty || filters.source);
  const sources = [...new Set(items.map((item) => item.source))].sort();
  const levels = [...new Set(items.map((item) => item.difficulty).filter(Boolean))].sort();
  const requiredLabels = new Map(requiredSkills.map((skill) => [textKey(skill), skill]));
  const prioritySkills = [...new Set(missingSkills.map((skill) => requiredLabels.get(textKey(skill)) || skill))];
  const skillLabels = new Map([...items.map((item) => item.skill), ...requiredSkills, filters.skill]
    .filter(Boolean).map((skill) => [textKey(skill), skill]));
  const skillOptions = [...skillLabels.values()].sort((first, second) => first.localeCompare(second));
  const videoTopics = [...new Set([...prioritySkills, ...requiredSkills])].slice(0, 5);
  const loading = resourceFeed.status === "loading" || videoFeed.status === "loading";
  const selectedLoading = resourceFeed.status === "loading" || ((format === "video" || format === "all") && videoFeed.status === "loading");
  const failure = resourceFeed.status === "error" || videoFeed.status === "error";
  const denied = [resourceFeed, videoFeed].some((feed) => feed.code === 401 || feed.code === 403);
  const missingPath = Boolean(pathwayId || stageId) && resourceFeed.code === 404;
  const limitedPathway = resourceFeed.data?.status === "limited_evidence";

  function changeFilter(name, value) {
    setFilters((current) => ({ ...current, [name]: value }));
  }

  return (
    <StudentLayout className="resources-page">
      <header className="cc-page-header">
        <div>
          <h1>Learning Resources</h1>
          {career && <p>Free learning materials for {career.title}.</p>}
        </div>
        <Link className="cc-btn secondary" to="/recommendations">View recommendations</Link>
      </header>

      {failure && (
        <div className="resources-error" role="alert">
          <p>{denied ? "Sign in to see personalized resources." : missingPath ? "This pathway stage is unavailable for your profile." : career ? "Some resources could not be loaded." : "Learning resources could not be loaded."}</p>
          {denied ? <Link to="/login">Sign in</Link> : !missingPath && <button type="button" onClick={() => setAttempt((current) => current + 1)}>Try again</button>}
        </div>
      )}

      {!career && loading && <p className="resource-section-note" role="status">Finding learning resources for your profile…</p>}
      {!career && !loading && !failure && (
        <div className="cc-empty">
          <h2>No learning plan yet</h2>
          <p>{limitedPathway ? "Add more detail to your profile or choose another pathway in Recommendations." : "Complete your profile to find learning materials for your next step."}</p>
          <Link className="cc-btn" to="/profile-setup">Update profile</Link>
        </div>
      )}

      {career && (
        <>
          {prioritySkills.length > 0 && (
            <section className="resource-focus" aria-labelledby="resource-focus-heading">
              <h2 id="resource-focus-heading">{result.pathway ? "Topics to practise on this pathway" : "Required skills you haven't recorded"}</h2>
              <div className="resource-skill-filters" role="group" aria-label="Filter by skill">
                {prioritySkills.map((skill) => (
                  <button
                    key={skill}
                    type="button"
                    aria-pressed={textKey(filters.skill) === textKey(skill)}
                    onClick={() => changeFilter("skill", textKey(filters.skill) === textKey(skill) ? "" : skill)}
                  >
                    {skill}
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="resource-controls" aria-label="Filter learning resources">
            <div className="resource-formats" role="group" aria-label="Resource format">
              <button type="button" aria-pressed={format === "all"} onClick={() => setFormat("all")}>All</button>
              {formats.filter(({ id }) => id !== "other" || items.some((item) => item.category === id)).map(({ id, label }) => (
                <button type="button" key={id} aria-pressed={format === id} onClick={() => setFormat(id)}>{label}</button>
              ))}
            </div>
            <div className="resource-toolbar">
              <label className="resource-search">
                <FaSearch aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Search learning resources"
                  value={filters.search}
                  onChange={(event) => changeFilter("search", event.target.value)}
                  placeholder="Search by skill, title, or provider"
                />
              </label>
              <label>
                Skill or subject
                <select value={skillLabels.get(textKey(filters.skill)) || ""} onChange={(event) => changeFilter("skill", event.target.value)}>
                  <option value="">All topics</option>
                  {skillOptions.map((skill) => <option key={skill}>{skill}</option>)}
                </select>
              </label>
              <label>
                Level
                <select value={filters.difficulty} onChange={(event) => changeFilter("difficulty", event.target.value)}>
                  <option value="">All levels</option>
                  {levels.map((level) => <option key={level}>{level}</option>)}
                </select>
              </label>
              <label>
                Source
                <select value={filters.source} onChange={(event) => changeFilter("source", event.target.value)}>
                  <option value="">All sources</option>
                  {sources.map((source) => <option key={source}>{source}</option>)}
                </select>
              </label>
            </div>
          </section>

          <div className="resource-results-summary">
            <p className="resource-section-note" role="status">
              {selectedLoading ? "Loading recommendations…" : filtered.length ? filtered.length + (filtered.length === 1 ? " resource" : " resources") : ""}
            </p>
            {hasFilters && <button className="resource-clear-filters" type="button" onClick={() => setFilters(allFilters)}>Clear filters</button>}
          </div>

          {!selectedLoading && !filtered.length && (
            <p className="resource-section-note resource-empty" role="status">
              {hasFilters ? "No resources match these filters." : format === "all" ? "No resources matched this learning plan yet." : "No recommendations are available for this format yet."}
            </p>
          )}

          {formats.map(({ id, heading }) => {
            const group = filtered.filter((item) => item.category === id);
            if (!group.length) return null;
            return (
              <section className="resource-section" key={id} aria-labelledby={"resource-heading-" + id}>
                <h2 id={"resource-heading-" + id}>{heading}</h2>
                <ResourceCards items={group} />
              </section>
            );
          })}

          {(format === "all" || format === "video") && <YouTubeTopics title={career.title} skills={filters.skill ? [filters.skill] : videoTopics} />}
        </>
      )}
    </StudentLayout>
  );
}

export default function LearningResources() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const requestedCareerId = searchParams.get("careerId") || location.state?.careerId || "";
  const pathwayId = searchParams.get("pathwayId") || "";
  const stageId = searchParams.get("stageId") || "";
  const requestedSkill = searchParams.get("skill")?.trim() || "";
  const format = searchParams.get("format");
  const requestedFormat = formats.some(({ id }) => id === format) ? format : "all";

  return (
    <ResourceLibrary
      key={JSON.stringify([requestedCareerId, pathwayId, stageId, requestedFormat, requestedSkill])}
      requestedCareerId={requestedCareerId}
      pathwayId={pathwayId}
      stageId={stageId}
      requestedFormat={requestedFormat}
      requestedSkill={requestedSkill}
    />
  );
}
