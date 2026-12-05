import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FaArrowDown, FaCodeBranch, FaCompass, FaGraduationCap, FaMinus, FaPlus } from "react-icons/fa";
import CareerSaveButton, { ShortlistNotice } from "./CareerSaveButton";
import PathwayDetails, { PathwayEvidence, PathwayList, PathwaySources } from "./PathwayDetails";
import useCareerShortlist from "../hooks/useCareerShortlist";
import {
  outlineRows, readPathwayExploration, searchPathwayRoutes, selectPathwayRoutes, writePathwayExploration,
} from "../data/pathwayExplorer.mjs";

const clearFilters = { text: "", type: "", field: "", stage: "" };
const zoomLevels = [0.9, 1, 1.14];
const planId = (route) => route.plan.id;
const stageFor = (route) => route.root?.children[0]?.node || route.root?.node;

function RouteCards({ heading, routes, shortlist, selectedId, compare, onExplore, onCompare }) {
  if (!routes.length) return null;
  return <section className="pw-overview" aria-label={heading}>
    <h3>{heading}</h3>
    <div className="pw-route-grid">{routes.map(({ route, entry }) => {
      const { plan, option, type } = route;
      const stage = stageFor(route);
      const comparisonSelected = compare.some(({ id, key }) => id === plan.id && !key);
      return <article className={`pw-route-card${selectedId === plan.id ? " pw-route-active" : ""}`} key={plan.id}>
        <div className="pw-route-meta">
          <span className={`pw-badge ${type}`}>{option ? "Additional preparation" : route.rank === 0 ? "Recommended" : "Profile match"}</span>
          <span>{stage?.stage || plan.route_type}</span>
        </div>
        <h4>{route.title}</h4>
        <p>{option?.description || plan.description}</p>
        {entry?.parent && entry.node.id !== stage?.id && <p className="pw-result-stage">Matching stage · {entry.node.title}</p>}
        {route.root?.node.detail && <p className="pw-first-step"><strong>Next step</strong> {route.root.node.detail}</p>}
        <PathwayEvidence route={route} />
        {(stage?.subjects?.length > 0 || stage?.requirements?.length > 0 || stage?.sources?.length > 0) && <details className="pw-evidence">
          <summary>Subjects, skills, and qualifications</summary>
          <PathwayList title="Subjects" values={stage.subjects} />
          <PathwayList title="Skills to practise" values={stage.skills} />
          <PathwayList title="Entry requirements to verify" values={stage.requirements} />
          <PathwayList title="Possible next qualifications" values={route.root?.children[0]?.children.map((child) => child.node.title)} />
          <PathwayList title="Possible career outcomes" values={outcomesFor(route)} />
          <PathwaySources sources={stage.sources} title={stage.title} />
        </details>}
        <div className="pw-route-actions">
          {entry && <button type="button" className="cc-btn" onClick={() => onExplore(route, entry)}
            aria-label={`Explore ${route.title}`}>Explore</button>}
          <CareerSaveButton id={plan.id} item={plan} title={plan.title} shortlist={shortlist} pathway={plan.kind !== "occupation"} />
          <button type="button" className="cc-btn secondary pw-compare-toggle" onClick={() => onCompare(plan.id)}
            aria-pressed={comparisonSelected} aria-label={`Compare ${route.title}`}
            disabled={!comparisonSelected && compare.length === 2}>{comparisonSelected ? "Selected" : "Compare"}</button>
        </div>
      </article>;
    })}</div>
  </section>;
}

function outcomesFor(route, entry = route.root) {
  if (!entry) return [];
  return [...new Set([...(entry.node.outcomes || []), ...entry.children.flatMap((child) => outcomesFor(route, child))])];
}

