import { test } from "node:test";
import assert from "node:assert/strict";
import { importStory, project, exportStory } from "./esdm.mjs";
import { capture, restore } from "./sidecar.mjs";

const yaml = `apiVersion: schema.esdm.io/domain-storytelling/v1
kind: domain-story
scope: {domain: orders}
name: handoff
groups: [{name: office}]
actors: [{name: seller, groups: [office]}]
sentences:
  - sequenceNumber: 7
    workObjects: [{name: order, annotation: draft}]
    edges:
      - from: {actor: seller}
        to: {workObject: order}
        label: prepares
      - from: {workObject: order}
        to: {actor: buyer}
  - sequenceNumber: 7
    edges:
      - from: {actor: seller}
        to: {workObject: order}
        label: sends
`;

test("parallel sentences keep occurrences, implicit references and source locations", () => {
  const a = project(yaml, "occurrences"),
    b = project(yaml, "shared");
  assert.deepEqual(a.source, b.source);
  assert.equal(a.source.sentences[0].workObjects[0].annotation, "draft");
  assert.deepEqual(a.source.actors[0].groups, ["office"]);
  assert.equal(a.story.businessObjects.length, 7);
  assert.equal(b.story.businessObjects.length, 6);
  const edges = a.story.businessObjects.filter((o) => o.source);
  assert.equal(edges[0].source, edges[2].source);
  assert.notEqual(edges[0].target, edges[2].target);
  assert.equal(edges[1].number, undefined);
  assert.ok(!Object.hasOwn(a.source.sentences[0].edges[1], "label"));
  assert.deepEqual(a.trace.get(edges[2].id), [
    { path: "/sentences/1/edges/0", line: 18 },
  ]);
  const merged = b.story.businessObjects.find((o) => o.name === "order");
  assert.equal(b.trace.get(merged.id).length, 4);
  assert.equal(
    b.story.businessObjects.filter((o) => o.target === merged.id).length,
    2,
  );
});
test("layout survives label edits but cannot cross views", async () => {
  const objects = async (t, v) =>
    JSON.parse((await importStory(t, v)).contents).domainStory.businessObjects;
  const a = await objects(yaml, "occurrences");
  a[0].x = 313;
  const layout = capture(a, new Set([a[0].id]));
  const result = await restore(
    await objects(yaml.replace("prepares", "writes"), "occurrences"),
    layout,
  );
  assert.equal(result.positions.get(a[0].id).x, 313);
  assert.equal(result.routes.size, 3);
  await assert.rejects(
    restore(await objects(yaml, "shared"), layout),
    /matching/,
  );
});
test("unsupported or ambiguous input fails before opening a drawing", () => {
  for (const bad of [
    yaml + "---\n" + yaml,
    yaml.replace("domain-story\n", "event\n"),
    yaml.replace("actor: seller", "actor: seller, workObject: order"),
    yaml.replace("actors: [", "actors: [{name: seller}, "),
    yaml.replace("label: sends", "label: 5"),
    yaml.replace("Number: 7", "Number: 0"),
  ])
    assert.throws(() => project(bad, "shared"));
});

