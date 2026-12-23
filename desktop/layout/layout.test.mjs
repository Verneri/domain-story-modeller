import { test } from "node:test";
import assert from "node:assert/strict";
import { fullLayout, place } from "./layout.mjs";

const actor = (id) => ({ id, type: "domainStory:actorPerson", name: id });
const edge = (id, source, target, number) => ({
  id,
  type: "domainStory:activity",
  source,
  target,
  number,
});
const story = [
  actor("a"),
  actor("b"),
  edge("first", "a", "b", 1),
  edge("second", "a", "b", 2),
  edge("back", "b", "a", 3),
  { version: "4.0.0" },
];
test("fixed order and seed give repeatable parallel edges and cycles", async () => {
  const result = await fullLayout(story);
  assert.deepEqual(result, (await fullLayout(story.toReversed())).reverse());
  assert.deepEqual(result, await fullLayout(result));
  assert.deepEqual(result.at(-1), story.at(-1));
  assert.notDeepEqual(result[2].waypoints, result[3].waypoints);
  for (const { waypoints } of result.filter((o) => o.source)) {
    assert.ok(waypoints.length >= 2);
    for (let i = 1; i < waypoints.length; i++) {
      const a = waypoints[i - 1],
        b = waypoints[i];
      assert.ok(a.x === b.x || a.y === b.y);
    }
  }
});
test("incremental placement retains manual coordinates and separates new occurrences", async () => {
  const old = [
    { ...actor("a"), x: 153, y: 289 },
    { ...actor("b"), x: 480, y: 285 },
  ];
  const next = [
    ...story,
    ...["one", "two"].flatMap((id, i) => [
      { id, type: "domainStory:workObjectDocument", name: "Order" },
      edge("edge-" + id, "a", id, 4 + i),
    ]),
  ];
  const positions = await place(next, old);
  for (const { id, x, y } of old) assert.deepEqual(positions.get(id), { x, y });
  for (const id of ["one", "two"])
    for (const [key, p] of positions)
      if (id !== key) {
        const n = positions.get(id);
        assert.ok(Math.abs(n.x - p.x) >= 320 || Math.abs(n.y - p.y) >= 320);
      }
  assert.deepEqual(positions, await place(next.toReversed(), old));
});
test("invalid references, groups and duplicate ids surface explicitly", async () => {
  await assert.rejects(place([...story, actor("a")]), /Duplicate/);
  await assert.rejects(
    place([actor("a"), edge("link", "a", "b", 1)]),
    /endpoint/,
  );
  await assert.rejects(
    place([{ id: "g", type: "domainStory:group" }]),
    /Unsupported/,
  );
});

import { arrange, capture, restore } from "./sidecar.mjs";

test("layout JSON restores off-grid pins and routes independently of labels", async () => {
  const input = (await fullLayout(story)).filter((o) => o.id);
  const a = input[0];
  a.x = 153;
  a.y = -7;
  const data = JSON.parse(JSON.stringify(capture(input, new Set(["a"]))));
  assert.equal("name" in data.nodes[0], false);
  const changed = input.map((o) => ({
    ...o,
    name: "Renamed",
    ...(o.source ? {} : { x: 0, y: 0 }),
  }));
  const next = [...changed, actor("c"), edge("new", "a", "c", 3)];
  const plan = await restore(next, data);
  assert.deepEqual(plan.positions.get("a"), { x: 153, y: -7 });
  assert.equal(plan.positions.size, 3);
  assert.deepEqual(plan.pins, new Set(["a"]));
  assert.deepEqual(plan.routes.get("first"), input[2].waypoints);
  assert.equal(plan.routes.size, 3);
  const pinned = await arrange(input, plan.pins);
  assert.deepEqual(pinned.positions.get("a"), { x: 153, y: -7 });
  assert.notDeepEqual((await arrange(input, new Set())).positions.get("a"), {
    x: 153,
    y: -7,
  });
  const reconnected = await restore(
    next.map((o) => (o.id === "first" ? { ...o, target: "c" } : o)),
    data,
  );
  assert.equal(reconnected.routes.has("first"), false);
});

test("reject malformed or unrelated layouts before moving nodes", async () => {
  const input = (await fullLayout(story)).filter((o) => o.id);
  const data = capture(input, new Set());
  await assert.rejects(restore([actor("other")], data), /matching/);
  await assert.rejects(
    restore(input, { ...data, schemaVersion: 9 }),
    /version/,
  );
  await assert.rejects(
    restore(input, { ...data, nodes: data.nodes.concat(data.nodes) }),
    /duplicate/,
  );
  data.nodes[0].x = null;
  await assert.rejects(restore(input, data), /node/);
  data.nodes[0].x = 0;
  data.edges[0].waypoints = [];
  await assert.rejects(restore(input, data), /route/);
});
