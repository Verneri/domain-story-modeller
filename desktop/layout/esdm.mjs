import { identityIndex, reconcile, updateIndex } from "./identity.mjs";
import { planStructure, applyStructure } from "./structure.mjs";
import { parseDocument, LineCounter } from "yaml";
import { refreshLayout } from "./refresh.mjs";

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
  const sentences = source.sentences.map((s, i) => ({
    number: s.sequenceNumber,
    line: lines.linePos(doc.getIn(["sentences", i], true).range[0]).line,
  }));
  return { source, trace, story, sentences };
}

export async function importStory(text, view, previous) {
  const { source, trace, story, sentences } = project(text, view);
  let identity = await identityIndex(
    source,
    view,
    trace,
    story.businessObjects,
  );
  let links;
  if (previous) {
    const old = previous.identity
      ? await updateIndex(previous.identity, previous.objects)
      : await identityIndex(
          previous.source,
          view,
          project(JSON.stringify(previous.source), view).trace,
          previous.objects,
        );
    if (old.scope === identity.scope) {
      const match = reconcile(old, identity, previous.order);
      identity = match.index;
      links = match.links;
    } else links = new Map();
  }
  const plan = await refreshLayout(story.businessObjects, previous, links);
  story.businessObjects = plan.objects;
  return {
    source,
    trace,
    sentences,
    pins: plan.pins,
    identity,
    contents: JSON.stringify({ domainStory: story }),
  };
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
  check(live.size === current.businessObjects.length, "duplicate element ID");
  const doc = parseDocument(text);
  const expected = doc.toJS({ maxAliasCount: 0 });
  const plan = planStructure({ baseline, trace }, live, expected, check);
  const originalById = new Map(baseline.businessObjects.map((o) => [o.id, o]));
  const edits = [];
  const nodes = new Map();
  const names = new Set();
  const implicit = new Set();
  const sentenceOf = (path) => path.split("/")[2];
  const occurrence = (id, scope) => JSON.stringify([id, scope]);
  const pairs = current.businessObjects.map((after) => {
    const before = originalById.get(after.id);
    if (!before) return { before: after, after, refs: [] };
    check(
      after &&
        before.type === after.type &&
        Boolean(before.source) === Boolean(after.source),
      "element type or identity changed",
    );
    const refs = trace.get(before.id);
    check(refs?.length, "missing source trace");
    return { before, after, refs };
  });

  // Resolve the final names first. A reconnected arrow may also point at a renamed node.
  for (const { before, after, refs } of pairs) {
    if (before.source) continue;
    const actor = before.type.startsWith("domainStory:actor");
    const kind = actor ? "actor" : "workObject";
    const scopes = actor ? new Set(["story"]) : plan.scopes.get(before.id);
    const changed = before.name !== after.name;
    check(
      typeof after.name === "string" && /^[a-z][a-z0-9-]*$/.test(after.name),
      "names must be lowercase ESDM identifiers",
    );
    check(
      !changed || scopes.size === 1,
      "shared work object spans multiple sentences. Rename it in Sentence Occurrences",
    );
    const declarations = refs.filter(
      ({ path }) =>
        path.startsWith("/actors/") || path.includes("/workObjects/"),
    );
    for (const scope of view === "shared" ? ["shared"] : scopes) {
      const key = JSON.stringify([kind, scope, after.name]);
      check(!names.has(key), "duplicate " + kind + " name " + after.name);
      names.add(key);
    }
    for (const scope of scopes) {
      if (
        refs.length &&
        !declarations.some(({ path }) => actor || sentenceOf(path) === scope)
      )
        implicit.add(occurrence(before.id, scope));
    }
    if (changed)
      for (const { path } of declarations)
        edits.push({ path: path + "/name", value: after.name });
    nodes.set(before.id, {
      kind,
      scopes,
      name: after.name,
    });
  }

  for (const { before, after, refs } of pairs) {
    if (!before.source) continue;
    if (!refs.length) continue;
    const path = refs[0].path;
    check(
      (before.number ?? null) === (after.number ?? null),
      "activity number changed",
    );
    for (const [side, key] of [
      ["from", "source"],
      ["to", "target"],
    ]) {
      const target = nodes.get(after[key]);
      check(target, "unknown endpoint");
      const scope = target.kind === "actor" ? "story" : sentenceOf(path);
      check(
        target.scopes.has(scope),
        "work object belongs to a different sentence",
      );
      implicit.delete(occurrence(after[key], scope));
      const original = originalById.get(before[key]);
      check(original, "unknown original endpoint");
      if (
        original.type.startsWith("domainStory:actor") !==
        (target.kind === "actor")
      ) {
        edits.push({
          path: path + "/" + side,
          value: { [target.kind]: target.name },
        });
      } else if (before[key] !== after[key] || target.name !== original.name) {
        edits.push({
          path: path + "/" + side + "/" + target.kind,
          value: target.name,
        });
      }
    }
    if (before.name !== after.name) {
      check(typeof after.name === "string", "invalid activity text");
      edits.push({ path: path + "/label", value: after.name || undefined });
    }
  }
  for (const [id, sentence] of plan.assigned) {
    const edge = live.get(id);
    for (const endpoint of [edge.source, edge.target]) {
      const scope =
        nodes.get(endpoint).kind === "actor" ? "story" : sentence.index;
      implicit.delete(occurrence(endpoint, scope));
    }
  }
  check(
    !implicit.size,
    "reconnecting would remove the last reference to an undeclared node",
  );
  if (!plan.changed && !edits.length) return text;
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
  if (plan.changed) applyStructure(plan, doc, expected, check);
  const result = doc.toString({ lineWidth: 0 });
  check(
    JSON.stringify(project(result, view).source) === JSON.stringify(expected),
    "source verification failed",
  );
  return result;
}