if (process.env.DSM_ESDM_EXPERIMENT_013) {
  test("layout and trace all experiment 013 stories and variants", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const root = process.env.DSM_ESDM_EXPERIMENT_013;
    const files = ["", "variants", "process"].flatMap((dir) =>
      readdirSync(join(root, dir))
        .filter((file) => file.endsWith(".esdm.yaml"))
        .map((file) => join(root, dir, file)),
    );
    assert.ok(files.length >= 20);
    for (const file of files) {
      const input = readFileSync(file, "utf8");
      for (const view of ["shared", "occurrences"]) {
        const { contents, trace, source } = await importStory(input, view);
        const baseline = JSON.parse(contents).domainStory;
        const objects = baseline.businessObjects;
        const origin = { text: input, view, baseline, trace };
        assert.equal(exportStory(origin, baseline), input);
        const current = structuredClone(baseline);
        current.businessObjects.find((o) =>
          o.type.startsWith("domainStory:actor"),
        ).name = "renamed-actor";
        current.businessObjects.find((o) => o.source && o.name).name =
          "lähettää: testin";
        const edited = project(exportStory(origin, current), view);
        assert.equal(edited.trace.size, trace.size);
        const sequence =
          Math.max(...source.sentences.map((s) => s.sequenceNumber)) + 1;
        const extended = structuredClone(baseline);
        extended.businessObjects.push(
          newActor,
          newObject,
          activity("test-edge", "courier", "box", sequence, "delivers"),
        );
        const copy = exportStory(origin, extended);
        const roundtrip = change(copy, view, (objects) => {
          const ids = new Set(
            objects
              .filter((o) => ["courier", "box"].includes(o.name))
              .map((o) => o.id),
          );
          for (let i = objects.length - 1; i >= 0; i--)
            if (ids.has(objects[i].id) || ids.has(objects[i].source))
              objects.splice(i, 1);
        });
        assert.deepEqual(project(roundtrip, view).source, source, file);
        const { nodes, edges } = capture(objects, new Set());
        const refs = edges.map((edge) => trace.get(edge.id)[0].path);
        const expected = source.sentences.flatMap((s, i) =>
          s.edges.map((edge, j) => "/sentences/" + i + "/edges/" + j),
        );
        assert.deepEqual(refs, expected, file);
        assert.equal(trace.size, objects.length);
        if (source.name === "supplier-led-project-initiative") {
          assert.equal(nodes.length, view === "shared" ? 41 : 69);
          assert.equal(edges.length, 90);
        }
      }
    }
  });
}

test("export only addressed edits, including implicit actors and parallel edges", () => {
  for (const view of ["shared", "occurrences"]) {
    const text =
      "# header\n" +
      yaml.replace("label: prepares", "label: prepares # retained");
    const { source, trace, story: baseline } = project(text, view);
    const origin = { text, view, trace, baseline };
    const current = structuredClone(baseline);
    const nodes = current.businessObjects.filter((o) => !o.source);
    const arrows = current.businessObjects.filter((o) => o.source);
    nodes[0].x = 500;
    assert.equal(exportStory(origin, current), text);
    nodes.find((o) => o.name === "seller").name = "vendor";
    nodes.find((o) => o.name === "buyer").name = "recipient";
    arrows[2].name = "lähettää: #1";
    const copy = exportStory(origin, current);
    assert.ok(copy.includes("# retained"));
    const expected = structuredClone(source);
    expected.actors[0].name = "vendor";
    for (const sentence of expected.sentences)
      sentence.edges[0].from.actor = "vendor";
    expected.sentences[0].edges[1].to.actor = "recipient";
    expected.sentences[1].edges[0].label = "lähettää: #1";
    assert.deepEqual(project(copy, view).source, expected);
    arrows[0].name = "";
    arrows[1].name = "receives";
    delete expected.sentences[0].edges[0].label;
    expected.sentences[0].edges[1].label = "receives";
    assert.deepEqual(
      project(exportStory(origin, current), view).source,
      expected,
    );
  }
});
test("reject ambiguous renames, topology and unsupported semantic changes", () => {
  const view = "shared";
  const { trace, story: baseline } = project(yaml, view);
  for (const edit of [
    (a) => a.pop(),
    (a) => (a[0].name = "buyer"),
    (a) => (a[0].name = "Bad Actor"),
    (a) => (a[1].name = "invoice"),
    (a) => (a.at(-1).number = 9),
    (a) => (a.at(-1).target = a[0].id),
  ]) {
    const current = structuredClone(baseline);
    edit(current.businessObjects);
    assert.throws(
      () => exportStory({ text: yaml, baseline, view, trace }, current),
      /Cannot export/,
    );
  }
});

