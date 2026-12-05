import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FaGlobe, FaGraduationCap, FaLandmark, FaSyncAlt } from "react-icons/fa";
import { formatUpdateDate } from "../components/NotificationItems";
import StudentUpdateLink from "../components/StudentUpdateLink";
import StudentLayout from "../layouts/StudentLayout";
import { getUniversitySuggestions } from "../services/studentUpdatesService";
import "../styles/student-updates.css";
import "../styles/study-options.css";

const verificationLabels = {
  live: "Official link reached",
  verified: "Official link reached",
  cached: "Recent link check",
  stale: "Earlier link check",
  unavailable: "Source check unavailable",
  unchecked: "Source not yet checked",
};

const fieldLabels = { social_sciences: "Social sciences", technology: "Technology", data: "Data" };

function StudyOption({ option, detail = false }) {
  const checked = formatUpdateDate(option.checked_at);
  const status = verificationLabels[option.verification_status];
  const Container = detail ? "article" : "li";
  return (
    <Container className={detail ? "cc-card study-option" : "study-option"}>
      <div className="student-update-meta">
        {option.country && <span>{option.country}</span>}
        {option.level && <span>{option.level}</span>}
      </div>
      {detail ? <h2>{option.institution || option.title}</h2> : <h3>{option.institution || option.title}</h3>}
      {option.institution && option.title && option.title !== option.institution && (
        <p className="study-option-program">{option.title}</p>
      )}
      {option.note && <p>{option.note}</p>}
      {status && (
        <p className="student-update-source">
          {status}{checked && <> · <time dateTime={option.checked_at}>{checked}</time></>}
        </p>
      )}
      <div className="cc-actions">
        {!detail && option.id && <Link className="student-update-link" to={`/universities?option=${encodeURIComponent(option.id)}`}>Programme details</Link>}
        <StudentUpdateLink url={option.url} className="student-update-link" label={`Open official source for ${option.institution || option.title}`}>
          Open official source
        </StudentUpdateLink>
      </div>
    </Container>
  );
}

function StudyOptionsSection({ title, icon: Icon, options, emptyText, headingId }) {
  return (
    <section className="cc-card student-updates-card" aria-labelledby={headingId}>
      <div className="student-updates-heading">
        <h2 id={headingId}><Icon aria-hidden="true" /> {title}</h2>
      </div>
      {options.length ? (
        <ul className="study-option-list">
          {options.map((option) => <StudyOption key={`${option.institution || ""}:${option.title}:${option.url}`} option={option} />)}
        </ul>
      ) : <p className="student-updates-status">{emptyText}</p>}
    </section>
  );
}

function textLines(value) {
  return (Array.isArray(value) ? value : [value]).filter((line) => typeof line === "string" && line.trim());
}

