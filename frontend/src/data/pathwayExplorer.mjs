export function pathwayOutline(stages = []) {
  const nodes = new Map();

  function attach(node, parent, following = []) {
    const key = parent ? `${parent.key}/${node.id}` : node.id;
    const entry = { node, key, parent, children: [] };
    nodes.set(key, entry);
    const [next, ...rest] = following;
    if (next) entry.children.push(attach(next, entry, rest));
    entry.children.push(...(node.branches || []).map((child) => attach(child, entry)));
    return entry;
  }

  const [first, ...rest] = stages;
  return { root: first?.id ? attach(first, null, rest) : null, nodes };
}

export function outlineRows(entry, showChildren) {
  const rows = [];
  if (showChildren && entry.children.length) rows.unshift({ options: entry.children, parent: entry });
  for (let node = entry; node; node = node.parent) {
    rows.unshift({ options: node.parent?.children || [node], parent: node.parent, connected: node.key });
  }
  return rows;
}

export function selectPathwayRoutes(data) {
  const recommended = (data.primary_paths || []).map((plan, rank) => ({ plan, title: plan.title, type: "recommended", rank }));
  const alternatives = (data.alternatives || []).filter((option) => option.plan)
    .map((option) => ({ plan: option.plan, title: option.title || option.plan.title, type: "alternative", option }));
  return [...recommended, ...alternatives].map((route) => ({
    ...route, ...pathwayOutline(route.plan.stages),
  }));
}

export function searchPathwayRoutes(routes, { text, type, field, stage }) {
  const terms = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return routes.flatMap((route) => {
    if ((type && type !== route.type) || (field && field !== route.plan.field)) return [];
    if (!terms.length && !stage) return [{ route, entry: route.root }];
    const planText = [route.title, route.plan.title, route.plan.field, route.plan.route_type].filter(Boolean).join(" ");
    const entries = [...route.nodes.values()].filter(({ node }) => {
      if (stage && node.stage !== stage) return false;
      const content = [planText, node.title, node.stage, node.detail, ...(node.subjects || []),
        ...(node.related_skills || node.skills || []), ...(node.outcomes || []), ...(node.requirements || [])]
        .filter(Boolean).join(" ").toLowerCase();
      return terms.every((term) => content.includes(term));
    });
    const titleMatch = terms.length && entries.find(({ node }) => terms.every((term) => node.title.toLowerCase().includes(term)));
    return entries.length ? [{ route, entry: titleMatch || entries.find(({ parent }) => parent) || entries[0] }] : [];
  });
}

const storageKey = (scope) => `careerCompassPathwayExplorer:${encodeURIComponent(scope)}`;

export function readPathwayExploration(scope) {
  if (!scope) return {};
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(scope)));
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

export function writePathwayExploration(scope, location, recent) {
  if (!scope) return;
  try {
    localStorage.setItem(storageKey(scope), JSON.stringify({ location, recent }));
  } catch {
    // The selected branch remains available in this view.
  }
}