test("rename one occurrence and reconnect to a renamed actor without changing a parallel sentence", () => {
  const view = "occurrences";
  const text = yaml
    .replace("annotation: draft", "annotation: draft, groups: [office]")
    .replace("label: prepares", "label: ''");
  const { source, trace, story: baseline } = project(text, view);
  const current = structuredClone(baseline);
  const [first, second, third] = current.businessObjects.filter(
    (o) => o.source,
  );
  const byId = new Map(current.businessObjects.map((o) => [o.id, o]));
  byId.get(first.target).name = "draft-order";
  byId.get(second.target).name = "client";
  first.source = second.target;
  const expected = structuredClone(source);
  expected.sentences[0].workObjects[0].name = "draft-order";
  expected.sentences[0].edges[0].to.workObject = "draft-order";
  expected.sentences[0].edges[1].from.workObject = "draft-order";
  expected.sentences[0].edges[0].from.actor = "client";
  expected.sentences[0].edges[1].to.actor = "client";
  const origin = { text, view, trace, baseline };
  assert.deepEqual(
    project(exportStory(origin, current), view).source,
    expected,
  );
  first.target = third.target;
  assert.throws(() => exportStory(origin, current), /different sentence/);
  first.target = second.source;
  second.target = third.source;
  first.source = third.source;
  assert.throws(() => exportStory(origin, current), /last reference/);
});
test("change endpoint kind and preserve an implicit occurrence", () => {
  const view = "occurrences";
  const { source, trace, story: baseline } = project(yaml, view);
  const current = structuredClone(baseline);
  const [a, b, c] = current.businessObjects.filter((o) => o.source);
  a.target = b.target;
  current.businessObjects.find((o) => o.id === c.target).name = "new-order";
  source.sentences[0].edges[0].to = { actor: "buyer" };
  source.sentences[1].edges[0].to.workObject = "new-order";
  assert.deepEqual(
    project(exportStory({ text: yaml, view, trace, baseline }, current), view)
      .source,
    source,
  );
});
test("reject a work object name collision within one sentence", () => {
  const text = yaml.replace(
    "workObjects: [",
    "workObjects: [{name: invoice}, ",
  );
  const view = "occurrences";
  const { trace, story: baseline } = project(text, view);
  const current = structuredClone(baseline);
  current.businessObjects.find((o) => o.name === "invoice").name = "order";
  assert.throws(
    () => exportStory({ text, view, trace, baseline }, current),
    /duplicate workObject/,
  );
});

if (process.env.DSM_ESDM_EXPERIMENT_013) {
  test("work-item-rejection: rename only sentence 44 and retain all source annotations", async () => {
    const { readFileSync } = await import("node:fs");
    const text = readFileSync(
      process.env.DSM_ESDM_EXPERIMENT_013 +
        "/variants/work-item-rejection.esdm.yaml",
      "utf8",
    );
    for (const view of ["shared", "occurrences"]) {
      const { source, trace, story: baseline } = project(text, view);
      const index = source.sentences.findIndex((s) => s.sequenceNumber === 44);
      const current = structuredClone(baseline);
      const item = current.businessObjects.find((o) =>
        trace
          .get(o.id)
          .some((r) => r.path === "/sentences/" + index + "/workObjects/0"),
      );
      assert.equal(item.name, "work-items");
      item.name = "rejected-work-items";
      const origin = { text, view, baseline, trace };
      if (view === "shared") {
        assert.throws(() => exportStory(origin, current), /multiple sentences/);
        continue;
      }
      const expected = structuredClone(source);
      expected.sentences[index].workObjects[0].name = item.name;
      expected.sentences[index].edges[0].to.workObject = item.name;
      assert.deepEqual(
        project(exportStory(origin, current), view).source,
        expected,
      );
    }
  });
}

