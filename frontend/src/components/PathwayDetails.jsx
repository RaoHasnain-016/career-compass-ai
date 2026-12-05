import { Link } from "react-router-dom";
import { FaArrowUpRightFromSquare } from "react-icons/fa6";
import { resourcesPath, webResourceUrl } from "../services/learningLinks";

export function PathwayList({ title, values = [], empty }) {
  const items = [...new Set(values.filter(Boolean))];
  if (!items.length && !empty) return null;
  return <div className="pw-facts">
    <h5>{title}</h5>
    {items.length ? <ul>{items.map((value) => <li key={value}>{value}</li>)}</ul> : <p>{empty}</p>}
  </div>;
}

export function PathwaySources({ sources = [], title }) {
  const links = sources.flatMap((source) => {
    const url = webResourceUrl(source.url);
    return url ? [{ ...source, url }] : [];
  });
  return <div className="pw-sources">
    <h5>Official sources</h5>
    {links.length ? <ul>{links.map(({ title: sourceTitle, url, scope }) => <li key={url}>
      <a href={url} target="_blank" rel="noreferrer">{sourceTitle} <FaArrowUpRightFromSquare aria-hidden="true" /></a>
      <p>{scope || `Reference for ${title}`}</p>
    </li>)}</ul> : <p>No official source is linked for this stage. Confirm requirements with the relevant institution or regulator.</p>}
  </div>;
}

const evidenceNames = { subject: "Subjects", interest: "Interests", skill: "Existing skills", direction: "Career direction", related: "Related profile topics" };

export function PathwayEvidence({ route }) {
  const { plan, option } = route;
  const evidence = (plan.evidence || []).reduce((groups, { type, value, matched_term: term }) => {
    (groups[type] ??= []).push(term && term.toLowerCase() !== value.toLowerCase() ? `${value} → ${term}` : value);
    return groups;
  }, {});
  return <details className="pw-evidence">
    <summary>{option ? "Why this alternative is available" : "Why this route was recommended"}</summary>
    {option?.description && <p>{option.description}</p>}
    {plan.why?.map((reason) => <p key={reason}>{reason}</p>)}
    {Object.entries(evidenceNames).map(([key, title]) => <PathwayList key={key} title={title} values={evidence[key]} />)}
    <PathwayList title="Additional preparation" values={option?.requirements} />
    {!option && !plan.why?.length && !plan.evidence?.length && <p>This route is listed for your current education stage. Check the qualifications and requirements below.</p>}
  </details>;
}

export default function PathwayDetails({ route, entry, onClose, roadmapView, headingRef }) {
  const { plan } = route;
  const { node } = entry;
  const resourceQuery = { pathwayId: plan.id, stageId: node.id };
  const roadmapQuery = new URLSearchParams({ ...resourceQuery, branch: entry.key });
  const availableSkills = node.related_skills || node.skills || [];
  const nextSkill = node.skills?.[0] || availableSkills[0];
  const gatherOutcomes = entry.children.map((child) => child.node.title);
  const initial = !entry.parent;
  const discovery = new URLSearchParams({ view: "matches", query: plan.title });

  return (
    <aside className="pw-detail" id="pathway-node-detail" aria-labelledby="pathway-node-title">
      <header className="pw-detail-heading">
        <div><p>{initial ? "Current education" : node.stage}</p><h4 id="pathway-node-title" ref={headingRef} tabIndex={-1}>{node.title}</h4></div>
        <button className="cc-btn secondary" type="button" onClick={onClose}>Close details</button>
      </header>
      <p className="pw-detail-intro">{node.detail || "No further description is recorded for this stage."}</p>
      {!initial && <PathwayList title="Entry requirements to verify" values={node.requirements}
        empty="Entry requirements vary. Confirm details with the provider." />}
      {initial && <PathwayList title="Preparation and next steps" values={node.requirements} />}
      <PathwayList title="Relevant subjects" values={node.subjects} />
      <PathwayList title="Relevant skills in your profile" values={node.recorded_skills} />
      <PathwayList title="Skills to practise" values={node.skills} />
      <PathwayList title="Next qualifications and options" values={gatherOutcomes} />
      <PathwayList title="Possible career outcomes" values={node.outcomes} />
      <PathwaySources sources={node.sources} title={node.title} />
      <div className="pw-detail-actions">
        <Link className="cc-btn" to={resourcesPath(resourceQuery)}>Stage resources</Link>
        {node.resource_topics?.length > 0 && <Link className="cc-btn secondary" to={`/skill-gap?${roadmapQuery}`}>View skill gap</Link>}
        {nextSkill && <Link className="cc-btn secondary" to={`/learning?${new URLSearchParams({ skill: nextSkill })}`}>Browse learning</Link>}
        {!roadmapView && <Link className="cc-btn secondary" to={`/roadmap?${roadmapQuery}`}>Open study roadmap</Link>}
        <Link className="cc-btn secondary" to={`/career-discovery?${discovery}`}>Explore related careers</Link>
        <Link className="cc-btn secondary" to="/chatbot" state={{
          prompt: `Help me plan practical next steps for ${node.title} on the ${plan.title} pathway.`,
        }}>Ask AI about this stage</Link>
      </div>
    </aside>
  );
}
