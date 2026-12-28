import { readFileSync } from "node:fs";
import { configure } from "./chain.mjs";
import { chromium } from "playwright-core";
import { build } from "esbuild";
import assert from "node:assert/strict";
import { parseDSLWithDiagnostics as parse } from "@miragon/wardley-dsl";
import {
  chain,
  initial,
  patch,
  restore,
  serialize,
  projection,
  evidence,
} from "./chain.mjs";
const source = process.env.DSM_AB_SOURCE
  ? readFileSync(process.env.DSM_AB_SOURCE, "utf8")
  : null;
configure(source ? JSON.parse(source) : null);
const [A, B] = chain.views;
const ratings = B.nodes.map((_, i) => [0.95 - i / 10, 0.12 + i / 10]);
const positioned = patch(
  initial(),
  chain.views.flatMap((v) =>
    v.nodes.map((n, i) => ({ view: v.id, id: n.id, position: ratings[i] })),
  ),
);
for (const v of chain.views) {
  const full = parse(projection(positioned, v).owm);
  assert.deepEqual(full.diagnostics, []);
  assert.equal(full.map.elements.length, v.nodes.length);
  assert.equal(full.map.edges.length, v.dependencies.length);
  assert.equal(projection(initial(), v).placed.size, 0);
  for (const item of [v, ...v.nodes, ...v.dependencies])
    for (const ref of item.sourceRefs) assert(evidence(ref).text);
}
const shared = A.nodes.find((n) => B.nodes.some((m) => m.id === n.id)).id;
const editA = { view: A.id, id: shared, position: [0, null] };
const partial = patch(initial(), [editA]);
assert.deepEqual(restore(serialize(partial)), partial);
assert.throws(() =>
  restore(serialize(partial).replace('"version": 1', '"version": 2')),
);
for (const changes of [
  [editA, editA],
  [{ ...editA, position: [1.1, 0] }],
  [{ ...editA, id: B.nodes[0].id }],
  [{ ...editA, necessity: "excluded" }],
])
  assert.throws(() => patch(initial(), changes));
