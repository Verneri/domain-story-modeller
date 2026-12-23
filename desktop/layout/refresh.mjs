import { fullLayout, place } from "./layout.mjs";

// Occurrence IDs include a source index. Remap them before comparing IDs,
// otherwise inserting a sentence could transfer a pin to another occurrence.
function matchSentences(before, after) {
  const matches = new Map(),
    used = new Set();
  function unique(items, key, skip) {
    const index = new Map();
    items.forEach((s, i) => {
      if (skip.has(i)) return;
      const k = JSON.stringify(key(s));
      index.set(k, index.has(k) ? null : i);
    });
    return index;
  }
  for (const key of [
    (s) => s,
    (s) => [s.sequenceNumber, s.edges.map((e) => [e.from, e.to])],
    (s) => s.edges,
    (s) => s.sequenceNumber,
  ]) {
    const old = unique(before, key, matches);
    const next = unique(after, key, used);
    for (const [k, i] of old) {
      const j = next.get(k);
      if (i != null && j != null) {
        matches.set(i, j);
        used.add(j);
      }
    }
  }
  return matches;
}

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

export async function refreshLayout(objects, source, previous) {
  const pins = new Set();
  if (!previous) return { objects: await fullLayout(objects), pins };
  const mapping = matchSentences(previous.source.sentences, source.sentences);
  const nodes = new Set(objects.filter((o) => !o.source).map((o) => o.id));
  const anchors = [],
    ids = new Map(),
    routes = new Map();
  for (const o of previous.objects) {
    if (o.source) continue;
    const id = o.id.replace(
      /_workObject_(\d+)_/,
      (_, i) => "_workObject_" + mapping.get(Number(i)) + "_",
    );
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
    if (!edge.source) continue;
    const id = edge.id.replace(
      /_(\d+)_(\d+)$/,
      (_, i, j) => "_" + mapping.get(Number(i)) + "_" + j,
    );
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