const newActor = {
  id: "courier",
  type: "domainStory:actorPerson",
  name: "courier",
};
const newObject = {
  id: "box",
  type: "domainStory:workObjectDocument",
  name: "box",
};
const activity = (id, source, target, number, name = "") => ({
  id,
  type: "domainStory:activity",
  name,
  source,
  target,
  number,
});
function change(text, view, edit) {
  const { story: baseline, trace } = project(text, view);
  const current = structuredClone(baseline);
  edit(current.businessObjects);
  return exportStory({ text, view, baseline, trace }, current);
}
test("create and remove a complete sentence with an unnumbered continuation in both views", () => {
  for (const view of ["shared", "occurrences"]) {
    const added = change(yaml, view, (objects) => {
      const buyer = objects.find((o) => o.name === "buyer");
      objects.push(
        newActor,
        newObject,
        activity("a", "courier", "box", 8, "delivers"),
        activity("b", "box", buyer.id),
      );
    });
    const { source } = project(added, view);
    assert.deepEqual(source.sentences[2], {
      sequenceNumber: 8,
      workObjects: [{ name: "box" }],
      edges: [
        {
          from: { actor: "courier" },
          to: { workObject: "box" },
          label: "delivers",
        },
        { from: { workObject: "box" }, to: { actor: "buyer" } },
      ],
    });
    const removed = change(added, view, (objects) => {
      const ids = new Set(
        objects
          .filter((o) => ["courier", "box"].includes(o.name))
          .map((o) => o.id),
      );
      for (let i = objects.length - 1; i >= 0; i--)
        if (
          [objects[i].id, objects[i].source, objects[i].target].some((id) =>
            ids.has(id),
          )
        )
          objects.splice(i, 1);
    });
    assert.deepEqual(project(removed, view).source, project(yaml, view).source);
  }
});
test("a local occurrence resolves an existing parallel sentence and excludes its sibling", () => {
  const view = "occurrences";
  const updated = change(yaml, view, (objects) => {
    const last = objects.at(-1);
    objects.push(newObject, activity("more", last.target, "box", 7, "packs"));
  });
  const { source } = project(updated, view);
  assert.deepEqual(
    source.sentences[0],
    project(yaml, view).source.sentences[0],
  );
  assert.deepEqual(source.sentences[1].workObjects, [{ name: "box" }]);
  assert.equal(source.sentences[1].edges.length, 2);
});
test("refuse ambiguous additions, isolated objects, unsupported shapes and the final sentence deletion", () => {
  for (const edit of [
    (a) => a.push(newObject),
    (a) => a.push({ ...newActor, type: "domainStory:group" }),
    (a) => a.push(activity("x", a[0].id, a[2].id, 7)),
    (a) => a.push(activity("x", a[0].id, a[2].id)),
    (a) => a.push(activity("x", a[0].id, "absent", 8)),
    (a) => a.push(activity("x", a[0].id, a[1].id, 8)),
    (a) => a.splice(0),
  ])
    assert.throws(() => change(yaml, "occurrences", edit), /Cannot export/);
});
test("remove a declaration and adjacent arrows without shifting later edits", () => {
  const view = "occurrences";
  const text = yaml.replace("actors: [", "actors: [{name: buyer}, ");
  const output = change(text, view, (a) => {
    const buyer = a.find((o) => o.name === "buyer");
    a.splice(
      a.findIndex((o) => o.target === buyer.id),
      1,
    );
    a.splice(a.indexOf(buyer), 1);
    a.at(-1).name = "changed";
  });
  const { source } = project(output, view);
  assert.equal(source.sentences[0].edges.length, 1);
  assert.equal(source.sentences[1].edges[0].label, "changed");
  assert.deepEqual(source.actors, [{ name: "seller", groups: ["office"] }]);
});

test("live refresh remaps shifted parallel occurrences and protects unresolved pins", async () => {
  const initial = await importStory(yaml, "occurrences");
  const objects = JSON.parse(initial.contents).domainStory.businessObjects;
  const node = objects.find((o) => o.id.endsWith("_workObject_1_order"));
  node.x = 317;
  const previous = {
    source: initial.source,
    objects,
    pins: new Set([node.id]),
  };
  const inserted = yaml.replace(
    "sentences:",
    `sentences:
  - sequenceNumber: 6
    edges: [{from: {actor: seller}, to: {workObject: order}, label: enters}]`,
  );
  const result = await importStory(inserted, "occurrences", previous);
  const updated = JSON.parse(result.contents).domainStory.businessObjects;
  const shifted = updated.find((o) => o.id.endsWith("_workObject_2_order"));
  assert.equal(shifted.x, 317);
  assert.deepEqual([...result.pins], [shifted.id]);
  assert.deepEqual(
    updated.find((o) => o.id.endsWith("_2_0")).waypoints,
    objects.find((o) => o.id.endsWith("_1_0")).waypoints,
  );
  assert.ok(
    updated.filter((o) => o.source).every((o) => o.waypoints.length >= 2),
  );
  await assert.rejects(
    importStory(yaml.replaceAll("order", "receipt"), "occurrences", previous),
    /pinned node/,
  );
});