function PathwayComparison({ choices, headingRef, onClear }) {
  if (!choices.length) return null;
  return <section className="pw-comparison" aria-labelledby="pathway-compare-title">
    <header className="pw-section-heading">
      <div><h3 id="pathway-compare-title" ref={headingRef} tabIndex={-1}>Compare pathways</h3>
        <p>{choices.length === 1 ? "Select a second route or stage to compare education and preparation." : "Review requirements and possible progression side by side."}</p></div>
      <button type="button" className="cc-btn secondary" onClick={onClear}>Clear comparison</button>
    </header>
    {choices.length === 2 && <div className="pw-compare-grid">{choices.map(({ route, entry }) => {
      const stage = entry?.node || stageFor(route);
      const nextOptions = (entry || route.root?.children[0])?.children.map(({ node }) => node.title);
      return <article className="pw-comparison-card" key={`${planId(route)}:${entry?.key || ""}`}>
        <p className={`pw-badge ${route.type}`}>{route.type === "recommended" ? "Profile match" : "Additional preparation"}</p>
        <h4>{entry?.node.title || route.title}</h4>
        {entry && <p>{route.title}</p>}
        {stage?.stage && <p>{stage.stage}</p>}
        <PathwayList title="Academic requirements" values={[...(stage?.requirements || []), ...(route.option?.requirements || [])]} empty="Confirm requirements with the institution or provider." />
        <PathwayList title="Subjects" values={stage?.subjects} empty="No subjects listed." />
        <PathwayList title="Relevant skills" values={stage?.related_skills || stage?.skills} empty="No skills listed for this stage." />
        <PathwayList title="Further qualifications and specializations" values={nextOptions} empty="No further qualification is listed in this route." />
        <PathwayList title="Possible career outcomes" values={outcomesFor(route, entry)} empty="No career outcomes are listed for this selection." />
        <PathwaySources sources={stage?.sources} title={stage?.title || route.title} />
      </article>;
    })}</div>}
  </section>;
}

function PathwayMap({ route, entry, currentEducation, mapRef, detailsRef, detailOpen, toggleDetails, onSelect, stageComparison }) {
  const [collapsed, setCollapsed] = useState("");
  const [zoom, setZoom] = useState(1);
  const childrenOpen = collapsed !== entry.key && entry.children.length > 0;
  const rows = outlineRows(entry, childrenOpen);
  const activeRoute = route.type === "recommended" ? "Profile match" : "Additional preparation";
  return <div className="pw-map" aria-label="Interactive pathway map">
    <header className="pw-map-header">
      <div><p className={`pw-badge ${route.type}`}>{activeRoute}</p><h4 tabIndex={-1} ref={mapRef}>{route.title}</h4></div>
      <div className="pw-zoom" role="group" aria-label="Pathway map zoom">
        <button type="button" aria-label="Zoom out" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}><FaMinus aria-hidden="true" /></button>
        <span aria-live="polite">{Math.round(zoomLevels[zoom] * 100)}%</span>
        <button type="button" aria-label="Zoom in" disabled={zoom === zoomLevels.length - 1} onClick={() => setZoom(zoom + 1)}><FaPlus aria-hidden="true" /></button>
      </div>
    </header>
    <div className="pw-map-rows" style={{ "--pathway-zoom": zoomLevels[zoom] }}>
      {rows.map(({ options, parent, connected }) => (
        <div className="pw-map-row" key={parent?.key || "start"}>
          {parent && <div className="pw-connector">
            <FaArrowDown aria-hidden="true" /><span>{options.length > 1 ? `${options.length} routes from this stage` : "Next stage"}</span>
          </div>}
          <ul className="pw-node-options" aria-label={parent ? `From ${parent.node.title}` : "Starting education"}>
            {options.map((candidate) => {
              const { node, key } = candidate;
              const isCurrentEducation = !candidate.parent;
              const selected = entry.key === key;
              return <li key={key} className={key === connected ? "pw-connected-node" : ""}>
                <button type="button" className="pw-node" aria-pressed={selected} aria-controls={detailOpen ? "pathway-node-detail" : undefined}
                  onClick={() => {
                    setCollapsed("");
                    onSelect(route, candidate, { focus: window.matchMedia("(max-width: 760px)").matches ? "details" : null });
                  }}>
                  <span className="pw-node-stage">
                    {isCurrentEducation ? <FaGraduationCap aria-hidden="true" /> : selected ? <FaCompass aria-hidden="true" /> : <FaCodeBranch aria-hidden="true" />}
                    {isCurrentEducation ? "Current education" : node.stage}
                  </span>
                  <strong>{isCurrentEducation ? currentEducation || node.stage || node.title : node.title}</strong>
                  {isCurrentEducation ? <small>{node.stage}</small> : node.detail && <small>{node.detail}</small>}
                </button>
              </li>;
            })}
          </ul>
        </div>
      ))}
    </div>
    <div className="pw-map-controls">
      <button className="cc-btn secondary" type="button" disabled={!entry.parent} onClick={() => onSelect(route, entry.parent)}>Previous stage</button>
      <button className="cc-btn secondary" type="button" disabled={!entry.children.length}
        onClick={() => { setCollapsed(""); onSelect(route, entry.children[0]); }}>Next stage</button>
      {entry.children.length > 0 && <button className="cc-btn secondary" type="button" aria-expanded={childrenOpen}
        onClick={() => setCollapsed(childrenOpen ? entry.key : "")}>{childrenOpen ? "Hide next branches" : "Show next branches"}</button>}
      <button className="cc-btn secondary" type="button" onClick={() => { setCollapsed(""); setZoom(1); onSelect(route, route.root); }}>Reset to current education</button>
      <button className="cc-btn secondary" type="button" onClick={() => {
        if (!detailOpen) toggleDetails(true);
        requestAnimationFrame(() => detailsRef.current?.focus());
      }}>View stage details</button>
      {entry.parent && stageComparison && <button className="cc-btn secondary pw-compare-toggle" type="button"
        aria-pressed={stageComparison.selected} disabled={stageComparison.disabled} onClick={stageComparison.toggle}>
        Compare this stage
      </button>}
    </div>
  </div>;
}

