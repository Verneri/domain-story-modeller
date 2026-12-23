const grid = 40;
const snap = (n) => grid * Math.round(n / grid);
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const valid = (n) => Number.isFinite(n?.x) && Number.isFinite(n?.y);

function prepare(objects) {
  const elements = objects.filter((o) => o.id);
  if (new Set(elements.map((o) => o.id)).size !== elements.length)
    throw Error("Duplicate ID");
  const nodes = elements.filter((o) => !o.source).sort(byId);
  const links = elements
    .filter((o) => o.source)
    .sort(
      (a, b) => (a.number ?? Infinity) - (b.number ?? Infinity) || byId(a, b),
    );
  const neighbors = new Map(nodes.map((n) => [n.id, []]));
  for (const n of nodes) {
    if (!/^domainStory:(actor|workObject)/.test(n.type))
      throw Error("Unsupported shape: " + n.type);
  }
  for (const { source, target } of links) {
    if (!neighbors.has(source) || !neighbors.has(target))
      throw Error("Unknown endpoint");
    neighbors.get(source).push(target);
    neighbors.get(target).push(source);
  }
  return { nodes, links, neighbors };
}

async function solve(nodes, links) {
  const { default: ELK } = await import("elkjs/lib/elk.bundled.js");
  return new ELK().layout({
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.randomSeed": "42",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.spacing.nodeNode": "240",
      "elk.layered.spacing.nodeNodeBetweenLayers": "240",
      "elk.padding": "[top=160,left=160,bottom=160,right=160]",
    },
    children: nodes.map(({ id }) => ({ id, width: 80, height: 80 })),
    edges: links.map(({ id, source, target }) => ({
      id,
      sources: [source],
      targets: [target],
    })),
  });
}

// For a full layout, ELK can produce both the coordinates and the entire route.
// Round floating-point noise consistently across terminals and bends.
const point = ({ x, y }) => ({ x: Math.round(x), y: Math.round(y) });
export async function fullLayout(objects) {
  const { nodes, links } = prepare(objects);
  const graph = await solve(nodes, links);
  const updates = new Map(graph.children.map((n) => [n.id, point(n)]));
  for (const edge of graph.edges) {
    if (edge.sections?.length !== 1)
      throw Error("Unsupported route: " + edge.id);
    const { startPoint, endPoint, bendPoints = [] } = edge.sections[0];
    const endpoint = (p) => ({ ...point(p), original: point(p) });
    updates.set(edge.id, {
      waypoints: [
        endpoint(startPoint),
        ...bendPoints.map(point),
        endpoint(endPoint),
      ],
    });
  }
  return objects.map((o) => ({ ...o, ...updates.get(o.id) }));
}

export async function place(objects, previous = []) {
  const { nodes, links, neighbors } = prepare(objects);
  const anchors = new Map(previous.filter(valid).map((n) => [n.id, n]));
  const placed = new Map();
  for (const { id } of nodes) {
    const old = anchors.get(id);
    if (old) placed.set(id, { x: old.x, y: old.y });
  }
  if (placed.size === nodes.length) return placed;

  const graph = await solve(nodes, links);
  const ideal = new Map(
    graph.children.map(({ id, x, y }) => [id, { x: snap(x), y: snap(y) }]),
  );
  if (!placed.size) return ideal;

  // Anchor the new part to a placed neighbor using the ELK direction.
  // Search expanding grid rings without snapping or shifting existing shapes.
  const pending = nodes.map((n) => n.id).filter((id) => !placed.has(id));
  while (pending.length) {
    const known = (id) => neighbors.get(id).find((n) => placed.has(n));
    const i = pending.findIndex((id) => known(id) !== undefined);
    const [id] = pending.splice(Math.max(0, i), 1);
    const anchor = known(id);
    let { x, y } = ideal.get(id);
    if (anchor) {
      const dx = x - ideal.get(anchor).x,
        dy = y - ideal.get(anchor).y;
      const scale = 320 / Math.max(1, Math.abs(dx), Math.abs(dy));
      x = snap(placed.get(anchor).x + dx * scale);
      y = snap(placed.get(anchor).y + dy * scale);
    }
    placed.set(id, nearestFree(Math.max(x, 160), Math.max(y, 160), placed));
  }
  return placed;
}

function nearestFree(x, y, placed) {
  for (let r = 0; ; r += grid) {
    for (let dx = -r; dx <= r; dx += grid) {
      for (let dy = -r; dy <= r; dy += grid) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const a = x + dx,
          b = y + dy;
        if (a < 160 || b < 160) continue;
        if (
          [...placed.values()].every(
            (p) => Math.abs(p.x - a) >= 320 || Math.abs(p.y - b) >= 320,
          )
        )
          return { x: a, y: b };
      }
    }
  }
}
