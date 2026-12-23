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
  const added = [],
    deleted = new Set(),
    touched = new Set(),
    writes = new Set();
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
        const i = identity.sentences.findIndex((s) => s.uuid === op.sentenceId);
        check(i >= 0 && !deleted.has(i), "unknown or duplicate sentence UUID");
        deleted.add(i);
        break;
      }
      case "add_sentence":
        fields(op, ["op", "sentence"]);
        added.push(sentence(op.sentence));
        break;
      default:
        throw Error("Unsupported proposal operation");
    }
  }
  for (const i of deleted)
    check(!touched.has(i), "cannot edit a deleted sentence");
  const exported = exportStory(origin, edited);
  const doc = parseDocument(exported);
  const expected = doc.toJS({ maxAliasCount: 0 });
  for (const i of [...deleted].sort((a, b) => b - a)) {
    doc.deleteIn(["sentences", i]);
    expected.sentences.splice(i, 1);
  }
  for (const item of added) {
    doc.addIn(["sentences"], doc.createNode(item));
    expected.sentences.push(item);
  }
  const text =
    added.length || deleted.size ? doc.toString({ lineWidth: 0 }) : exported;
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
    pins,
  });
  return { text, objects, source: expected, sentences: preview.sentences.length };
}

// Build the first document from the same constrained sentence format as edits.
export function draft({ domain, name, sentences }) {
  check(Array.isArray(sentences) && sentences.length > 0 && sentences.length <= 50, "expected 1–50 sentences");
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