const exclude = { view: B.id, id: B.dependencies[0].id, necessity: "excluded" };
assert.equal(
  parse(projection(patch(positioned, [exclude]), B).owm).map.edges.length,
  8,
);
const { outputFiles } = await build({
  entryPoints: ["../wardley.ts"],
  write: false,
  bundle: true,
  format: "iife",
  globalName: "dsm",
});
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1250, height: 840 },
  });
  page.on("pageerror", (error) => console.error(error.message.slice(0, 200)));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error(msg.text().slice(0, 200));
  });
  page.setDefaultTimeout(10000);
  await page.route("https://dsm.test/", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><body>" }),
  );
  await page.goto("https://dsm.test/");
  await page.addScriptTag({ content: outputFiles[0].text });
  await page.evaluate((source) => {
    window.workspace = dsm.wardleyWorkspace(async (method, args) => {
      if (method === "wardley_source") return source;
      if (args?.assessment) {
        if (method === "save_wardley") {
          window.ratings = args.contents;
          return true;
        }
        if (method === "open_wardley")
          return ["test.wardley.json", window.ratings];
      }
      if (method === "save_wardley") {
        window.saved = args.contents;
        return true;
      }
      if (method === "open_wardley") return ["review.owm", window.saved];
      throw Error("Unexpected native action");
    });
    workspace.route("wardley");
  }, source);
  const frame = page.frameLocator("iframe");
  await page.waitForSelector("#dsm-wardley[data-ready]");
  await frame.locator("#draft").click();
  const rpc = (method, params = {}) =>
    page.evaluate(
      ([method, params]) =>
        window.workspace.request("wardley." + method, params),
      [method, params],
    );
  const colA = frame.locator("[data-side=A]"),
    colB = frame.locator("[data-side=B]");
  assert.equal(await colA.locator(".claim").count(), 5);
  assert.equal(await colB.locator(".claim").count(), 9);
  const old = await rpc("compare");
  const inputsA = colA.locator("tbody input");
  for (const [i, n] of [0.93, 0.2, 0.65, 0.45, 0.45, 0.75].entries()) {
    await inputsA.nth(i).fill(String(n));
    await inputsA.nth(i).blur();
  }
  const inputs = colB.locator("tbody input");
  for (const [i, n] of ratings.slice(0, 3).flat().entries()) {
    await inputs.nth(i).fill(String(n));
    await inputs.nth(i).blur();
  }
  await assert.rejects(
    rpc("assess", { revision: old.revision, assessments: [editA] }),
    /Stale/,
  );
  const review = {
    revision: (await rpc("compare")).revision,
    assessments: [
      editA,
      { view: B.id, id: shared, position: [0.8, null] },
      exclude,
    ],
  };
  const receiptAB = await rpc("assess", review);
  assert(
    !JSON.stringify(await rpc("compare")).includes(receiptAB.withdrawalKey),
  );
  await assert.rejects(
    rpc("withdraw", { ...receiptAB, withdrawalKey: "wrong" }),
    /Invalid/,
  );
  assert((await rpc("withdraw", receiptAB)).withdrawn);
  await rpc("assess", review);
  await frame.locator("#ab-reject").click();
  assert.equal((await rpc("compare")).revision, review.revision);
  await rpc("assess", review);
  await frame.locator("#ab-apply").click();
  const after = await rpc("compare");
  assert.deepEqual(
    after.assessments.filter((r) => r.id === shared).map((r) => r.position),
    [
      [0, null],
      [0.8, null],
    ],
  );
  assert.equal(after.lastDecision.outcome, "accepted");
  await frame.locator("#ab-save").click();
  await page.waitForFunction(() => window.ratings);
  await colB.locator(".claim summary").first().click();
  await colB.locator("select").first().selectOption("necessary");
  await frame.locator("#ab-load").click();
  await frame.locator("#confirm button[value=discard]").click();
  await colB
    .locator("select")
    .first()
    .evaluate((s) => {
      if (s.value !== "excluded") throw Error("ratings not restored");
    });
  const claim = colA.locator(".claim").nth(1);
  await claim.locator("summary").first().click();
  assert((await claim.textContent()).includes(A.dependencies[1].reason));
  await claim.getByText(/^Sources ·/).click();
  await claim.locator("details details summary").last().click();
  await claim.locator("pre").last().waitFor();
  assert.equal(
    await claim.locator("pre").last().textContent(),
    evidence(A.dependencies[1].sourceRefs.at(-1)).text,
  );
  await colB.locator("select").first().selectOption("unassessed");
  await frame.locator("#ab-save").click();
  await frame.locator("#ab-notice").getByText("Assessments saved").waitFor();
  await colA
    .locator(".ab-map .djs-connection .djs-hit")
    .first()
    .click({ force: true });
  await colA.locator(".claim").first().locator("select").waitFor();
  if (process.env.DSM_AB_SCREENSHOT)
    await page.screenshot({ path: process.env.DSM_AB_SCREENSHOT });
  await colB.getByText("Edit OWM copy").click();
  await frame.locator("#ratings").waitFor({ state: "hidden" });
  await frame.locator("#exit").click();
  await frame.locator("#confirm button[value=cancel]").click();
  await frame.locator("#save").click();
  await page.waitForFunction(() => window.saved);
  const first = await page.evaluate(() => window.saved);
  const { map, diagnostics } = parse(first);
  assert.deepEqual(diagnostics, []);
  assert.equal(map.elements.length, 3);
  assert.equal(map.edges.length, 2);
  assert.equal(map.elements[1].position.visibility, 0.85);
  await frame.locator("#new").click();
  await frame.locator("output").getByText("Untitled").waitFor();
  await frame.locator("#open").click();
  await frame.locator("output").getByText("review.owm").waitFor();
  const prior = await rpc("inspect");
  const symbol = frame
    .locator(
      '[data-element-id="' + map.elements[2].id + '"] .djs-visual circle',
    )
    .first();
  const box = await symbol.boundingBox();
  assert(box);
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 180, y + 100, { steps: 15 });
  await page.mouse.up();
  await frame.locator("#save").click();
  await frame.locator("output").getByText("Copy saved").waitFor();
  const moved = parse(await page.evaluate(() => window.saved)).map;
  assert.notDeepEqual(moved.elements[2].position, map.elements[2].position);
  assert.deepEqual(moved.elements.slice(0, 2), map.elements.slice(0, 2));
  assert.deepEqual(moved.edges, map.edges);
  const current = await rpc("start");
  assert.notEqual(current.revision, prior.revision);
  const edit = {
    revision: current.revision,
    owm:
      current.owm.trimEnd() +
      "\ncomponent Test addition [0.45, 0.6]\n" +
      B.nodes[2].label +
      " -> Test addition\n",
  };
  await assert.rejects(
    rpc("propose", { ...edit, revision: prior.revision }),
    /Stale/,
  );
  await assert.rejects(
    rpc("propose", { ...edit, owm: "component X [4,5]" }),
    /Line/,
  );
  await assert.rejects(rpc("apply"), /Unsupported/);
  const receipt = await rpc("propose", edit);
  assert(receipt.queued);
  assert.equal(
    await frame.locator("#review .drawing .djs-container").count(),
    2,
  );
  const pending = await rpc("inspect");
  assert.equal(pending.owm, current.owm);
  assert(!JSON.stringify(pending).includes(receipt.withdrawalKey));
  await assert.rejects(rpc("propose", edit), /Finish/);
  await assert.rejects(
    rpc("withdraw", { ...receipt, withdrawalKey: "wrong" }),
    /Invalid/,
  );
  assert((await rpc("withdraw", receipt)).withdrawn);
  assert.equal((await rpc("inspect")).lastDecision.outcome, "withdrawn");
  await rpc("propose", edit);
  await assert.rejects(rpc("withdraw", receipt), /expired/);
  await frame.locator("#reject").click();
  assert.equal((await rpc("inspect")).lastDecision.outcome, "rejected");
  assert.equal((await rpc("inspect")).owm, current.owm);
  await rpc("propose", edit);
  for (const panel of ["first-child", "last-child"]) {
    const box = await frame
      .locator("#review section:" + panel + " .drawing .djs-container > svg")
      .boundingBox();
    assert(box && box.width > 200 && box.height > 150);
  }
  if (process.env.DSM_WARDLEY_SCREENSHOT)
    await page.screenshot({ path: process.env.DSM_WARDLEY_SCREENSHOT });
  await frame.locator("#apply").click();
  await frame.locator("#review").waitFor({ state: "hidden" });
  const accepted = await rpc("inspect");
  assert.equal(accepted.lastDecision.outcome, "accepted");
  assert.notEqual(accepted.revision, current.revision);
  assert.equal(parse(accepted.owm).map.edges.length, 3);
  assert.equal(
    parse(await page.evaluate(() => window.saved)).map.edges.length,
    2,
  );
  await assert.rejects(rpc("propose", edit), /Stale/);
  await frame.locator("#exit").click();
  await frame.locator("#confirm button[value=discard]").click();
  await page.waitForSelector("iframe", { state: "detached" });
  console.log(
    "Wardley placement, partial projection, discard guard, OWM copy, reopen, move, proposal, withdrawal, reject, apply and exit passed",
  );
} finally {
  await browser.close();
}
