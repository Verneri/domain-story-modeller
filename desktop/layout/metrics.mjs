import { readFileSync } from "node:fs";
for (const path of process.argv.slice(2)) {
  const input = JSON.parse(readFileSync(path, "utf8"));
  const objects = input.domainStory?.businessObjects ?? input.dst;
  const horizontal = [],
    vertical = [];
  let length = 0,
    bends = 0,
    crossings = 0;
  for (const { id, waypoints } of objects.filter((o) => o.source)) {
    bends += waypoints.length - 2;
    for (let i = 1; i < waypoints.length; i++) {
      const a = waypoints[i - 1],
        b = waypoints[i];
      if (a.x !== b.x && a.y !== b.y) throw Error("Diagonal in " + id);
      length += Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      (a.y === b.y ? horizontal : vertical).push({ id, a, b });
    }
  }
  const between = (x, a, b) => Math.min(a, b) < x && x < Math.max(a, b);
  for (const h of horizontal)
    for (const v of vertical) {
      if (
        h.id !== v.id &&
        between(h.a.y, v.a.y, v.b.y) &&
        between(v.a.x, h.a.x, h.b.x)
      )
        crossings++;
    }
  console.log({ path, length, bends, crossings });
}
