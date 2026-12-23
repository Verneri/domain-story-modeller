import { parseDocument, LineCounter } from "yaml";
import { fullLayout } from "./layout.mjs";

function requireAt(ok, path) {
  if (!ok) throw Error("Invalid ESDM at " + path);
}
function name(value, path) {
  requireAt(typeof value === "string" && /^[a-z][a-z0-9-]*$/.test(value), path);
  return value;
}
function list(value, path, optional = false) {
  if (optional && value === undefined) return [];
  requireAt(Array.isArray(value) && value.length > 0, path);
  return value;
}

// A projection of one immutable source snapshot, not an ESDM serializer.
export function project(text, view) {
  requireAt(["shared", "occurrences"].includes(view), "view");
  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines });
  if (doc.errors.length || doc.warnings.length)
    throw Error(String(doc.errors[0] ?? doc.warnings[0]));
  const source = doc.toJS({ maxAliasCount: 0 });
  requireAt(
    source?.apiVersion === "schema.esdm.io/domain-storytelling/v1",
    "apiVersion",
  );
  requireAt(source.kind === "domain-story", "kind");
  const domain = name(source.scope?.domain, "scope.domain");
  const title = name(source.name, "name");
  const prefix = [domain, title, view].join("_");
  const nodes = new Map(),
    arrows = [],
    trace = new Map();
  function record(id, path) {
    const [, ...parts] = path.split("/");
    const offset = doc.getIn(parts, true)?.range?.[0];
    const location = { path, line: lines.linePos(offset).line };
    if (!trace.has(id)) trace.set(id, []);
    trace.get(id).push(location);
  }
  function node(kind, value, i, path) {
    const key = name(value, path);
    const actor = kind === "actor";
    const local = !actor && view === "occurrences" ? i + "_" : "";
    const id = "shape_" + prefix + "_" + kind + "_" + local + key;
    if (!nodes.has(id))
      nodes.set(id, {
        id,
        name: key,
        type: actor
          ? "domainStory:actorPerson"
          : "domainStory:workObjectDocument",
        pickedColor: "black",
      });
    record(id, path);
    return id;
  }
  function declare(kind, items, i, path) {
    const seen = new Set();
    list(items, path, true).forEach((item, j) => {
      const pointer = path + "/" + j;
      requireAt(!seen.has(item?.name), pointer + " duplicate");
      node(kind, item?.name, i, pointer);
      seen.add(item.name);
    });
  }
  declare("actor", source.actors, null, "/actors");
  list(source.sentences, "sentences").forEach((sentence, i) => {
    const base = "/sentences/" + i;
    const number = sentence?.sequenceNumber;
    requireAt(
      Number.isSafeInteger(number) && number > 0,
      base + "/sequenceNumber",
    );
    declare("workObject", sentence.workObjects, i, base + "/workObjects");
    list(sentence.edges, base + "/edges").forEach((edge, j) => {
      const path = base + "/edges/" + j;
      function endpoint(side) {
        const ref = edge?.[side];
        const keys = Object.keys(ref ?? {});
        requireAt(
          keys.length === 1 && ["actor", "workObject"].includes(keys[0]),
          path + "/" + side,
        );
        return node(keys[0], ref[keys[0]], i, path + "/" + side);
      }
      const id = "connection_" + prefix + "_" + i + "_" + j;
      const arrow = {
        id,
        type: "domainStory:activity",
        source: endpoint("from"),
        target: endpoint("to"),
        name: "",
        pickedColor: "black",
      };
      if (Object.hasOwn(edge, "label")) {
        requireAt(typeof edge.label === "string", path + "/label");
        arrow.name = edge.label;
        arrow.number = number;
      }
      arrows.push(arrow);
      record(id, path);
    });
  });
  const scope = {};
  for (const [field, values] of Object.entries({
    granularity: ["coarse-grained", "fine-grained"],
    pointInTime: ["as-is", "to-be"],
    domainPurity: ["pure", "digitalized"],
  })) {
    if (source[field] !== undefined) {
      requireAt(values.includes(source[field]), field);
      scope[field] = source[field];
    }
  }
  requireAt(
    source.description === undefined || typeof source.description === "string",
    "description",
  );
  const story = {
    title,
    description: source.description ?? "",
    version: "4.0.0",
    scope,
    businessObjects: [...nodes.values(), ...arrows],
  };
  return { source, trace, story };
}

export async function importStory(text, view) {
  const { source, trace, story } = project(text, view);
  story.businessObjects = await fullLayout(story.businessObjects);
  return { source, trace, contents: JSON.stringify({ domainStory: story }) };
}

// Resolve edits against the imported source snapshot, never by label or number.
export function exportStory({ text, view, baseline, trace }, current) {
  function check(ok, reason) {
    if (!ok)
      throw Error(
        "Cannot export ESDM: " + reason + ". Save an EGN copy instead.",
      );
  }
  for (const key of ["title", "description", "scope"]) {
    check(
      JSON.stringify(current[key]) === JSON.stringify(baseline[key]),
      key + " changed",
    );
  }
  const live = new Map(current.businessObjects.map((o) => [o.id, o]));
  check(
    live.size === current.businessObjects.length &&
      live.size === baseline.businessObjects.length,
    "elements added or removed",
  );
  const actors = new Set();
  const edits = [];
  for (const before of baseline.businessObjects) {
    const after = live.get(before.id);
    check(
      after &&
        before.type === after.type &&
        before.source === after.source &&
        before.target === after.target,
      "element or connection changed",
    );
    const refs = trace.get(before.id);
    check(refs?.length, "missing source trace");
    const changed = before.name !== after.name;
    if (before.type.startsWith("domainStory:actor")) {
      check(
        typeof after.name === "string" && /^[a-z][a-z0-9-]*$/.test(after.name),
        "actor names must be lowercase ESDM identifiers",
      );
      check(!actors.has(after.name), "duplicate actor name " + after.name);
      actors.add(after.name);
      if (changed)
        for (const { path } of refs) {
          edits.push({
            path: path + (path.startsWith("/actors/") ? "/name" : "/actor"),
            value: after.name,
          });
        }
    } else if (before.source) {
      check(
        (before.number ?? null) === (after.number ?? null),
        "activity number changed",
      );
      if (changed) {
        check(typeof after.name === "string", "invalid activity text");
        edits.push({
          path: refs[0].path + "/label",
          value: after.name || undefined,
        });
      }
    } else check(!changed, "work object renamed");
  }
  if (!edits.length) return text;
  const doc = parseDocument(text);
  const expected = doc.toJS({ maxAliasCount: 0 });
  for (const { path, value } of edits) {
    const keys = path.slice(1).split("/");
    const field = keys.at(-1);
    const parent = keys.slice(0, -1).reduce((obj, key) => obj[key], expected);
    if (value === undefined) {
      doc.deleteIn(keys);
      delete parent[field];
    } else {
      doc.setIn(keys, value);
      parent[field] = value;
    }
  }
  const result = doc.toString({ lineWidth: 0 });
  check(
    JSON.stringify(project(result, view).source) === JSON.stringify(expected),
    "source verification failed",
  );
  return result;
}
