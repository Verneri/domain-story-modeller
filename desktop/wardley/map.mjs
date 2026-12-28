import { installReview } from "./review.mjs";
import "diagram-js/assets/diagram-js.css";
import "@miragon/wardley-renderer/assets/wardley.css";
import { Modeler } from "@miragon/wardley-renderer";
import { parseDSLWithDiagnostics } from "@miragon/wardley-dsl";
import { chain, projection } from "./chain.mjs";

const el = (selector) => document.querySelector(selector);
const map = new Modeler({ container: el("#map") });
const output = el("output");
const blank = "title Untitled Map\n";
let invalidate;
let baseline,
  busy = false,
  file = "Untitled";
function text() {
  map.commitPendingEdits();
  return map.exportDSL();
}
function update() {
  if (baseline !== undefined)
    output.textContent = (map.exportDSL() === baseline ? "" : "● ") + file;
}
map.on("commandStack.changed", update);
function discard() {
  if (text() === baseline) return true;
  const dialog = el("#confirm");
  dialog.returnValue = "cancel";
  dialog.showModal();
  return new Promise(
    (resolve) =>
      (dialog.onclose = () => resolve(dialog.returnValue === "discard")),
  );
}
async function load(source, name, saved) {
  const { diagnostics } = parseDSLWithDiagnostics(source);
  if (diagnostics.length)
    throw Error("Line " + diagnostics[0].line + " · " + diagnostics[0].message);
  const { warnings } = await map.importDSL(source);
  invalidate?.();
  file = name;
  baseline = saved ? map.exportDSL() : null;
  update();
  if (warnings.length)
    output.textContent += " · " + warnings.length + " import warnings";
}
function host(action, contents) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = ({ data }) => {
      channel.port1.close();
      if (data.error) reject(Error(data.error));
      else resolve(data.result);
    };
    parent.postMessage({ action, contents }, "*", [channel.port2]);
  });
}
async function run(action) {
  if (busy) return;
  busy = true;
  try {
    if (action === "save") {
      const contents = text();
      if (await host("save", contents)) {
        baseline = contents;
        update();
        if (map.exportDSL() === baseline) output.textContent = "Copy saved";
      }
    } else if (action === "open") {
      if (!(await discard())) return;
      const result = await host("open");
      if (result) await load(result[1], result[0], true);
    } else if (action === "new") {
      if (await discard()) await load(blank, "Untitled", true);
    } else if (action === "exit") {
      if (await discard()) parent.postMessage({ action: "exit" }, "*");
    } else if (action === "draft") {
      el("#problem").textContent = "";
      el("#ratings").showModal();
    }
  } catch (e) {
    output.textContent = e.message;
  } finally {
    busy = false;
  }
}
for (const button of document.querySelectorAll("header button"))
  button.onclick = () => run(button.id);
window.addEventListener("message", (e) => {
  if (e.source === parent && !document.querySelector("dialog[open]"))
    run(e.data?.action);
});
for (const [i, [name, source, deps]] of chain.entries()) {
  const row = el("tbody").insertRow();
  const cell = row.insertCell();
  cell.textContent = name;
  const note = document.createElement("small");
  note.textContent = source;
  cell.append(note);
  row.insertCell().textContent = deps.map((j) => chain[j][0]).join(", ");
  for (const axis of ["visibility", "evolution"]) {
    const input = document.createElement("input");
    Object.assign(input, {
      type: "number",
      min: "0",
      max: "1",
      step: "any",
      required: i === 0,
    });
    input.setAttribute("aria-label", name + " " + axis);
    row.insertCell().append(input);
  }
}
el("#cancel").onclick = () => el("#ratings").close();
el("#ratings form").onsubmit = async (e) => {
  e.preventDefault();
  if (busy) return;
  busy = true;
  try {
    const source = projection(
      [...el("tbody").rows].map((row) => {
        const fields = [...row.querySelectorAll("input")];
        return fields.some((field) => field.value !== "")
          ? fields.map((field) => field.valueAsNumber)
          : null;
      }),
    );
    if (!(await discard())) return;
    await load(source, "Delivery strategy", false);
    el("#ratings").close();
  } catch (e) {
    el("#problem").textContent = e.message;
  } finally {
    busy = false;
  }
};
load(blank, file, true)
  .then(() => {
    invalidate = installReview(
      map,
      () => busy,
      (owm) => load(owm, file, false),
      update,
    );
    parent.postMessage({ action: "ready" }, "*");
  })
  .catch((e) => (output.textContent = e.message));
