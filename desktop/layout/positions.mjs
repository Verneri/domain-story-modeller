import { readFileSync } from "node:fs";
import { place } from "./layout.mjs";

function objects(path) {
  const story = JSON.parse(readFileSync(path, "utf8"));
  return story.domainStory?.businessObjects ?? story.dst;
}
const [, , source, previous] = process.argv;
if (!source) throw Error("Usage: node positions.mjs source.egn [previous.egn]");
const result = await place(objects(source), previous ? objects(previous) : []);
console.log(JSON.stringify(Object.fromEntries(result), null, 2));