if (process.env.DSM_ESDM_EXPERIMENT_013) {
  test("inserting a first sentence preserves all 41 or 69 positions in experiment 013", async () => {
    const { readFileSync } = await import("node:fs");
    const text = readFileSync(
      process.env.DSM_ESDM_EXPERIMENT_013 +
        "/supplier-led-project-initiative.esdm.yaml",
      "utf8",
    );
    for (const view of ["shared", "occurrences"]) {
      const before = await importStory(text, view);
      const objects = JSON.parse(before.contents).domainStory.businessObjects;
      const nodes = objects.filter((o) => !o.source);
      assert.equal(nodes.length, view === "shared" ? 41 : 69);
      nodes[0].x += 37;
      const source = structuredClone(before.source);
      source.sentences.unshift({
        sequenceNumber: 100,
        edges: [
          {
            from: { actor: "preview-tester" },
            to: { workObject: "preview-object" },
            label: "uses",
          },
        ],
      });
      const result = await importStory(JSON.stringify(source), view, {
        source: before.source,
        objects,
        pins: new Set([nodes[0].id]),
      });
      const current = JSON.parse(result.contents).domainStory.businessObjects;
      const index = new Map(current.map((o) => [o.id, o]));
      for (const node of nodes) {
        const id = node.id.replace(
          /_workObject_(\d+)_/,
          (_, i) => "_workObject_" + (Number(i) + 1) + "_",
        );
        assert.equal(index.get(id).x, node.x);
        assert.equal(index.get(id).y, node.y);
      }
      assert.equal(result.pins.size, 1);
      assert.equal(current.length, objects.length + 3);
    }
  });
}

test("view UUIDs survive reviewed renames, reorder, renumber and a saved layout", async () => {
  const view = "occurrences";
  const first = await importStory(yaml, view);
  const objects = JSON.parse(first.contents).domainStory.businessObjects;
  const actor = objects.find((o) => o.name === "seller");
  const order = objects.find((o) => o.id.endsWith("_workObject_1_order"));
  const edge = objects.find((o) => o.id.endsWith("_1_0"));
  const uuid = (index, id) => index.elements.find((e) => e.id === id).uuid;
  const actorUid = uuid(first.identity, actor.id),
    orderUid = uuid(first.identity, order.id),
    edgeUid = uuid(first.identity, edge.id);
  const pins = new Set([actor.id, order.id]);
  actor.x = 151;
  order.x = 799;
  actor.name = "vendor";
  order.name = "request";
  const edited = exportStory(
    {
      text: yaml,
      view,
      trace: first.trace,
      baseline: JSON.parse(first.contents).domainStory,
    },
    { ...JSON.parse(first.contents).domainStory, businessObjects: objects },
  );
  const second = await importStory(edited, view, {
    identity: first.identity,
    objects,
    pins,
  });
  const live = JSON.parse(second.contents).domainStory.businessObjects;
  const changed = live.find((o) => o.name === "request");
  assert.equal(uuid(second.identity, changed.id), orderUid);
  assert.equal(changed.x, 799);
  assert(second.pins.has(changed.id));
  const saved = JSON.parse(
    JSON.stringify(capture(live, second.pins, second.identity)),
  );
  assert.equal(saved.schemaVersion, 2);
  assert.deepEqual((await restore(live, saved)).pins, second.pins);
  await assert.rejects(restore(objects, saved), /matching ESDM/);
  assert(!JSON.stringify(saved).includes("prepares"));
  const source = structuredClone(second.source);
  source.sentences.reverse();
  source.sentences[0].sequenceNumber = 1;
  const next = await importStory(JSON.stringify(source), view);
  const fresh = JSON.parse(next.contents).domainStory.businessObjects;
  const plan = await restore(fresh, saved, next.identity);
  const vendor = fresh.find((o) => o.name === "vendor"),
    request = fresh.find((o) => o.name === "request");
  const shifted = fresh.find((o) => o.id.endsWith("_0_0"));
  assert.equal(uuid(plan.identity, vendor.id), actorUid);
  assert.equal(uuid(plan.identity, request.id), orderUid);
  assert.equal(uuid(plan.identity, shifted.id), edgeUid);
  assert.equal(
    plan.identity.sentences[0].uuid,
    first.identity.sentences[1].uuid,
  );
  assert.deepEqual(plan.pins, new Set([vendor.id, request.id]));
  assert.equal(plan.positions.get(vendor.id).x, 151);
  assert.equal(plan.positions.get(request.id).x, 799);
  assert.deepEqual(plan.routes.get(shifted.id), edge.waypoints);
  assert(!edited.includes(actorUid));
  await assert.rejects(
    restore(fresh, saved, (await importStory(edited, "shared")).identity),
    /matching story/,
  );
  saved.identity.elements[0].uuid = saved.identity.elements[1].uuid;
  await assert.rejects(restore(fresh, saved, next.identity), /duplicate/);
});

