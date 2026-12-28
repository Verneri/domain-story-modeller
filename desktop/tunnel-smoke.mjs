// Local in-memory tunnel only. No hosted tunnel ID, secret or running editor.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createInterface } from "node:readline";
const binary =
  process.env.DSM_MCP_BINARY ||
  "/Applications/Domain Story Modeller.app/Contents/MacOS/domain-story-modeller";
assert(!/['\n,]/.test(binary));
const proxy = spawn(
  process.env.TUNNEL_CLIENT || "tunnel-client",
  [
    "dev",
    "proxy",
    "--duration",
    "25s",
    "--print-json",
    "--mcp-command",
    `command='${binary}' --mcp,channel=main`,
    "--mcp-command",
    `command='${binary}' --mcp-read-only,channel=dsm`,
    "--mcp-command",
    `command='${binary}' --mcp-proposals,channel=review`,
  ],
  {
    env: {
      PATH: process.env.PATH,
      HOME: mkdtempSync(join(tmpdir(), "dsm-tunnel-")),
      MCP_STDIO_SEND_INITIALIZED_NOTIFICATION: "true",
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
const done = once(proxy, "exit");
let log = "";
proxy.stderr.on("data", (chunk) => (log = (log + chunk).slice(-2000)));
try {
  let info = "";
  for await (const line of createInterface({ input: proxy.stdout })) {
    info += line;
    if (line.trim().endsWith("}")) break;
  }
  assert(info, log);
  const { mcp_url: url } = JSON.parse(info);
  assert.equal(new URL(url).hostname, "127.0.0.1");
  let id = 0;
  async function rpc(path, method, params = {}) {
    const response = await fetch(url + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
      signal: AbortSignal.timeout(6000),
    });
    const text = await response.text();
    assert(response.ok, text);
    return JSON.parse(text);
  }
  for (const path of ["", "/dsm", "/review"]) {
    const init = await rpc(path, "initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "dsm-test", version: "1" },
    });
    assert.equal(
      init.result?.serverInfo.name,
      "domain-story-modeller",
      JSON.stringify(init),
    );
    const list = await rpc(path, "tools/list");
    assert(list.result, JSON.stringify(list));
    const names = list.result.tools.map((t) => t.name);
    if (path === "/review") {
      assert.deepEqual(
        names.sort(),
        [
          "dsm_status",
          "dsm_inspect",
          "dsm_wardley_start",
          "dsm_wardley_inspect",
          "dsm_wardley_compare",
          "dsm_wardley_assess",
          "dsm_wardley_propose",
          "dsm_wardley_withdraw",
          "dsm_replace_sentence",
          "dsm_insert_sentence",
          "dsm_move_sentence",
          "dsm_add_sentence",
          "dsm_change_label",
          "dsm_rename_actor",
          "dsm_reconnect",
          "dsm_delete_sentence",
          "dsm_propose_changes",
          "dsm_propose_story",
          "dsm_withdraw_proposal",
        ].sort(),
      );
      for (const [name, args] of [
        ["dsm_open", { text: "test", version: 1 }],
        ["dsm_layout", { document: "test" }],
        ["dsm_wardley_apply", {}],
        ["dsm_wardley_save", {}],
        ["dsm_apply", { document: "test" }],
        ["dsm_save", { document: "test" }],
      ]) {
        const denied = await rpc(path, "tools/call", { name, arguments: args });
        assert.equal(denied.error?.code, -32602);
      }
    } else if (path) assert.deepEqual(names, ["dsm_status", "dsm_inspect"]);
    else assert.equal(names.length, 24);
    console.log(path || "/main", names.length, "tools");
  }
  const denied = await rpc("/dsm", "tools/call", {
    name: "dsm_layout",
    arguments: { document: "test" },
  });
  assert.equal(denied.error?.code, -32602);
  const withdrawn = await rpc("/dsm", "tools/call", {
    name: "dsm_withdraw_proposal",
    arguments: { document: "new", proposal: "test", withdrawalKey: "test" },
  });
  assert.equal(withdrawn.error?.code, -32602);
  console.log("Read-only tunnel rejected layout and withdrawal");
} finally {
  proxy.kill();
  await done;
}
