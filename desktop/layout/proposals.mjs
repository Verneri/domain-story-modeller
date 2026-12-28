import { parseDocument, stringify } from "yaml";
import { exportStory, importStory, project } from "./esdm.mjs";

function check(ok, message) {
  if (!ok) throw Error("Cannot propose changes: " + message);
}
function fields(item, keys) {
  check(
    item &&
      typeof item === "object" &&
      !Array.isArray(item) &&
      Object.keys(item).every((k) => keys.includes(k)),
    "unexpected property",
  );
}
function sentence(value) {
  fields(value, ["sequenceNumber", "edges"]);
  check(
    Number.isSafeInteger(value.sequenceNumber) &&
      value.sequenceNumber > 0 &&
      Array.isArray(value.edges) &&
      value.edges.length,
    "expected a positive sequenceNumber and edges",
  );
  for (const edge of value.edges) {
    fields(edge, ["from", "to", "label"]);
    for (const ref of [edge.from, edge.to]) {
      fields(ref, ["actor", "workObject"]);
      check(Object.keys(ref).length === 1, "expected one endpoint");
    }
  }
  return value;
}

// Keep existing YAML nodes (including annotations and comments) when
// correspondence is clear. Never guess which annotated edge was removed.
function replaceEdges(doc, node, old, next, ids) {
  const endpoints = (e) => JSON.stringify([e.from, e.to]);
  const exact = (e) => JSON.stringify([endpoints(e), e.label]);
  const matched = new Map(),
    used = new Set();
  for (const key of [exact, endpoints]) {
    const groups = new Map();
    function group(edge) {
      const k = key(edge);
      if (!groups.has(k)) groups.set(k, { before: [], after: [] });
      return groups.get(k);
    }
    old.forEach((e, i) => {
      if (!used.has(i)) group(e).before.push(i);
    });
    next.forEach((e, i) => {
      if (!matched.has(i)) group(e).after.push(i);
    });
    for (const { before, after } of groups.values()) {
      if (
        before.length !== after.length ||
        (key !== exact && before.length !== 1)
      )
        continue;
      after.forEach((j, i) => {
        matched.set(j, before[i]);
        used.add(before[i]);
      });
    }
  }
  for (const [i, edge] of old.entries()) {
    check(
      used.has(i) ||
        Object.keys(edge).every((k) => ["from", "to", "label"].includes(k)),
      "replacement would lose edge metadata; edit this edge by UUID instead",
    );
  }
  const seq = node.get("edges");
  const kept = [];
  seq.items = next.map((edge, j) => {
    const i = matched.get(j);
    kept.push(i === undefined ? null : ids[i]);
    if (i === undefined) return doc.createNode(edge);
    const item = seq.items[i];
    if (Object.hasOwn(edge, "label")) item.set("label", edge.label);
    else item.delete("label");
    if (Object.hasOwn(edge, "label")) old[i].label = edge.label;
    else delete old[i].label;
    return item;
  });
  return {
    edges: next.map((edge, j) => (matched.has(j) ? old[matched.get(j)] : edge)),
    ids: kept,
  };
}

