import { readFileSync } from "node:fs";
import { fullLayout } from "./layout.mjs";

const path = process.argv[2];
if (!path) throw Error("Usage: node full.mjs input.egn > new.egn");
const input = JSON.parse(readFileSync(path, "utf8"));
const objects = input.domainStory?.businessObjects ?? input.dst;
const placed = await fullLayout(objects);
if (input.domainStory) input.domainStory.businessObjects = placed;
else input.dst = placed;
console.log(JSON.stringify(input, null, 2));
