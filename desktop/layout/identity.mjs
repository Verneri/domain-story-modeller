// DSM view identities are independent of Egon's per-import element IDs.
// Save comparison keys, not a second copy of the user's YAML.
async function fingerprint(text) {
  const bytes = new TextEncoder().encode(text ?? "");
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export async function identityIndex(source, view, trace, objects) {
  const scope = JSON.stringify([source.scope.domain, source.name, view]);
  const sentences = source.sentences.map((s) => ({
    uuid: crypto.randomUUID(),
    number: s.sequenceNumber,
  }));
  const elements = objects.map((o) => {
    const kind = o.source
      ? "edge"
      : o.type.startsWith("domainStory:actor")
        ? "actor"
        : "object";
    const item = { uuid: crypto.randomUUID(), id: o.id, kind };
    if (kind === "edge" || (kind === "object" && view === "occurrences")) {
      const match = trace.get(o.id)[0].path.match(/^\/sentences\/(\d+)\//);
      item.sentence = Number(match[1]);
    }
    return item;
  });
  return updateIndex({ scope, sentences, elements }, objects);
}

// A rename made through the editor keeps the Egon ID. Read the edited names
// before matching the next projection, whose Egon IDs will have changed.
export async function updateIndex(index, objects) {
  const live = new Map(objects.map((o) => [o.id, o]));
  const elements = await Promise.all(
    index.elements.map(async (item) => {
      const o = live.get(item.id);
      if (!o) return null;
      const key = await fingerprint(o.name);
      return o.source
        ? { ...item, key, from: o.source, to: o.target }
        : { ...item, key };
    }),
  );
  return { ...index, elements: elements.filter(Boolean) };
}

function validate(index) {
  const ids = new Map(),
    seen = new Set();
  const fail = () => {
    throw Error("Invalid or duplicate layout identity");
  };
  if (!Array.isArray(index?.elements) || !Array.isArray(index.sentences))
    fail();
  for (const item of [...index.sentences, ...index.elements]) {
    if (
      typeof item?.uuid !== "string" ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(item.uuid) ||
      seen.has(item.uuid)
    )
      fail();
    seen.add(item.uuid);
  }
  for (const s of index.sentences)
    if (!Number.isSafeInteger(s.number) || s.number < 1) fail();
  for (const e of index.elements) {
    if (
      !["actor", "object", "edge"].includes(e.kind) ||
      typeof e.id !== "string" ||
      ids.has(e.id) ||
      !/^[a-f0-9]{64}$/.test(e.key)
    )
      fail();
    if (e.kind === "edge" || e.sentence !== undefined) {
      if (!Number.isInteger(e.sentence) || !index.sentences[e.sentence]) fail();
    }
    ids.set(e.id, e);
  }
  for (const e of index.elements)
    if (e.kind === "edge") {
      for (const id of [e.from, e.to])
        if (!ids.has(id) || ids.get(id).kind === "edge") fail();
    }
  return ids;
}

// Only accept keys unique in both projections. Never infer identity from
// sequence number, array offset, or a work object name alone across sentences.
function pair(old, fresh, keys) {
  const matches = new Map(),
    used = new Set();
  function unique(items, key) {
    const result = new Map();
    for (const item of items) {
      const k = JSON.stringify(key(item));
      result.set(k, result.has(k) ? null : item);
    }
    return result;
  }
  for (const key of keys) {
    const next = unique(fresh, key);
    for (const [k, a] of unique(old, key)) {
      const b = next.get(k);
      if (a && b && !matches.has(a) && !used.has(b)) {
        matches.set(a, b);
        used.add(b);
      }
    }
  }
  return matches;
}

export function reconcile(previous, current, order) {
  if (previous?.scope !== current?.scope)
    throw Error("No matching story and view in this layout");
  const old = validate(previous),
    fresh = validate(current);
  const index = structuredClone(current);
  const links = new Map();
  function groups(data, byId) {
    const result = data.sentences.map((s, i) => ({ ...s, i, edges: [] }));
    for (const e of data.elements)
      if (e.kind === "edge") {
        const endpoint = (id) => [byId.get(id).kind, byId.get(id).key];
        result[e.sentence].edges.push([
          endpoint(e.from),
          endpoint(e.to),
          e.key,
        ]);
      }
    for (const s of result) s.edges.sort();
    return result;
  }
  // Reviewed proposals carry explicit provenance even for identical parallel sentences.
  if (order) {
    const prior = new Set(previous.sentences.map((s) => s.uuid));
    const edges = new Map(
      previous.elements
        .filter((e) => e.kind === "edge")
        .map((e) => [e.uuid, previous.sentences[e.sentence].uuid]),
    );
    const counts = order.map(() => 0);
    const invalid = () => {
      throw Error("Invalid proposal identity mapping");
    };
    if (order.length !== index.sentences.length) invalid();
    order.forEach((row, i) => {
      if (!row) return;
      if (!prior.delete(row.uuid)) invalid();
      index.sentences[i].uuid = row.uuid;
    });
    for (const e of index.elements) {
      if (e.kind !== "edge") continue;
      const row = order[e.sentence];
      if (!row) continue;
      const uuid = row.edges[counts[e.sentence]++];
      if (uuid === null) continue;
      if (edges.get(uuid) !== row.uuid) invalid();
      e.uuid = uuid;
    }
    if (order.some((row, i) => row && row.edges.length !== counts[i]))
      invalid();
  } else {
    const sentences = pair(groups(previous, old), groups(current, fresh), [
      (s) => s.uuid,
      (s) => [s.number, s.edges],
      (s) => (s.edges.length ? s.edges : s.uuid),
      (s) =>
        s.edges.length ? [s.number, s.edges.map(([a, b]) => [a, b])] : s.uuid,
    ]);
    for (const [a, b] of sentences) index.sentences[b.i].uuid = a.uuid;
  }
  function descriptors(data, byId) {
    const node = (o) => [o.kind, o.key];
    return data.elements.map((item) => ({
      item,
      scope:
        item.sentence === undefined ? null : data.sentences[item.sentence].uuid,
      endpoints:
        item.kind === "edge"
          ? [node(byId.get(item.from)), node(byId.get(item.to))]
          : null,
    }));
  }
  const elements = pair(descriptors(previous, old), descriptors(index, fresh), [
    (e) => [e.item.kind, e.item.uuid],
    (e) =>
      order && e.endpoints
        ? e.item.uuid
        : [e.scope, e.item.kind, e.item.key, e.endpoints],
    (e) => (!order && e.endpoints ? [e.scope, e.endpoints] : e.item.uuid),
  ]);
  for (const [a, b] of elements) {
    b.item.uuid = a.item.uuid;
    links.set(a.item.id, b.item.id);
  }
  validate(index);
  return { index, links };
}