export default function PathwayExplorer({ data, scope, qualification, initialPath, initialStage, initialBranch, roadmapView }) {
  const routes = useMemo(() => selectPathwayRoutes(data), [data]);
  const recommended = routes.find((route) => route.type === "recommended");
  const [savedExploration] = useState(() => readPathwayExploration(scope));
  const [selection, setSelection] = useState(() => {
    if (!initialPath) return savedExploration.location;
    const route = routes.find((option) => planId(option) === initialPath);
    const entry = route?.nodes.get(initialBranch) || [...(route?.nodes.values() || [])].find(({ node }) => node.id === initialStage);
    return { id: initialPath, key: entry?.key };
  });
  const [recent, setRecent] = useState(() => Array.isArray(savedExploration.recent) ? savedExploration.recent.slice(0, 4) : []);
  const [filters, setFilters] = useState(clearFilters);
  const [compare, setCompare] = useState([]);
  const [detailOpen, setDetailOpen] = useState(true);
  const mapRef = useRef(null);
  const detailsRef = useRef(null);
  const compareRef = useRef(null);
  const route = routes.find((item) => planId(item) === selection?.id) || recommended || routes[0];
  const entry = route.nodes.get(selection?.key) || route.root;
  const activeId = planId(route);
  const activeKey = entry?.key;
  const shortlist = useCareerShortlist("discovery");
  const visible = searchPathwayRoutes(routes, filters);
  const stages = [...new Set(routes.flatMap((option) => [...option.nodes.values()].map(({ node }) => node.stage)).filter(Boolean))];
  const fields = [...new Set(routes.map((option) => option.plan.field).filter(Boolean))];
  const compared = compare.flatMap(({ id, key }) => {
    const target = routes.find((option) => planId(option) === id);
    const node = target?.nodes.get(key);
    return target && (!key || node) ? [{ route: target, entry: node }] : [];
  });
  const stageSelected = compare.some(({ id, key }) => id === activeId && key === activeKey);

  useEffect(() => {
    writePathwayExploration(scope, { id: activeId, key: activeKey }, recent);
  }, [scope, activeId, activeKey, recent]);

  function openPathway(target, node, { focus } = {}) {
    if (!node) return;
    const location = { id: planId(target), key: node.key };
    setSelection(location);
    setRecent((items) => [location, ...items.filter((item) => item?.id !== location.id || item?.key !== location.key)].slice(0, 4));
    setDetailOpen(true);
    if (focus) requestAnimationFrame(() => (focus === "details" ? detailsRef.current : mapRef.current)?.focus());
  }

  function compareRoute(id, key = "") {
    const matches = (item) => item.id === id && item.key === key;
    const next = compare.some(matches) ? compare.filter((item) => !matches(item)) : [...compare, { id, key }].slice(0, 2);
    setCompare(next);
    if (next.length === 2) requestAnimationFrame(() => compareRef.current?.focus());
  }

  const reopenable = recent.flatMap((location) => {
    const target = routes.find((item) => planId(item) === location?.id);
    const node = target?.nodes.get(location?.key);
    return node ? [{ target, node }] : [];
  });

  return (
    <>
      <ShortlistNotice shortlist={shortlist} label="Saved pathways" />
      {initialPath && !routes.some((item) => planId(item) === initialPath) && (
        <p className="pw-status" role="status">That saved route is outside the current recommendations. Use Career Discovery to look for it in the catalog.</p>
      )}
      <section id="pathway-explorer" className="pw-explorer" aria-labelledby="pathway-explorer-title">
        <header className="pw-section-heading">
          <div><h3 id="pathway-explorer-title">Explore Your Future Pathways</h3>
            <p>See how your current education can connect to future qualifications, specializations and career opportunities. Explore different routes and discover the steps between where you are today and where you want to go.</p>
          </div>
          <div className="cc-actions">
            {recommended?.root && <button className="cc-btn secondary" type="button"
              onClick={() => openPathway(recommended, recommended.root, { focus: "map" })}>Return to recommended route</button>}
            <Link className="cc-btn secondary" to="/saved-careers">Saved pathways</Link>
          </div>
        </header>
        <label className="pw-route-select">Pathway on the map
          <select value={activeId} onChange={(event) => {
            const target = routes.find((item) => planId(item) === event.target.value);
            if (target) openPathway(target, target.root);
          }}>
            {routes.map((option) => <option key={planId(option)} value={planId(option)}>
              {option.title}{option.type === "alternative" ? " · Additional preparation" : ""}
            </option>)}
          </select>
        </label>
        {roadmapView && <PathwayEvidence route={route} />}
        {entry ? <>
          <ul className="pw-legend" aria-label="Pathway map legend">
            <li><FaGraduationCap aria-hidden="true" /> Current education</li>
            <li><FaCompass aria-hidden="true" /> Open stage</li>
            <li><FaCodeBranch aria-hidden="true" /> Connected option</li>
          </ul>
          <div className={`pw-workspace${detailOpen ? " has-details" : ""}`}>
            <PathwayMap key={activeId} route={route} entry={entry} currentEducation={qualification}
              mapRef={mapRef} detailsRef={detailsRef} detailOpen={detailOpen} toggleDetails={setDetailOpen} onSelect={openPathway}
              stageComparison={!roadmapView ? {
                selected: stageSelected, disabled: !stageSelected && compare.length === 2,
                toggle: () => compareRoute(activeId, activeKey),
              } : null} />
            {detailOpen && <PathwayDetails route={route} entry={entry} roadmapView={roadmapView} headingRef={detailsRef}
              onClose={() => { setDetailOpen(false); mapRef.current?.focus(); }} />}
          </div>
        </> : <p className="pw-status">Stages are unavailable for this route. Explore related options in Career Discovery.</p>}
        {reopenable.length > 0 && <nav className="pw-recent" aria-label="Recently explored pathways">
          <h4>Recently explored</h4>
          {reopenable.map(({ target, node }) => <button className="cc-btn secondary" type="button" key={`${planId(target)}:${node.key}`}
            onClick={() => openPathway(target, node, { focus: "map" })}>{target.title} · {node.node.title}</button>)}
        </nav>}
      </section>
      {!roadmapView && <>
        <div className="pw-search" role="search" aria-label="Filter pathways">
          <label>Search pathways or careers<input type="search" value={filters.text} placeholder="Qualification, subject, or career"
            onChange={(event) => setFilters({ ...filters, text: event.target.value })} /></label>
          <label>Route type<select value={filters.type} onChange={(event) => setFilters({ ...filters, type: event.target.value })}>
            <option value="">All routes</option><option value="recommended">Profile matches</option><option value="alternative">Additional preparation</option>
          </select></label>
          <label>Field<select value={filters.field} onChange={(event) => setFilters({ ...filters, field: event.target.value })}>
            <option value="">All fields</option>{fields.map((field) => <option key={field}>{field}</option>)}
          </select></label>
          <label>Education stage<select value={filters.stage} onChange={(event) => setFilters({ ...filters, stage: event.target.value })}>
            <option value="">All stages</option>{stages.map((stage) => <option key={stage}>{stage}</option>)}
          </select></label>
          {Object.values(filters).some(Boolean) && <button className="cc-btn secondary" type="button" onClick={() => setFilters(clearFilters)}>Clear pathway filters</button>}
        </div>
        {!visible.length && <p className="pw-status" role="status">No pathways match these filters. Change your search or clear the filters.</p>}
        <RouteCards heading="Recommended Study & Career Paths" routes={visible.filter(({ route: item }) => item.type === "recommended")}
          shortlist={shortlist} selectedId={activeId} compare={compare} onCompare={compareRoute} onExplore={(target, node) => openPathway(target, node, { focus: "map" })} />
        <RouteCards heading="Explore Alternative Paths" routes={visible.filter(({ route: item }) => item.type === "alternative")}
          shortlist={shortlist} selectedId={activeId} compare={compare} onCompare={compareRoute} onExplore={(target, node) => openPathway(target, node, { focus: "map" })} />
        <PathwayComparison choices={compared} headingRef={compareRef} onClear={() => setCompare([])} />
      </>}
    </>
  );
}
