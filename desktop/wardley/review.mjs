import { NavigatedViewer } from "@miragon/wardley-renderer";
import { parseDSLWithDiagnostics } from "@miragon/wardley-dsl";

export const id = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
const el = (s) => document.querySelector(s);

// Never commit an in-progress inline edit while answering a remote request.
export function installReview(map, isBusy, apply, update, ab) {
  const dialog = el("#review");
  const accept = el("#apply");
  const reject = el("#reject");
  let revision = id(),
    prior = map.exportDSL(),
    pending,
    lastDecision = null,
    preparing = false;
  const viewers = [];
  function invalidate() {
    revision = id();
  }
  map.on("commandStack.changed", invalidate);
  map.on("import.done", invalidate);
  function snapshot() {
    const owm = map.exportDSL();
    if (owm !== prior) {
      invalidate();
      prior = owm;
    }
    if (owm.length > 100000)
      throw Error("Map exceeds the MCP limit of 100000 characters.");
    return { owm, revision, proposal: pending?.proposal ?? null, lastDecision };
  }
  function finish(outcome) {
    if (pending) lastDecision = { proposal: pending.proposal, outcome };
    pending = undefined;
    dialog.close();
    for (const viewer of viewers.splice(0)) viewer.destroy();
    for (const block of dialog.querySelectorAll("pre,.drawing"))
      block.replaceChildren();
    update();
  }
  function decline() {
    if (pending && !preparing) finish("rejected");
  }
  reject.onclick = decline;
  dialog.oncancel = (e) => {
    e.preventDefault();
    decline();
  };
  dialog.onkeydown = (e) => e.stopPropagation();
  accept.onclick = async () => {
    if (!pending || preparing) return;
    preparing = true;
    try {
      if (pending.revision !== snapshot().revision)
        throw Error("The map changed. Request a fresh proposal.");
      await apply(pending.owm);
      invalidate();
      finish("accepted");
      el("output").textContent = "Proposal applied · Save copy to keep it";
    } catch (error) {
      finish("stale");
      el("output").textContent = error.message;
    } finally {
      preparing = false;
    }
  };
  async function propose({ revision: base, owm }) {
    if (pending || document.querySelector("dialog[open]"))
      throw Error("Finish the current review first.");
    const before = snapshot();
    if (base !== before.revision)
      throw Error("Stale revision. Inspect the map again.");
    if (
      typeof owm !== "string" ||
      !owm.trim() ||
      owm.length > 100000 ||
      owm === before.owm
    )
      throw Error(
        "Supply a changed, complete OWM map up to 100000 characters.",
      );
    const { diagnostics, map: next } = parseDSLWithDiagnostics(owm);
    if (diagnostics.length)
      throw Error(
        "Line " + diagnostics[0].line + " · " + diagnostics[0].message,
      );
    if (!next.elements.length)
      throw Error("Include at least one positioned map element.");
    preparing = true;
    try {
      accept.disabled = reject.disabled = true;
      dialog.showModal();
      dialog.scrollTop = 0;
      const sources = [before.owm, owm];
      for (const [i, panel] of [
        ...dialog.querySelectorAll("section"),
      ].entries()) {
        panel.querySelector("pre").textContent = sources[i];
        // Miragon removes its container on destroy. Give each review a
        // fresh mount so rejection or withdrawal keeps both panels intact.
        const container = document.createElement("div");
        container.style.cssText = "height:100%;width:100%;position:relative";
        panel.querySelector(".drawing").append(container);
        const viewer = new NavigatedViewer({ container });
        viewers.push(viewer);
        const { warnings } = await viewer.importDSL(sources[i]);
        if (i && warnings.length)
          throw Error("Resolve map import warnings before proposing.");
        const data = viewer.exportMap();
        panel.querySelector("small").textContent =
          data.elements.length + " elements · " + data.edges.length + " links";
      }
      if (snapshot().revision !== base)
        throw Error("Map changed during preview.");
      const proposal = id(),
        withdrawalKey = id();
      pending = { owm, revision: base, proposal, withdrawalKey };
      accept.disabled = reject.disabled = false;
      reject.focus();
      return {
        queued: true,
        proposal,
        withdrawalKey,
        revision: base,
        reviewIn: "Egon",
      };
    } catch (error) {
      finish("stale");
      throw error;
    } finally {
      preparing = false;
    }
  }
  async function request(method, params) {
    if (preparing || isBusy())
      throw Error("Wardley editor busy. Retry after the current action.");
    if (
      method === "wardley.compare" ||
      method === "wardley.assess" ||
      (method === "wardley.withdraw" && ab.reviewing)
    ) {
      if (
        pending ||
        document.querySelector("#map textarea,#map input:focus,#confirm[open]")
      )
        throw Error("Finish the current review first.");
      return ab.request(method, params);
    }
    if (method === "wardley.withdraw") {
      if (
        !pending ||
        pending.proposal !== params.proposal ||
        pending.withdrawalKey !== params.withdrawalKey
      )
        throw Error("Invalid or expired Wardley receipt.");
      finish("withdrawn");
      return { withdrawn: true, proposal: params.proposal };
    }
    if (
      document.querySelector(
        "#map textarea,#map input:focus, #ratings[open], #confirm[open]",
      )
    )
      throw Error("Finish the current Wardley edit first.");
    if (method === "wardley.inspect" || method === "wardley.start")
      return snapshot();
    if (method === "wardley.propose") return propose(params);
    throw Error("Unknown Wardley method.");
  }
  window.addEventListener("message", async (event) => {
    const port = event.ports[0];
    if (event.source !== parent || !port || !event.data?.method) return;
    try {
      port.postMessage({
        result: await request(event.data.method, event.data.params),
      });
    } catch (error) {
      port.postMessage({ error: error.message });
    } finally {
      port.close();
    }
  });
  return invalidate;
}
