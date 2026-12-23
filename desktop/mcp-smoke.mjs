import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const [, , binary, home] = process.argv;
assert(home && home !== process.env.HOME);
const dir = join(
  home,
  "Library/Application Support/io.github.verneri.domain-story-modeller",
);
const [file] = readdirSync(dir);
const { token } = JSON.parse(readFileSync(join(dir, file), "utf8"));
if (process.env.DSM_CODEX_EXPERIMENT === "1") {
  const { experiment } = await import("./codex-experiment.mjs");
  await experiment(home);
  process.exit(0);
}
const server = spawn(binary, ["--mcp"], {
  env: { ...process.env, HOME: home },
  stdio: ["pipe", "pipe", "inherit"],
});
const done = once(server, "exit");
const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]();
let id = 0;
function send(message) {
  server.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
}
async function request(method, params = {}) {
  send({ method, params, id: ++id });
  const { value } = await lines.next();
  assert(
    value && !value.includes(token),
    "Missing response or exposed session token",
  );
  const reply = JSON.parse(value);
  assert.equal(reply.id, id);
  assert.equal(reply.jsonrpc, "2.0");
  assert(!reply.error, JSON.stringify(reply.error));
  return reply.result;
}
async function tool(name, args = {}, failure = false) {
  const result = await request("tools/call", { name, arguments: args });
  assert.equal(result.isError, failure, JSON.stringify(result.content));
  return failure ? result.content[0].text : JSON.parse(result.content[0].text);
}
try {
  const init = await request("initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "dsm-test", version: "1" },
  });
  assert.equal(init.protocolVersion, "2025-11-25");
  send({ method: "notifications/initialized" });
  await request("ping");
  assert.equal((await request("tools/list")).tools.length, 7);
  assert.equal((await tool("dsm_status")).document, null);
  const text = `apiVersion: schema.esdm.io/domain-storytelling/v1
kind: domain-story
scope: {domain: orders}
name: mcp-preview
sentences:
  - sequenceNumber: 2
    edges: [{from: {actor: clerk}, to: {workObject: form}, label: reads}]
  - sequenceNumber: 1
    edges: [{from: {actor: clerk}, to: {workObject: form}, label: prepares}]
`;
  const { document } = await tool("dsm_open", {
    text,
    version: 1,
    view: "shared",
  });
  assert(document);
  const story = await tool("dsm_inspect", { document });
  assert.equal(story.elements.length, 4);
  assert.equal(story.sentences.length, 2);
  assert(
    story.elements.some((e) =>
      e.references.some((r) => r.path === "/sentences/1/edges/0"),
    ),
  );
  assert.equal((await tool("dsm_select", { document, index: 0 })).number, 2);
  assert.equal((await tool("dsm_replay", { document, index: 0 })).number, 1);
  await tool("dsm_fit", { document });
  const next = await tool("dsm_open", {
    document,
    text: text.replace("reads", "checks"),
    version: 2,
    view: "shared",
    incremental: true,
  });
  assert.notEqual(next.document, document);
  await tool("dsm_inspect", { document }, true);
  await tool("dsm_open", { document, text, version: 3 }, true);
  await tool("dsm_layout", { document: next.document });
  assert.equal((await tool("dsm_status")).document, next.document);
  console.log("MCP stdio, seven editor tools and stale preview checks passed");
} finally {
  server.stdin.end();
  assert.equal((await done)[0], 0);
}
