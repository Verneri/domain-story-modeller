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
