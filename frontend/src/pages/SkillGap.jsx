import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import StudentLayout from "../layouts/StudentLayout";
import { get } from "../services/api";
import { getMyRecommendationRanking } from "../services/recommendationService";
import { getStudentProfile } from "../services/profileService";
import { isStudentProfileMissing, profileItems } from "../services/profileDetails.js";
import { resourcesPath } from "../services/learningLinks.js";
import { getPathwayResources } from "../services/resourceService";
import "../styles/skill-gap-page.css";

function SkillList({ skills, query }) {
  return (
    <ul className="skill-gap-list">
      {skills.map((skill) => (
        <li key={skill}>{query ? <Link to={resourcesPath({ ...query, skill })}>{skill}</Link> : skill}</li>
      ))}
    </ul>
  );
}

export default function SkillGap() {
  const [params] = useSearchParams();
  const pathwayId = params.get("pathwayId");
  const stageId = params.get("stageId");
  if (pathwayId) return <PathwaySkillGap key={`${pathwayId}:${stageId}`} pathwayId={pathwayId} stageId={stageId} params={params} />;
  return <CareerSkillGap />;
}

function PathwaySkillGap({ pathwayId, stageId, params }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const query = { pathwayId, stageId };
  useEffect(() => {
    let active = true;
    getPathwayResources({ pathwayId, stageId, live: false }).then((data) => {
      if (active) setResult({ attempt, data });
    }).catch((error) => {
      if (active) setResult({ attempt, error: error.status || true });
    });
    return () => { active = false; };
  }, [attempt, pathwayId, stageId]);
  const current = result?.attempt === attempt ? result : null;
  const data = current?.data;
  return <StudentLayout className="skill-gap-page">
    <header className="cc-page-header">
      <div><h1>Skill gap analysis</h1><p>{data?.career?.title || "Compare your skills with the selected study stage."}</p></div>
      <div className="cc-actions">
        <Link className="cc-btn secondary" to={`/recommendations?${params}#pathway-explorer`}>Back to pathway</Link>
        <Link className="cc-btn" to={resourcesPath(query)}>Stage resources</Link>
      </div>
    </header>
    {!current && <p className="cc-card" role="status">Loading skill evidence for this stage…</p>}
    {current?.error && <div className="cc-error" role="alert">
      <h2>Stage skill evidence unavailable</h2>
      <p>{current.error === 404 ? "This stage is no longer listed for your current profile." : "The skill evidence could not load."}</p>
      <button className="cc-btn secondary" type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button>
    </div>}
    {data && <div className="cc-grid two">
      <section className="cc-card"><h2>Relevant skills in your profile</h2>
        {data.recordedSkills.length ? <SkillList skills={data.recordedSkills} /> : <p>No recorded skills matched those listed for this stage.</p>}
      </section>
      <section className="cc-card"><h2>Skills to practise next</h2>
        {data.missingSkills.length ? <SkillList skills={data.missingSkills} query={query} /> : <p>No additional skills are listed for this stage.</p>}
      </section>
      <section className="cc-card"><h2>Related study topics</h2>
        {data.requiredSkills.length ? <SkillList skills={data.requiredSkills} query={query} /> : <p>No study topics are listed for this stage.</p>}
      </section>
    </div>}
  </StudentLayout>;
}

