// Plan against original indexes. Apply removals only after all traced edits.
export function planStructure({ baseline, trace }, live, source, check) {
  const prior = new Map(baseline.businessObjects.map((o) => [o.id, o]));
  const added = [...live.values()].filter((o) => !prior.has(o.id));
  const removed = baseline.businessObjects.filter((o) => !live.has(o.id));
  const actor = (o) => o.type.startsWith("domainStory:actor");
  const work = (o) => o.type.startsWith("domainStory:workObject");
  const scopes = new Map();
  const sentences = source.sentences.map((s, i) => ({
    index: String(i),
    number: s.sequenceNumber,
    edges: [],
    objects: [],
  }));
  const actors = [];
  const drops = [];
  const oldScopes = (id) =>
    new Set(trace.get(id).map((r) => r.path.split("/")[2]));
  for (const node of live.values()) {
    if (node.source) continue;
    check(actor(node) || work(node), "unsupported shape");
    if (work(node))
      scopes.set(node.id, prior.has(node.id) ? oldScopes(node.id) : new Set());
    else if (!prior.has(node.id)) actors.push({ name: node.name });
  }
  for (const o of removed) {
    const refs = trace.get(o.id);
    check(
      !work(o) || oldScopes(o.id).size === 1,
      "cannot remove a shared node spanning multiple sentences",
    );
    for (const { path } of refs) {
      if (
        o.source ||
        path.startsWith("/actors/") ||
        path.includes("/workObjects/")
      )
        drops.push(path);
    }
  }
  // Existing arrows already identify a sentence, even with repeated numbers.
  function bind(edge, index) {
    for (const id of [edge.source, edge.target]) {
      const n = live.get(id);
      check(n && !n.source, "unknown endpoint");
      if (!work(n)) continue;
      const set = scopes.get(id);
      check(
        !set.size || set.has(index),
        "work object belongs to a different sentence",
      );
      set.add(index);
    }
  }
  for (const e of live.values())
    if (e.source && prior.has(e.id))
      bind(e, trace.get(e.id)[0].path.split("/")[2]);

  const pending = added.filter((e) => e.source);
  for (const e of pending) {
    check(e.type === "domainStory:activity", "unsupported connection");
    check(
      !e.number ||
        (Number.isSafeInteger(Number(e.number)) && Number(e.number) > 0),
      "invalid new activity number",
    );
  }
  const numbers = new Set(sentences.map((s) => s.number));
  const fresh = [
    ...new Set(pending.filter((e) => e.number).map((e) => Number(e.number))),
  ]
    .filter((n) => !numbers.has(n))
    .sort((a, b) => a - b);
  for (const number of fresh)
    sentences.push({
      index: String(sentences.length),
      number,
      edges: [],
      objects: [],
    });
  // Resolve constrained arrows first, then unnumbered continuations in either order.
  const assigned = new Map();
  while (pending.length) {
    const previous = pending.length;
    for (let i = pending.length - 1; i >= 0; i--) {
      const e = pending[i];
      const known = [e.source, e.target]
        .map((id) => scopes.get(id))
        .filter((s) => s?.size);
      if (!e.number && !known.length) continue;
      const candidates = sentences.filter(
        (s) =>
          (!e.number || s.number === Number(e.number)) &&
          known.every((set) => set.has(s.index)),
      );
      check(
        candidates.length,
        "new arrow number conflicts with work object scope",
      );
      if (candidates.length !== 1) continue;
      const [s] = candidates;
      bind(e, s.index);
      assigned.set(e.id, s);
      pending.splice(i, 1);
    }
    check(
      previous !== pending.length,
      "ambiguous new arrow. Use a unique number or a sentence-specific work object",
    );
  }
  for (const o of added) {
    if (o.source) {
      const ref = (id) => {
        const n = live.get(id);
        return { [actor(n) ? "actor" : "workObject"]: n.name };
      };
      const edge = { from: ref(o.source), to: ref(o.target) };
      if (o.name) edge.label = o.name;
      assigned.get(o.id).edges.push(edge);
    } else if (work(o)) {
      const [index] = scopes.get(o.id);
      check(index !== undefined, "connect the new work object to a sentence");
      sentences[index].objects.push({ name: o.name });
    }
  }
  return {
    scopes,
    assigned,
    actors,
    sentences,
    drops,
    changed: !!(added.length || removed.length),
  };
}

export function applyStructure(plan, doc, expected, check) {
  function append(path, items) {
    if (!items.length) return;
    const field = path.at(-1);
    const parent = path.slice(0, -1).reduce((o, k) => o[k], expected);
    if (!parent[field]) {
      parent[field] = items;
      doc.setIn(path, doc.createNode(items));
    } else
      for (const item of items) {
        parent[field].push(item);
        doc.addIn(path, doc.createNode(item));
      }
  }
  append(["actors"], plan.actors);
  const oldCount = expected.sentences.length;
  for (const s of plan.sentences) {
    const i = Number(s.index);
    if (i >= oldCount) {
      const sentence = { sequenceNumber: s.number, edges: s.edges };
      if (s.objects.length) sentence.workObjects = s.objects;
      append(["sentences"], [sentence]);
    } else {
      append(["sentences", i, "edges"], s.edges);
      append(["sentences", i, "workObjects"], s.objects);
    }
  }
  // Delete in descending order inside each original list to avoid index drift.
  const paths = plan.drops.map((p) => p.slice(1).split("/"));
  for (const path of paths.sort(
    (a, b) => Number(b.at(-1)) - Number(a.at(-1)),
  )) {
    const index = Number(path.pop());
    const list = path.reduce((o, k) => o[k], expected);
    list.splice(index, 1);
    doc.deleteIn([...path, index]);
    if (!list.length && path.at(-1) !== "edges") {
      doc.deleteIn(path);
      delete path.slice(0, -1).reduce((o, k) => o[k], expected)[path.at(-1)];
    }
  }
  for (let i = oldCount - 1; i >= 0; i--) {
    const sentence = expected.sentences[i];
    if (sentence.edges.length) continue;
    check(
      !sentence.workObjects?.length,
      "remove the remaining work objects of the empty sentence",
    );
    expected.sentences.splice(i, 1);
    doc.deleteIn(["sentences", i]);
  }
  check(
    expected.sentences.length,
    "a domain story needs at least one sentence",
  );
}