export default function Universities() {
  const [params] = useSearchParams();
  const requested = params.get("option");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [country, setCountry] = useState("");
  const [level, setLevel] = useState("");
  const activeRequest = useRef(null);

  const refresh = useCallback(async () => {
    const request = getUniversitySuggestions();
    activeRequest.current = request;
    setLoading(true);
    setError("");
    try {
      const response = await request;
      if (activeRequest.current !== request) return;
      if (!Array.isArray(response?.domestic) || !Array.isArray(response?.international)) {
        throw new Error("Invalid study options response.");
      }
      setData(response);
    } catch {
      if (activeRequest.current === request) setError("Study options could not be loaded. Please try again.");
    } finally {
      if (activeRequest.current === request) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    return () => { activeRequest.current = null; };
  }, [refresh]);

  const checkedAt = formatUpdateDate(data?.checked_at);
  const showPrograms = data && (
    data.domestic.length > 0 || data.international.length > 0 ||
    !["school", "exploring"].includes(data.stage)
  );
  const options = [...(data?.domestic || []), ...(data?.international || [])];
  const selected = [...options, ...(data?.sources || [])].find((option) => option.id === requested);
  const countries = [...new Set(options.map((option) => option.country).filter(Boolean))].sort();
  const levels = [...new Set(options.map((option) => option.level).filter(Boolean))].sort();
  const search = query.trim().toLowerCase();
  const filtersActive = Boolean(search || country || level);
  const matches = (option) => (!country || option.country === country) && (!level || option.level === level)
    && [option.institution, option.title, option.country, option.level].filter(Boolean).join(" ").toLowerCase().includes(search);
  const domestic = data?.domestic.filter(matches) || [];
  const international = data?.international.filter(matches) || [];

  return (
    <StudentLayout className="student-updates-page">
      <header className="cc-page-header">
        <div>
          <h1>{requested ? "Study programme" : "University & study options"}</h1>
          <p>{requested ? "Review the programme and confirm the current details at its official source." : "Explore study pathways at home and abroad based on your education stage and career interests."}</p>
        </div>
        <div className="cc-actions student-update-actions">
          <button className="cc-btn secondary" type="button" disabled={loading} onClick={() => { void refresh(); }}>
            <FaSyncAlt aria-hidden="true" /> Refresh
          </button>
          <Link className="cc-btn" to={requested ? "/universities" : "/profile-setup"}>{requested ? "All study options" : "Update profile"}</Link>
        </div>
      </header>

      {loading && !data && <p className="cc-card student-updates-status" role="status">Checking study options…</p>}
      {error && <p className="cc-card student-updates-status warning" role="alert">{error}</p>}
      {requested && data && (selected ? <StudyOption option={selected} detail />
        : <p className="cc-status">This option is unavailable for your current study profile.</p>)}
      {data && !requested && (
        <div className="student-study-results">
          <section className="cc-card student-updates-card" aria-labelledby="pathway-heading">
            <div className="student-updates-heading">
              <h2 id="pathway-heading"><FaGraduationCap aria-hidden="true" /> Your next study step</h2>
              {data.target_level && <span className="student-updates-count">{data.target_level}</span>}
            </div>
            {textLines(data.pathway).map((line, index) => <p className="study-pathway" key={index}>{line}</p>)}
            {data.profile_field && <p>Field: {fieldLabels[data.profile_field] || data.profile_field.replace(/^./, (letter) => letter.toUpperCase())}{data.profile_country && ` · Education system: ${data.profile_country}`}</p>}
            {textLines(data.guidance).map((line, index) => <p key={index}>{line}</p>)}
            {checkedAt && <p className="student-update-source">Latest official link check <time dateTime={data.checked_at}>{checkedAt}</time></p>}
            <p>Review each official programme page for current entry requirements and eligibility.</p>
          </section>

          {options.length > 0 && (
            <section className="cc-card study-options-filters" aria-label="Find study options">
              <label>
                Search programmes
                <input type="search" className="cc-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Programme or institution" />
              </label>
              <label>
                Country
                <select className="cc-select" value={country} onChange={(event) => setCountry(event.target.value)}>
                  <option value="">All countries</option>
                  {countries.map((label) => <option key={label}>{label}</option>)}
                </select>
              </label>
              <label>
                Study level
                <select className="cc-select" value={level} onChange={(event) => setLevel(event.target.value)}>
                  <option value="">All levels</option>
                  {levels.map((label) => <option key={label}>{label}</option>)}
                </select>
              </label>
              <p className="student-updates-status" role="status">{domestic.length + international.length} matching study options</p>
            </section>
          )}

          {showPrograms && (
            <div className="cc-grid two student-study-grid">
              <StudyOptionsSection
                title="Study in your country"
                icon={FaLandmark}
                options={domestic}
                emptyText={filtersActive ? "No local options match these filters." : "There are no matching local options in the current catalog."}
                headingId="domestic-study-heading"
              />
              <StudyOptionsSection
                title="Study abroad"
                icon={FaGlobe}
                options={international}
                emptyText={filtersActive ? "No international options match these filters." : "There are no matching international options in the current catalog."}
                headingId="international-study-heading"
              />
            </div>
          )}

          {data.admissions_status && data.stage !== "exploring" && (
            <section className="cc-card student-updates-card" aria-labelledby="admissions-heading">
              <div className="student-updates-heading">
                <h2 id="admissions-heading">Recent official admissions notices</h2>
              </div>
              {data.admissions_status === "stale" && <p className="student-updates-status warning">Some sources are showing a previous check.</p>}
              {data.admissions_status === "unavailable" && <p className="student-updates-status warning">Official feeds could not be refreshed.</p>}
              {data.admissions_status === "live" && !data.admissions_updates?.length && <p className="student-updates-status">No recent notices from the connected sources match your profile.</p>}
              {!!data.admissions_updates?.length && (
                <ul className="study-option-list">
                  {data.admissions_updates.map((notice) => (
                    <li className="study-option" key={notice.id}>
                      <h3>{notice.title}</h3>
                      <p className="student-update-source">{notice.source} · <time dateTime={notice.published_at}>{formatUpdateDate(notice.published_at)}</time></p>
                      {notice.summary && <p>{notice.summary}</p>}
                      <StudentUpdateLink url={notice.url} className="student-update-link">Read official notice</StudentUpdateLink>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {data.sources?.length > 0 && (
            <StudyOptionsSection
              title="Official guides"
              icon={FaLandmark}
              options={data.sources}
              headingId="study-sources-heading"
            />
          )}
        </div>
      )}
    </StudentLayout>
  );
}
