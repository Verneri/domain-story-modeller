// Exercise the registered MCP executable via Codex's local app-server.
// No model request or access to the user's running editor is needed.
import { project } from "./layout/esdm.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

export async function experiment(home) {
  const config = JSON.parse(
    execFileSync("codex", ["mcp", "get", "dsm", "--json"], {
      encoding: "utf8",
    }),
  );
  assert(config.enabled);
  const { command, args, type } = config.transport;
  assert.equal(type, "stdio");
  assert.equal(
    command,
    "/Applications/Domain Story Modeller.app/Contents/MacOS/domain-story-modeller",
  );
  assert.deepEqual(args, ["--mcp"]);
  // Copy only the DSM registration into a temporary profile. Discovery must
  // point at the hidden WebView's session, even when another editor is open.
  const profile = join(home, "codex");
  mkdirSync(profile);
  writeFileSync(
    join(profile, "config.toml"),
    `[mcp_servers.dsm]
command = ${JSON.stringify(command)}
args = ["--mcp"]
env = { HOME = ${JSON.stringify(home)} }
`,
  );
  const server = spawn("codex", ["app-server"], {
    cwd: home,
    env: { ...process.env, CODEX_HOME: profile, HOME: home },
    stdio: ["pipe", "pipe", "inherit"],
  });
  const lines = createInterface({ input: server.stdout })[
    Symbol.asyncIterator
  ]();
  let id = 0;
  function send(message) {
    server.stdin.write(JSON.stringify(message) + "\n");
  }
  async function request(method, params) {
    send({ id: ++id, method, params });
    for (;;) {
      const { value } = await lines.next();
      assert(value, "Codex disconnected");
      const reply = JSON.parse(value);
      if (reply.id !== id) continue;
      assert(!reply.error, JSON.stringify(reply.error));
      return reply.result;
    }
  }
  try {
    await request("initialize", {
      clientInfo: { name: "dsm-experiment", version: "1" },
      capabilities: { experimentalApi: true },
    });
    send({ method: "initialized" });
    const { thread } = await request("thread/start", {
      ephemeral: true,
      cwd: home,
      sandbox: "read-only",
    });
    const threadId = thread.id;
    const { data } = await request("mcpServerStatus/list", {
      threadId,
      serverName: "dsm",
    });
    assert.equal(data.length, 1);
    const tools = Object.keys(data[0].tools);
    assert.equal(tools.length, 14, JSON.stringify(data[0].toolsError));
    console.log("Codex discovered", tools.join(", "));
    async function call(tool, args = {}) {
      const result = await request("mcpServer/tool/call", {
        threadId,
        server: "dsm",
        tool,
        arguments: args,
      });
      assert(!result.isError, result.content[0].text);
      return JSON.parse(result.content[0].text);
    }
    const status = await call("dsm_status");
    assert.equal(status.document, null);
    assert(!status.dirty);
    const text = readFileSync(
      new URL("./examples/kirjastovaraus.esdm.yaml", import.meta.url),
      "utf8",
    );
    const draft = text
      .replaceAll("kirjastonhoitaja", "virkailija")
      .replace("lähettää", "ilmoittaa");
    const initial = draft.slice(0, draft.indexOf("  - sequenceNumber: 3"));
    const first = await call("dsm_open", { text: initial, version: 1 });
    const before = await call("dsm_inspect", { document: first.document });
    const nodes = before.elements.filter((e) => !e.source);
    assert.equal(nodes.length, 4);
    const customer = nodes.find((e) => e.name === "asiakas");
    const incoming = (story) =>
      story.elements.filter((e) => e.target === customer.id);
    assert.equal(incoming(before).length, 0);
    console.log("Two sentences, no incoming arrow for asiakas");
    const view = "occurrences";
    const addition = await call("dsm_add_sentence", {
      document: first.document,
      sentence: project(draft, view).source.sentences[2],
    });
    assert.equal(addition.queued, false);
    assert.deepEqual(
      project(addition.text, view).source,
      project(draft, view).source,
    );
    const { document } = await call("dsm_open", {
      text: addition.text,
      version: 2,
      document: first.document,
      incremental: true,
    });
    const after = await call("dsm_inspect", { document });
    assert.equal(after.sentences.length, 3);
    assert.equal(after.elements.length, 10);
    for (const node of nodes) {
      const current = after.elements.find((e) => e.id === node.id);
      assert.equal(current.x, node.x);
      assert.equal(current.y, node.y);
    }
    const [arrival] = incoming(after);
    assert.equal(
      after.elements.find((e) => e.id === arrival.source).name,
      "noutoilmoitus",
    );
    assert.equal(arrival.references[0].path, "/sentences/2/edges/1");
    const selection = await call("dsm_select", { document, index: 2 });
    assert(selection.ids.includes(arrival.id));
    const steps = [];
    for (const index of [0, 1, 2])
      steps.push((await call("dsm_replay", { document, index })).number);
    assert.deepEqual(steps, [1, 2, 3]);
    const proposal = await call("dsm_propose_changes", {
      document,
      changes: [
        {
          op: "rename_actor",
          actor: after.elements.find((e) => e.name === "virkailija").uuid,
          name: "kirjastonhoitaja",
        },
        {
          op: "change_label",
          edge: after.elements.find((e) => e.name === "ilmoittaa").uuid,
          label: "lähettää",
        },
      ],
    });
    assert.equal(proposal.queued, false);
    const yaml = proposal.text;
    const expected = project(text, view);
    assert.deepEqual(project(yaml, view).source, expected.source);
    const updated = await call("dsm_open", {
      document,
      text: yaml,
      version: 3,
      incremental: true,
    });
    const handle = { document: updated.document };
    await call("dsm_layout", handle);
    await call("dsm_fit", handle);
    const final = await call("dsm_inspect", handle);
    const byId = new Map(final.elements.map((e) => [e.id, e]));
    for (const element of expected.story.businessObjects) {
      const current = byId.get(element.id);
      assert.equal(current.name, element.name);
      if (element.source) {
        assert.equal(current.source, element.source);
        assert.equal(current.target, element.target);
        element.waypoints = current.waypoints;
      } else {
        element.x = current.x;
        element.y = current.y;
      }
    }
    console.log(
      "Actor references and activity label round-tripped through YAML and reopened",
    );
    assert.equal(final.elements.length, 10);
    const example = new URL("./examples/kirjastovaraus.egn", import.meta.url);
    if (process.env.DSM_WRITE_EXAMPLE === "1") {
      writeFileSync(
        example,
        JSON.stringify({ domainStory: expected.story }, null, 2) + "\n",
        { flag: "wx" },
      );
    }
    const saved = JSON.parse(readFileSync(example, "utf8"));
    assert.deepEqual(saved.domainStory, expected.story);
    console.log(
      "Pickup notice reaches asiakas, 4/4 positions retained before full layout, replay",
      steps,
    );
  } finally {
    server.stdin.end();
    server.kill();
  }
}