function CareerSkillGap() {
  const [params] = useSearchParams();
  const [result, setResult] = useState({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [selectedCareerId, setSelectedCareerId] = useState("");
  const requestedCareerId = params.get("careerId");

  useEffect(() => {
    let active = true;
    async function load() {
      setResult({ status: "loading" });
      try {
        const [profile, response] = await Promise.all([
          getStudentProfile().catch((error) => {
            if (isStudentProfileMissing(error)) return null;
            throw error;
          }),
          getMyRecommendationRanking(),
        ]);
        if (!active) return;

        const careers = response.recommendations;
        const requested = requestedCareerId || profile?.selected_career_id;
        const career = careers.find((item) => item.career_id === requested) || careers[0];
        if (career) {
          setSelectedCareerId(career.career_id);
          setResult({ status: "ready", profile, careers });
        } else {
          const pathways = profile ? await get("/recommendations/pathways") : null;
          if (active) setResult({ status: "needsPath", profile, pathways });
        }
      } catch {
        if (active) setResult({ status: "error" });
      }
    }
    void load();
    return () => { active = false; };
  }, [attempt, requestedCareerId]);

  const { status, profile, careers = [], pathways } = result;
  const recommendation = careers.find((item) => item.career_id === selectedCareerId);
  const recorded = [...new Set(profileItems(profile?.skills))];
  const matched = profileItems(recommendation?.matched_skills);
  const unrecorded = profileItems(recommendation?.missing_skills);
  const required = profileItems(recommendation?.required_skills);
  const coverageTotal = matched.length + unrecorded.length;
  const coverage = coverageTotal > 0 && recorded.length ? Math.round(matched.length / coverageTotal * 100) : null;
  const selectedQuery = { careerId: recommendation?.career_id };
  const pathwayStarts = pathways?.primary_paths || [];

  return (
    <StudentLayout className="skill-gap-page">
      <header className="cc-page-header">
        <div>
          <h1>Skill gap analysis</h1>
          <p>Compare your recorded skills with a career's requirements and find what to study next.</p>
        </div>
        <div className="cc-actions">
          <Link className="cc-btn secondary" to={resourcesPath(selectedQuery)}>Learning resources</Link>
          {recommendation && <Link className="cc-btn secondary" to="/chatbot" state={{
            careerId: recommendation.career_id, careerTitle: recommendation.title, prompt: "What are my missing skills?",
          }}>Ask AI about this skill gap</Link>}
        </div>
      </header>

      {status === "loading" && <p className="cc-card" role="status">Loading recorded skills and career requirements…</p>}
      {status === "error" && (
        <div className="cc-error" role="alert">
          <h2>Skill evidence unavailable</h2>
          <p>Your profile and recommendations could not be loaded.</p>
          <button className="cc-btn secondary" type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button>
        </div>
      )}

      {profile && (
        <section className="cc-card">
          <header className="skill-gap-card-heading">
            <h2>Your recorded skills</h2>
            <Link to="/profile-setup?from=profile&step=skills">Edit skills</Link>
          </header>
          {recorded.length > 0 ? <SkillList skills={recorded} /> : <p>No skills have been recorded in your profile.</p>}
        </section>
      )}

      {status === "needsPath" && !pathwayStarts.length && (
        <div className="cc-empty">
          <h2>{profile ? "No skill comparisons available" : "Add your skills and academic information"}</h2>
          <p>{profile ? "Open Recommendations to see study pathways and generate career matches where your education stage supports them." : "Complete your profile to get learning priorities for your education stage."}</p>
          <Link className="cc-btn" to={profile ? "/recommendations" : "/profile-setup"}>{profile ? "View recommendations" : "Set up profile"}</Link>
        </div>
      )}

      {pathwayStarts.length > 0 && (
        <section className="cc-card">
          <header className="skill-gap-card-heading">
            <h2>Skills for your next study step</h2>
            <Link to="/recommendations">See full pathways</Link>
          </header>
          <div className="skill-gap-study-list">
            {pathwayStarts.map((plan) => {
              const preparation = plan.stages?.[0];
              const query = { pathwayId: plan.id, stageId: preparation?.id };
              return (
                <article key={plan.id}>
                  <h3>{plan.title}</h3>
                  {preparation?.skills?.length ? <SkillList skills={preparation.skills} query={query} /> : <p>Explore the subjects and resources listed for this pathway.</p>}
                  <Link to={resourcesPath(query)}>Explore pathway resources</Link>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {recommendation && (
        <>
          <section className="cc-card skill-gap-overview">
            <div>
              <label htmlFor="skill-gap-career">Career to compare</label>
              <select className="cc-select" id="skill-gap-career" value={selectedCareerId} onChange={(event) => setSelectedCareerId(event.target.value)}>
                {careers.map((career) => <option key={career.career_id} value={career.career_id}>{career.title}</option>)}
              </select>
            </div>
            <div className="skill-gap-coverage">
              <h2>Recorded skill coverage {coverage !== null && <strong>{coverage}%</strong>}</h2>
              {coverage !== null ? (
                <>
                  <progress aria-label="Recorded skill coverage" max="100" value={coverage} />
                  <p>{matched.length} of {coverageTotal} skills in this comparison were recorded when the recommendation was generated.</p>
                </>
              ) : <p>{!required.length && !coverageTotal ? "This career has no listed skill requirements." : "Record your skills to get a meaningful comparison."}</p>}
              <p>Skills you have not recorded may still be skills you can use. Update your profile and refresh recommendations to reflect changes.</p>
            </div>
          </section>

          <div className="cc-grid two">
            <section className="cc-card">
              <h2>Included in the match</h2>
              {matched.length > 0 ? <SkillList skills={matched} /> : <p>No recorded skills matched this recommendation.</p>}
            </section>
            <section className="cc-card">
              <h2>Required skills not recorded</h2>
              {unrecorded.length > 0 ? <SkillList skills={unrecorded} query={selectedQuery} /> : <p>{coverageTotal > 0 ? "All skills used in this comparison were recorded." : "No skill comparison is available for this recommendation."}</p>}
            </section>
            {required.length > 0 && (
              <section className="cc-card">
                <h2>Career skill requirements</h2>
                <SkillList skills={required} query={selectedQuery} />
              </section>
            )}
          </div>
        </>
      )}
    </StudentLayout>
  );
}
