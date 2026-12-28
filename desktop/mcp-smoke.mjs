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
  assert.equal((await request("tools/list")).tools.length, 24);
  assert.equal((await tool("dsm_status")).document, null);
  const text = `apiVersion: schema.esdm.io/domain-storytelling/v1
kind: domain-story
scope: {domain: orders}
name: mcp-preview
actors: [{name: reviewer}]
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
  assert.equal(story.elements.length, 5);
  assert.equal(story.sentences.length, 2);
  assert(
    story.elements.some((e) =>
      e.references.some((r) => r.path === "/sentences/1/edges/0"),
    ),
  );
  const actor = story.elements.find((o) => o.name === "clerk").uuid;
  const node = story.elements.find((o) => o.name === "reviewer").uuid;
  const edge = story.elements.find((o) => o.name === "reads").uuid;
  const sentenceId = story.sentences[1].uuid;
  const sentence = {
    sequenceNumber: 3,
    edges: [
      { from: { actor: "reviewer" }, to: { actor: "clerk" }, label: "returns" },
    ],
  };
  for (const [name, args, word] of [
    ["dsm_replace_sentence", { sentenceId, sentence }, "returns"],
    [
      "dsm_insert_sentence",
      { anchor: sentenceId, position: "after", sentence },
      "returns",
    ],
    [
      "dsm_move_sentence",
      { sentenceId, anchor: story.sentences[0].uuid, position: "before" },
      "prepares",
    ],
    ["dsm_add_sentence", { sentence }, "returns"],
    ["dsm_change_label", { edge, label: "verifies" }, "verifies"],
    ["dsm_rename_actor", { actor, name: "seller" }, "seller"],
    ["dsm_reconnect", { edge, side: "from", node }, "actor: reviewer"],
    ["dsm_delete_sentence", { sentenceId }, "reads"],
    [
      "dsm_propose_changes",
      {
        changes: [
          { op: "change_label", edge, label: "checked" },
          { op: "delete_sentence", sentenceId },
        ],
      },
      "checked",
    ],
  ]) {
    const proposal = await tool(name, { document, ...args });
    assert.equal(proposal.queued, false);
    assert(proposal.text.includes(word));
    if (name === "dsm_reconnect")
      assert.equal(proposal.text.match(/actor: reviewer/g).length, 1);
    if (name === "dsm_move_sentence")
      assert(
        proposal.text.indexOf("prepares") < proposal.text.indexOf("reads"),
      );
    if (
      name === "dsm_delete_sentence" ||
      name === "dsm_replace_sentence" ||
      args.changes
    )
      assert(!proposal.text.includes("prepares"));
  }
  await tool("dsm_change_label", { document, edge: actor, label: "bad" }, true);
  assert.deepEqual(await tool("dsm_inspect", { document }), story);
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
  await tool("dsm_wardley_inspect", {}, true);
  const start = await tool("dsm_wardley_start");
  assert(start.revision);
  const wardley = {
    revision: start.revision,
    owm: "title Review\nanchor Customer [0.9, 0.3]\ncomponent Service [0.5, 0.4]\nCustomer -> Service",
  };
  await tool("dsm_wardley_propose", { ...wardley, revision: "stale" }, true);
  const offer = await tool("dsm_wardley_propose", wardley);
  assert(offer.queued);
  const inspect = await tool("dsm_wardley_inspect");
  assert.equal(inspect.owm, start.owm);
  assert.equal(inspect.proposal, offer.proposal);
  assert(!JSON.stringify(inspect).includes(offer.withdrawalKey));
  await tool(
    "dsm_wardley_withdraw",
    { proposal: offer.proposal, withdrawalKey: "wrong" },
    true,
  );
  assert(
    (
      await tool("dsm_wardley_withdraw", {
        proposal: offer.proposal,
        withdrawalKey: offer.withdrawalKey,
      })
    ).withdrawn,
  );
  assert.equal(
    (await tool("dsm_wardley_inspect")).lastDecision.outcome,
    "withdrawn",
  );
  assert.equal((await tool("dsm_status")).document, next.document);
  const comparison = await tool("dsm_wardley_compare");
  const [a, b] = comparison.chain.views;
  assert.equal(a.nodes.length, 6);
  assert.equal(b.dependencies.length, 9);
  const assessment = {
    revision: comparison.revision,
    assessments: [{ view: a.id, id: a.nodes[0].id, position: [0.9, null] }],
  };
  await tool("dsm_wardley_assess", { ...assessment, revision: "stale" }, true);
  const rating = await tool("dsm_wardley_assess", assessment);
  assert(rating.queued);
  assert(
    (
      await tool("dsm_wardley_withdraw", {
        proposal: rating.proposal,
        withdrawalKey: rating.withdrawalKey,
      })
    ).withdrawn,
  );
  assert.equal(
    (await tool("dsm_wardley_compare")).lastDecision.outcome,
    "withdrawn",
  );
  console.log(
    "MCP stdio, twenty-four editor tools and stale preview checks passed",
  );
} finally {
  server.stdin.end();
  assert.equal((await done)[0], 0);
}
