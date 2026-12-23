import { fullLayout, place } from "./layout.mjs";

function route(a, b) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const point = (x, y) => ({ x, y, original: { x, y } });
  if (!dx && !dy)
    return [
      point(a.x + 80, a.y + 40),
      { x: a.x + 140, y: a.y + 40 },
      { x: a.x + 140, y: a.y - 60 },
      { x: a.x + 40, y: a.y - 60 },
      point(a.x + 40, a.y),
    ];
  const scale = 40 / Math.max(Math.abs(dx), Math.abs(dy));
  const end = (p, sign) =>
    point(
      p.x + 40 + Math.round(sign * dx * scale),
      p.y + 40 + Math.round(sign * dy * scale),
    );
  return [end(a, 1), end(b, -1)];
}

export async function refreshLayout(objects, previous, links) {
  const pins = new Set();
  if (!previous) return { objects: await fullLayout(objects), pins };
  const nodes = new Set(objects.filter((o) => !o.source).map((o) => o.id));
  const anchors = [],
    ids = new Map(),
    routes = new Map();
  for (const o of previous.objects) {
    if (o.source) continue;
    const id = links.get(o.id);
    if (!nodes.has(id)) continue;
    ids.set(o.id, id);
    anchors.push({ id, x: o.x, y: o.y });
    if (previous.pins.has(o.id)) pins.add(id);
  }
  if (pins.size !== previous.pins.size)
    throw Error(
      "Cannot match a pinned node. Undo the source change or unpin it before refreshing.",
    );
  if (!anchors.length) return { objects: await fullLayout(objects), pins };
  for (const edge of previous.objects) {
    if (!edge.source || !edge.waypoints) continue;
    const id = links.get(edge.id);
    if (!id) continue;
    routes.set(id, {
      source: ids.get(edge.source),
      target: ids.get(edge.target),
      points: edge.waypoints,
    });
  }
  const positions = await place(objects, anchors);
  const updated = objects.map((o) => {
    if (!o.source) return { ...o, ...positions.get(o.id) };
    const old = routes.get(o.id);
    const waypoints =
      old?.source === o.source && old.target === o.target
        ? old.points
        : route(positions.get(o.source), positions.get(o.target));
    return { ...o, waypoints };
  });
  return { objects: updated, pins };
}