test("a replacement or an ambiguous duplicate cannot inherit an occurrence pin", async () => {
  const draft = project(yaml, "occurrences").source;
  draft.sentences.shift();
  const first = await importStory(JSON.stringify(draft), "occurrences");
  const objects = JSON.parse(first.contents).domainStory.businessObjects;
  const pins = new Set([objects.find((o) => o.name === "order").id]);
  const saved = capture(objects, pins, first.identity);
  for (const replacement of [
    {
      ...draft,
      sentences: [
        {
          sequenceNumber: 7,
          edges: [
            {
              from: { actor: "buyer" },
              to: { workObject: "order" },
              label: "rejects",
            },
          ],
        },
      ],
    },
    { ...draft, sentences: [draft.sentences[0], draft.sentences[0]] },
  ]) {
    const text = JSON.stringify(replacement);
    await assert.rejects(
      importStory(text, "occurrences", {
        identity: first.identity,
        objects,
        pins,
      }),
      /pinned node/,
    );
    const clean = await importStory(text, "occurrences");
    await assert.rejects(
      restore(
        JSON.parse(clean.contents).domainStory.businessObjects,
        saved,
        clean.identity,
      ),
      /pinned node/,
    );
  }
});

if (process.env.DSM_ESDM_EXPERIMENT_013) {
  test("reverse all 47 sentences and retain both projections' UUIDs, pins and 90 routes", async () => {
    const { readFileSync } = await import("node:fs");
    const text = readFileSync(
      process.env.DSM_ESDM_EXPERIMENT_013 +
        "/supplier-led-project-initiative.esdm.yaml",
      "utf8",
    );
    for (const view of ["shared", "occurrences"]) {
      const before = await importStory(text, view);
      const objects = JSON.parse(before.contents).domainStory.businessObjects;
      const source = structuredClone(before.source);
      source.sentences.reverse();
      const pins = new Set(objects.filter((o) => !o.source).map((o) => o.id));
      const result = await importStory(JSON.stringify(source), view, {
        identity: before.identity,
        objects,
        pins,
      });
      assert.equal(result.identity.sentences.length, 47);
      assert.deepEqual(
        result.identity.sentences,
        before.identity.sentences.toReversed(),
      );
      assert.equal(result.pins.size, view === "shared" ? 41 : 69);
      const all = new Map(result.identity.elements.map((e) => [e.uuid, e]));
      const target = new Map(
        JSON.parse(result.contents).domainStory.businessObjects.map((o) => [
          o.id,
          o,
        ]),
      );
      const prior = new Map(objects.map((o) => [o.id, o]));
      let routes = 0;
      for (const item of before.identity.elements) {
        const match = all.get(item.uuid);
        assert(match);
        if (item.sentence !== undefined)
          assert.equal(match.sentence, 46 - item.sentence);
        const next = target.get(match.id);
        const old = prior.get(item.id);
        if (old.source) {
          assert.deepEqual(next.waypoints, old.waypoints);
          routes++;
        } else {
          assert(result.pins.has(next.id));
          assert.deepEqual([next.x, next.y], [old.x, old.y]);
        }
      }
      assert.equal(routes, 90);
    }
  });
}

