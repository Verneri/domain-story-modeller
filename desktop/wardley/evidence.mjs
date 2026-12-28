// Rebuild source excerpts from a local checkout, verifying each pinned blob.
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import assert from "node:assert/strict";
const chain = JSON.parse(readFileSync(process.argv[3], "utf8"));
const fixture = process.argv[4];
assert(/^[a-f0-9]{40}$/.test(fixture));
const files = {};
for (const [key, source] of Object.entries(chain.sources)) {
  const path = join(process.argv[2], source.path);
  assert.equal(
    execFileSync("git", ["hash-object", path], { encoding: "utf8" }).trim(),
    source.gitBlob,
  );
  files[key] = readFileSync(path, "utf8").split("\n");
}
const entries = {};
for (const view of chain.views)
  for (const node of [view, ...view.nodes, ...view.dependencies]) {
    for (const ref of node.sourceRefs) {
      const lines = files[ref.source];
      let start, end;
      if (ref.subject) {
        const subject = "s:" + ref.subject.split("#")[1] + " ";
        start = lines.findIndex((line) => line.startsWith(subject));
        end = lines.findIndex((line, i) => i > start && /^\S/.test(line));
      } else if (ref.heading) {
        start = lines.indexOf(ref.heading);
        end = lines.findIndex((line, i) => i > start && line.startsWith("#"));
      } else {
        assert.equal(ref.documentIndex, 0);
        const positions = lines.flatMap((line, i) =>
          /^  - sequenceNumber:/.test(line) ? [i] : [],
        );
        const index = Number(ref.jsonPointer.match(/^\/sentences\/(\d+)$/)[1]);
        start = positions[index];
        end = positions[index + 1] ?? lines.length;
        assert.equal(
          lines[start]?.trim(),
          "- sequenceNumber: " + ref.sequenceNumber,
        );
      }
      assert(start >= 0, JSON.stringify(ref));
      const text = lines
        .slice(start, end < 0 ? undefined : end)
        .join("\n")
        .trim();
      entries[
        ref.source + ":" + (ref.subject ?? ref.heading ?? ref.jsonPointer)
      ] = {
        line: start + 1,
        text: text.length > 750 ? text.slice(0, 747) + "…" : text,
      };
    }
  }
writeFileSync(
  process.argv[5],
  JSON.stringify(
    {
      fixture,
      chain,
      excerpts: entries,
      names: ["A · Staffing", "B · Delivery"],
    },
    null,
    2,
  ) + "\n",
  { flag: "wx", mode: 0o600 },
);
console.log(Object.keys(entries).length, "source excerpts verified");
