import { reconcile, updateIndex } from "./identity.mjs";
import { fullLayout, place } from "./layout.mjs";

const point = (p) =>
  Number.isFinite(p?.x) &&
  Number.isFinite(p?.y) &&
  Math.abs(p.x) <= 1e7 &&
  Math.abs(p.y) <= 1e7;
const xy = ({ x, y }) => ({ x, y });
function route(points) {
  if (!Array.isArray(points) || points.length < 2 || !points.every(point))
    throw Error("Invalid layout route");
  return points.map((p) =>
    point(p.original) ? { ...xy(p), original: xy(p.original) } : xy(p),
  );
}

export function capture(objects, pins, identity) {
  const nodes = [],
    edges = [];
  for (const o of objects) {
    if (o.source) {
      edges.push({
        id: o.id,
        source: o.source,
        target: o.target,
        waypoints: route(o.waypoints),
      });
    } else {
      if (!/^domainStory:(actor|workObject)/.test(o.type) || !point(o))
        throw Error("Layout supports only actors, work objects and activities");
      nodes.push({ id: o.id, type: o.type, ...xy(o), pinned: pins.has(o.id) });
    }
  }
  if (!nodes.length) throw Error("Open a story first");
  if (identity) {
    const ids = new Set(identity.elements.map((e) => e.id));
    if (objects.some((o) => !ids.has(o.id)))
      throw Error(
        "New elements have no source identity. Save as EGN or reimport the exported YAML first.",
      );
    return { schemaVersion: 2, nodes, edges, identity };
  }
  return { schemaVersion: 1, nodes, edges };
}

export async function restore(objects, data, identity) {
  if (data?.schemaVersion === 2) {
    // A standalone EGN has no sentence trace. Only accept the exact saved
    // projection, including its endpoint IDs and label fingerprints.
    if (!identity) {
      if (!data.identity) throw Error("Missing layout identity");
      const exact = await updateIndex(data.identity, objects);
      if (
        exact.elements.length !== objects.length ||
        JSON.stringify(exact.elements) !==
          JSON.stringify(data.identity.elements)
      )
        throw Error("Import the matching ESDM view or the original EGN first");
      identity = exact;
    }
    const { index, links } = reconcile(data.identity, identity);
    if (!Array.isArray(data.nodes) || !Array.isArray(data.edges))
      throw Error("Invalid layout");
    const records = new Map(data.identity.elements.map((e) => [e.id, e]));
    const nodes = [],
      edges = [],
      seen = new Set();
    for (const n of data.nodes) {
      if (!n || seen.has(n.id)) throw Error("Invalid or duplicate layout ID");
      const item = records.get(n.id);
      if (
        !item ||
        item.kind === "edge" ||
        typeof n.pinned !== "boolean" ||
        !point(n)
      )
        throw Error("Invalid layout node");
      seen.add(n.id);
      const id = links.get(n.id);
      if (!id && n.pinned)
        throw Error("Cannot match a pinned node in this layout");
      if (id) nodes.push({ ...n, id });
    }
    for (const e of data.edges) {
      if (!e || seen.has(e.id)) throw Error("Invalid or duplicate layout ID");
      const item = records.get(e.id);
      if (
        item?.kind !== "edge" ||
        item.from !== e.source ||
        item.to !== e.target
      )
        throw Error("Invalid layout edge");
      seen.add(e.id);
      const id = links.get(e.id);
      if (id)
        edges.push({
          ...e,
          id,
          source: links.get(e.source),
          target: links.get(e.target),
        });
    }
    if (
      seen.size !== data.identity.elements.length ||
      data.identity.elements.some((e) => !seen.has(e.id))
    )
      throw Error("Layout identity mismatch");
    const plan = await restore(objects, { schemaVersion: 1, nodes, edges });
    return { ...plan, identity: index };
  }
  if (
    data?.schemaVersion !== 1 ||
    !Array.isArray(data.nodes) ||
    !Array.isArray(data.edges)
  )
    throw Error("Expected a version 1 layout file");
  const current = new Map(objects.map((o) => [o.id, o]));
  const seen = new Set();
  for (const item of [...data.nodes, ...data.edges]) {
    if (!item || typeof item.id !== "string" || seen.has(item.id))
      throw Error("Invalid or duplicate layout ID");
    seen.add(item.id);
  }
  const anchors = data.nodes.filter((n) => {
    if (
      !point(n) ||
      typeof n.pinned !== "boolean" ||
      !/^domainStory:(actor|workObject)/.test(n.type)
    )
      throw Error("Invalid layout node");
    if (current.has(n.id) && current.get(n.id).type !== n.type)
      throw Error("Node type changed for " + n.id);
    return current.has(n.id);
  });
  if (!anchors.length) throw Error("No matching nodes in this layout");
  const ids = new Set(anchors.map((n) => n.id));
  const routes = new Map();
  for (const edge of data.edges) {
    const o = current.get(edge.id);
    if (
      ids.has(edge.source) &&
      ids.has(edge.target) &&
      o?.source === edge.source &&
      o.target === edge.target
    )
      routes.set(edge.id, route(edge.waypoints));
  }
  return {
    positions: await place(objects, anchors),
    routes,
    pins: new Set(anchors.filter((n) => n.pinned).map((n) => n.id)),
  };
}

export async function arrange(objects, pins) {
  const anchors = objects.filter((o) => !o.source && pins.has(o.id));
  if (anchors.length)
    return {
      positions: await place(objects, anchors),
      routes: new Map(),
      pins,
    };
  const result = await fullLayout(objects);
  const positions = new Map(),
    routes = new Map();
  for (const o of result) {
    if (o.source) routes.set(o.id, o.waypoints);
    else positions.set(o.id, xy(o));
  }
  return { positions, routes, pins };
}
