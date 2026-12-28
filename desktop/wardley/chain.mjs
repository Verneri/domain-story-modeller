import { sample } from "./sample.mjs";
export let { chain, excerpts, fixture, names } = sample;
export function configure(data) {
  if (data === null) return;
  const { views, version } = data.chain;
  if (
    version !== "wardley-chain-draft-v0" ||
    !data.fixture ||
    views.length !== 2 ||
    views[0].id === views[1].id ||
    data.names.length !== 2
  )
    throw Error("Invalid comparison source");
  for (const v of views) {
    const ids = new Set(v.nodes.map((n) => n.id));
    if (
      !ids.has(v.anchorNeed) ||
      !v.dependencies.every((d) => ids.has(d.from) && ids.has(d.to))
    )
      throw Error("Unresolved comparison references");
    if (
      new Set([...v.nodes, ...v.dependencies].map((n) => n.id)).size !==
      v.nodes.length + v.dependencies.length
    )
      throw Error("Duplicate comparison ID");
    for (const n of v.nodes)
      if (typeof n.label !== "string" || /[\r\n]/.test(n.label))
        throw Error("Invalid OWM label");
  }
  ({ chain, excerpts, fixture, names } = data);
}
export const choices = ["unassessed", "enabling", "necessary", "excluded"];

export function evidence(ref) {
  const key = ref.subject ?? ref.heading ?? ref.jsonPointer;
  return {
    ...chain.sources[ref.source],
    ...excerpts[ref.source + ":" + key],
    key,
  };
}

export function initial() {
  return chain.views.flatMap((v) => [
    ...v.nodes.map((n) => ({ view: v.id, id: n.id, position: [null, null] })),
    ...v.dependencies.map((d) => ({
      view: v.id,
      id: d.id,
      necessity: "unassessed",
    })),
  ]);
}
export function find(rows, view, id) {
  const row = rows.find((x) => x.view === view.id && x.id === id);
  if (!row) throw Error("Unknown view or candidate");
  return row;
}
export function patch(rows, changes) {
  if (!Array.isArray(changes) || changes.length < 1 || changes.length > 50)
    throw Error("Expected 1–50 assessments");
  const next = structuredClone(rows);
  const seen = new Set();
  for (const change of changes) {
    if (!change || Object.keys(change).length !== 3)
      throw Error("Invalid assessment");
    const row = find(next, { id: change.view }, change.id);
    if (seen.has(row)) throw Error("Duplicate assessment");
    seen.add(row);
    if (row.position) {
      const p = change.position;
      if (
        !Array.isArray(p) ||
        p.length !== 2 ||
        !p.every((n) => n === null || (Number.isFinite(n) && n >= 0 && n <= 1))
      )
        throw Error("Use 0–1 or leave the axis blank");
      row.position = [...p];
    } else {
      if (!choices.includes(change.necessity))
        throw Error("Invalid dependency assessment");
      row.necessity = change.necessity;
    }
  }
  return next;
}
export function serialize(rows) {
  return (
    JSON.stringify({ version: 1, fixture, assessments: rows }, null, 2) + "\n"
  );
}
export function restore(text) {
  const data = JSON.parse(text);
  const rows = initial();
  if (
    data?.version !== 1 ||
    data.fixture !== fixture ||
    data.assessments?.length !== rows.length
  )
    throw Error("Expected a complete assessment for this A/B source revision");
  return patch(rows, data.assessments);
}
export function projection(rows, view) {
  const lines = [
    "title " + names[chain.views.indexOf(view)],
    "// ESDM-LinkML " + fixture,
    "// " + view.id,
  ];
  const placed = new Map(),
    links = [];
  for (const n of view.nodes) {
    const p = find(rows, view, n.id).position;
    if (p.includes(null)) continue;
    placed.set(n.id, n.label);
    lines.push(
      "// " + n.id,
      (n.id === view.anchorNeed ? "anchor " : "component ") +
        n.label +
        " [" +
        p.join(", ") +
        "]",
    );
  }
  for (const d of view.dependencies) {
    const necessity = find(rows, view, d.id).necessity;
    if (necessity === "excluded" || !placed.has(d.from) || !placed.has(d.to))
      continue;
    links.push(d.id);
    lines.push(
      "// " + d.id + " · " + necessity,
      placed.get(d.from) + " -> " + placed.get(d.to),
    );
  }
  return {
    owm: lines.join("\n") + "\n",
    placed,
    links,
    anchored: placed.has(view.anchorNeed),
  };
}