// All UUIDs refer to the same original snapshot. Keep edits detached from
// diagram-js until the user has reviewed and accepted the entire proposal.
export async function propose(origin, identity, current, pins, changes) {
  check(
    Array.isArray(changes) && changes.length && changes.length <= 50,
    "expected 1–50 operations",
  );
  const edited = structuredClone(current);
  const elements = new Map(edited.businessObjects.map((o) => [o.id, o]));
  const byUuid = new Map(identity.elements.map((e) => [e.uuid, e]));
  const placements = [],
    replacements = new Map(),
    moved = new Set(),
    indices = new Map(identity.sentences.map((s, i) => [s.uuid, i])),
    deleted = new Set(),
    touched = new Set(),
    writes = new Set();
  function index(uuid) {
    check(indices.has(uuid), "unknown sentence UUID");
    return indices.get(uuid);
  }
  function target(uuid, kind, field) {
    const item = byUuid.get(uuid);
    check(
      item && (kind ? item.kind === kind : item.kind !== "edge"),
      "unknown UUID or wrong element kind",
    );
    if (field) {
      const key = uuid + "/" + field;
      check(!writes.has(key), "duplicate edit");
      writes.add(key);
      if (item.kind === "edge") touched.add(item.sentence);
    }
    return elements.get(item.id);
  }
  for (const op of changes) {
    switch (op?.op) {
      case "rename_actor": {
        fields(op, ["op", "actor", "name"]);
        const actor = target(op.actor, "actor", "name");
        check(
          typeof op.name === "string" && op.name !== actor.name,
          "expected a new actor name",
        );
        actor.name = op.name;
        break;
      }
      case "change_label": {
        fields(op, ["op", "edge", "label"]);
        const edge = target(op.edge, "edge", "name");
        check(
          typeof op.label === "string" && edge.name !== op.label,
          "expected a different label",
        );
        edge.name = op.label;
        break;
      }
      case "reconnect": {
        fields(op, ["op", "edge", "side", "node"]);
        check(["from", "to"].includes(op.side), "choose from or to");
        const side = op.side === "from" ? "source" : "target";
        const edge = target(op.edge, "edge", side);
        const node = target(op.node);
        check(edge[side] !== node.id, "endpoint unchanged");
        edge[side] = node.id;
        delete edge.waypoints;
        break;
      }
      case "delete_sentence": {
        fields(op, ["op", "sentenceId"]);
        const i = index(op.sentenceId);
        check(i >= 0 && !deleted.has(i), "unknown or duplicate sentence UUID");
        deleted.add(i);
        break;
      }
      case "add_sentence":
        fields(op, ["op", "sentence"]);
        placements.push({ value: sentence(op.sentence) });
        break;
      case "replace_sentence": {
        fields(op, ["op", "sentenceId", "sentence"]);
        const i = index(op.sentenceId);
        check(!replacements.has(i), "duplicate sentence replacement");
        replacements.set(i, sentence(op.sentence));
        break;
      }
      case "insert_sentence":
      case "move_sentence": {
        const move = op.op === "move_sentence";
        fields(op, [
          "op",
          move ? "sentenceId" : "sentence",
          "anchor",
          "position",
        ]);
        const anchor = index(op.anchor);
        check(
          ["before", "after"].includes(op.position),
          "choose before or after",
        );
        if (move) {
          const i = index(op.sentenceId);
          check(i !== anchor && !moved.has(i), "self or duplicate move");
          moved.add(i);
          placements.push({ i, anchor, position: op.position });
        } else
          placements.push({
            value: sentence(op.sentence),
            anchor,
            position: op.position,
          });
        break;
      }
      default:
        throw Error("Unsupported proposal operation");
    }
  }
  for (const i of deleted)
    check(
      !touched.has(i) && !moved.has(i) && !replacements.has(i),
      "cannot edit a deleted sentence",
    );
  for (const i of replacements.keys())
    check(!touched.has(i), "cannot edit edges and replace the same sentence");
  const exported = exportStory(origin, edited);
  const doc = parseDocument(exported);
  const expected = doc.toJS({ maxAliasCount: 0 });
  const sequence = doc.get("sentences");
  const edgeIds = identity.sentences.map(() => []);
  for (const item of identity.elements) {
    if (item.kind !== "edge") continue;
    const path = origin.trace.get(item.id)?.[0]?.path;
    const n = path?.match(/\/edges\/(\d+)$/);
    check(n, "missing edge trace");
    edgeIds[item.sentence][Number(n[1])] = item.uuid;
  }
  const rows = expected.sentences
    .map((value, i) => {
      const node = sequence.items[i];
      let edges = edgeIds[i];
      const replacement = replacements.get(i);
      if (replacement) {
        const update = replaceEdges(
          doc,
          node,
          value.edges,
          replacement.edges,
          edges,
        );
        edges = update.ids;
        value.edges = update.edges;
        value.sequenceNumber = replacement.sequenceNumber;
        node.set("sequenceNumber", replacement.sequenceNumber);
      }
      return {
        i,
        node,
        value,
        identity: { uuid: identity.sentences[i].uuid, edges },
      };
    })
    .filter((row) => !deleted.has(row.i));
  // Anchors always refer to the inspected version. Apply placements in
  // request order, resolving each anchor after the preceding move.
  for (const { i, anchor, position, value } of placements) {
    check(!deleted.has(anchor), "deleted anchor");
    const row = value
      ? { node: doc.createNode(value), value, identity: null }
      : rows.splice(
          rows.findIndex((r) => r.i === i),
          1,
        )[0];
    const at =
      anchor === undefined
        ? rows.length
        : rows.findIndex((r) => r.i === anchor) +
          (position === "after" ? 1 : 0);
    rows.splice(at, 0, row);
  }
  const order = rows.map((r) => r.identity);
  sequence.items = rows.map((r) => r.node);
  expected.sentences = rows.map((r) => r.value);
  const text =
    placements.length || replacements.size || deleted.size
      ? doc.toString({ lineWidth: 0 })
      : exported;
  check(
    JSON.stringify(project(text, origin.view).source) ===
      JSON.stringify(expected),
    "source verification failed",
  );
  check(
    JSON.stringify(expected) !== JSON.stringify(origin.source),
    "no semantic change",
  );
  // Never reuse an explicitly deleted occurrence's UUID for a new sentence.
  const removed = new Set(
    identity.elements.filter((e) => deleted.has(e.sentence)).map((e) => e.id),
  );
  const objects = edited.businessObjects.filter((o) => !removed.has(o.id));
  // Validate layout and pin correspondence before exposing an approvable diff.
  const preview = await importStory(text, origin.view, {
    identity,
    objects,
    order,
    pins,
  });
  return {
    text,
    objects,
    order,
    preview: { contents: preview.contents, identity: preview.identity },
    moved: [...moved].map((i) => identity.sentences[i].uuid),
    source: expected,
    sentences: preview.sentences.length,
  };
}

// Build the first document from the same constrained sentence format as edits.
export function draft({ domain, name, sentences }) {
  check(
    Array.isArray(sentences) && sentences.length > 0 && sentences.length <= 50,
    "expected 1–50 sentences",
  );
  const text = stringify({
    apiVersion: "schema.esdm.io/domain-storytelling/v1",
    kind: "domain-story",
    scope: { domain },
    name,
    sentences: sentences.map(sentence),
  });
  project(text, "occurrences");
  return text;
}
