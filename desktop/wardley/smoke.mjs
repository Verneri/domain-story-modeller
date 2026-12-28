import { chromium } from "playwright-core";
import { build } from "esbuild";
import assert from "node:assert/strict";
import { parseDSLWithDiagnostics as parse } from "@miragon/wardley-dsl";
import { chain, projection } from "./chain.mjs";
const ratings = chain.map((_, i) => [0.95 - i / 10, 0.12 + i / 10]);
assert.throws(() => projection([]));
assert.throws(() => projection([[0.5, NaN]]));
assert.throws(() => projection([[0.1, 1.1]]));
const full = parse(projection(ratings));
assert.deepEqual(full.diagnostics, []);
assert.equal(full.map.elements.length, 8);
assert.equal(full.map.edges.length, 9);
assert.equal(
  parse(projection([ratings[0], null, ratings[2]])).map.edges.length,
  1,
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
  await page.evaluate(() => {
    window.workspace = dsm.wardleyWorkspace(async (method, args) => {
      if (method === "save_wardley") {
        window.saved = args.contents;
        return true;
      }
      if (method === "open_wardley") return ["review.owm", window.saved];
      throw Error("Unexpected native action");
    });
    workspace.route("wardley");
  });
  const frame = page.frameLocator("iframe");
  await page.waitForSelector("#dsm-wardley[data-ready]");
  await frame.locator("#draft").click();
  const inputs = frame.locator("tbody input");
  for (const [i, n] of ratings.slice(0, 3).flat().entries())
    await inputs.nth(i).fill(String(n));
  await frame.getByText("Create map", { exact: true }).click();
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
  const rpc = (method, params = {}) =>
    page.evaluate(
      ([method, params]) =>
        window.workspace.request("wardley." + method, params),
      [method, params],
    );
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
      "\ncomponent Osaava tiimi [0.45, 0.6]\nKehityskyvykkyys -> Osaava tiimi\n",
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
