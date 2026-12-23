import { test } from "node:test";
import assert from "node:assert/strict";
import { importStory, project } from "./esdm.mjs";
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
    const files = ["", "variants"].flatMap((dir) =>
      readdirSync(join(root, dir))
        .filter((file) => file.endsWith(".esdm.yaml"))
        .map((file) => join(root, dir, file)),
    );
    assert.ok(files.length >= 18);
    for (const file of files) {
      const input = readFileSync(file, "utf8");
      for (const view of ["shared", "occurrences"]) {
        const { contents, trace, source } = await importStory(input, view);
        const objects = JSON.parse(contents).domainStory.businessObjects;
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