import { draft, propose } from "./proposals.mjs";

test("proposals target parallel sentences by UUID and never mutate the original", async () => {
  const view = "occurrences";
  const first = await importStory(yaml, view);
  const baseline = JSON.parse(first.contents).domainStory;
  const origin = { ...first, text: yaml, baseline, view };
  const untouched = structuredClone(baseline);
  const identity = first.identity;
  const proposeBatch = (changes, pins = new Set()) =>
    propose(origin, identity, baseline, pins, changes);
  const label = {
    op: "change_label",
    edge: identity.elements.find((e) => e.kind === "edge" && e.sentence === 1)
      .uuid,
    label: "",
  };
  const drop = {
    op: "delete_sentence",
    sentenceId: identity.sentences[0].uuid,
  };
  const result = await proposeBatch([label, drop]);
  const source = project(result.text, view).source;
  assert.equal(source.sentences.length, 1);
  assert(!Object.hasOwn(source.sentences[0].edges[0], "label"));
  assert.deepEqual(source.actors, first.source.actors);
  const object = identity.elements.find(
    (e) => e.kind === "object" && e.sentence === 0,
  );
  await assert.rejects(proposeBatch([drop], new Set([object.id])), /pinned/);
  await assert.rejects(proposeBatch([label, label]), /duplicate edit/);
  await assert.rejects(
    proposeBatch([label, { ...drop, sentenceId: identity.sentences[1].uuid }]),
    /deleted sentence/,
  );
  await assert.rejects(
    proposeBatch([
      { op: "reconnect", edge: label.edge, side: "to", node: object.uuid },
    ]),
    /different sentence/,
  );
  await assert.rejects(
    proposeBatch([
      {
        op: "add_sentence",
        sentence: {
          sequenceNumber: 8,
          edges: [
            {
              from: { actor: "seller" },
              to: { actor: "buyer" },
              unknown: true,
            },
          ],
        },
      },
    ]),
    /unexpected property/,
  );
  assert.deepEqual(baseline, untouched);
});

test("first proposal creates standalone YAML and validates the sentence structure", () => {
  const edge = {
    from: { actor: "reader" },
    to: { workObject: "book" },
    label: "requests: one",
  };
  const proposal = {
    domain: "library",
    name: "checkout",
    sentences: [{ sequenceNumber: 1, edges: [edge] }],
  };
  const { source } = project(draft(proposal), "occurrences");
  assert.deepEqual(source.sentences, proposal.sentences);
  assert.equal(source.scope.domain, proposal.domain);
  assert.throws(() => draft({ ...proposal, name: "invalid title" }));
  assert.throws(() => draft({ ...proposal, sentences: [] }));
  assert.throws(() =>
    draft({ ...proposal, sentences: Array(51).fill(proposal.sentences[0]) }),
  );
  edge.from.workObject = "ambiguous";
  assert.throws(() => draft(proposal));
});

test("reviewed placement separates identical parallel sentences and preserves pins and metadata", async () => {
  for (const view of ["shared", "occurrences"]) {
    const text = yaml.replace(
      "label: prepares",
      "label: prepares\n        annotation: private",
    );
    const first = await importStory(text, view);
    const baseline = JSON.parse(first.contents).domainStory;
    const origin = { ...first, text, baseline, view };
    const identity = first.identity;
    const [a, b] = identity.sentences.map((s) => s.uuid);
    const pin = identity.elements.find((e) => e.kind === "object");
    const pins = new Set([pin.id]);
    const sentence = first.source.sentences[1];
    const replace = {
      op: "replace_sentence",
      sentenceId: a,
      sentence: {
        sequenceNumber: 7,
        edges: [
          first.source.sentences[0].edges[1],
          { ...sentence.edges[0], label: "checks" },
        ],
      },
    };
    const move = {
      op: "move_sentence",
      sentenceId: b,
      anchor: a,
      position: "before",
    };
    const insert = {
      op: "insert_sentence",
      anchor: b,
      position: "before",
      sentence,
    };
    const batch = (...changes) =>
      propose(origin, identity, baseline, pins, changes);
    const result = await batch(move, insert, replace);
    const accepted = await importStory(result.text, view, {
      identity,
      pins,
      objects: result.objects,
      order: result.order,
    });
    const rows = accepted.identity.sentences;
    assert.deepEqual(
      rows.slice(1).map((s) => s.uuid),
      [b, a],
    );
    assert(![a, b].includes(rows[0].uuid));
    assert.deepEqual(
      rows.map((s) => s.number),
      [7, 7, 7],
    );
    const last = accepted.source.sentences[2];
    assert.equal(last.workObjects[0].annotation, "draft");
    assert.equal(last.edges[1].annotation, "private");
    assert.equal(last.edges[1].label, "checks");
    assert(!Object.hasOwn(last.edges[0], "label"));
    const arrows = (index) =>
      index.elements.filter((e) => e.kind === "edge").map((e) => e.uuid);
    const [x, y, z] = arrows(identity);
    assert.deepEqual(arrows(accepted.identity).slice(1), [z, y, x]);
    const next = accepted.identity.elements.find((e) => e.uuid === pin.uuid);
    assert(accepted.pins.has(next.id));
    const coords = (story, id) => {
      const { x, y } = story.businessObjects.find((o) => o.id === id);
      return [x, y];
    };
    assert.deepEqual(
      coords(JSON.parse(accepted.contents).domainStory, next.id),
      coords(baseline, pin.id),
    );
    await assert.rejects(batch({ ...move, anchor: b }), /self/);
    await assert.rejects(
      batch({ ...move, anchor: "missing" }),
      /unknown sentence/,
    );
    await assert.rejects(
      batch(insert, { op: "delete_sentence", sentenceId: b }),
      /deleted anchor/,
    );
    await assert.rejects(
      batch(replace, { op: "change_label", edge: x, label: "new" }),
      /replace the same/,
    );
    await assert.rejects(
      batch({
        ...replace,
        sentence: { sequenceNumber: 1, edges: [last.edges[0]] },
      }),
      /lose edge metadata/,
    );
    const changed = await batch({
      op: "replace_sentence",
      sentenceId: b,
      sentence: {
        sequenceNumber: 13,
        edges: [{ from: { actor: "buyer" }, to: { actor: "seller" } }],
      },
    });
    const revised = await importStory(changed.text, view, {
      identity,
      pins,
      objects: changed.objects,
      order: changed.order,
    });
    assert.deepEqual(revised.identity.sentences[1], { number: 13, uuid: b });
    assert(!arrows(revised.identity).includes(z));
  }
});

test("repair YAML order 1–10, 13–20, 11–12, 21–22 in one review", async () => {
  const view = "occurrences";
  const numbers = Array.from({ length: 22 }, (_, i) => i + 1);
  const displaced = [...numbers];
  displaced.splice(18, 0, ...displaced.splice(10, 2));
  const text = draft({
    domain: "orders",
    name: "repair",
    sentences: displaced.map((sequenceNumber) => ({
      sequenceNumber,
      edges: [
        { from: { actor: "seller" }, to: { actor: "buyer" }, label: "reports" },
      ],
    })),
  });
  const first = await importStory(text, view);
  const baseline = JSON.parse(first.contents).domainStory;
  const { identity } = first;
  const id = (n) => identity.sentences.find((s) => s.number === n).uuid;
  const result = await propose(
    { ...first, text, baseline, view },
    identity,
    baseline,
    new Set(),
    [11, 12].map((n) => ({
      op: "move_sentence",
      sentenceId: id(n),
      anchor: id(13),
      position: "before",
    })),
  );
  const next = await importStory(result.text, view, {
    identity,
    objects: result.objects,
    order: result.order,
    pins: new Set(),
  });
  assert.deepEqual(
    next.identity.sentences,
    numbers.map((number) => ({ number, uuid: id(number) })),
  );
  assert.deepEqual(
    next.source.sentences,
    numbers.map((n) => first.source.sentences[displaced.indexOf(n)]),
  );
});
