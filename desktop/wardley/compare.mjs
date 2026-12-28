import { NavigatedViewer } from "@miragon/wardley-renderer";
import {
  chain,
  choices,
  evidence,
  excerpts,
  fixture,
  find,
  initial,
  names,
  patch,
  projection,
  restore,
  serialize,
} from "./chain.mjs";

const el = (s) => document.querySelector(s);
function add(parent, tag, text) {
  const child = document.createElement(tag);
  if (text !== undefined) child.textContent = text;
  parent.append(child);
  return child;
}
function title(v, item) {
  const label = (id) => v.nodes.find((n) => n.id === id).label;
  return item.label ?? label(item.from) + " → " + label(item.to);
}
const fmt = (row) =>
  row.position ? row.position.map((n) => n ?? "—").join(" / ") : row.necessity;

export function comparison({ host, discard, load, id }) {
  let rows = initial(),
    saved = serialize(rows),
    revision = id(),
    busy = false,
    pending,
    lastDecision = null;
  const dialog = el("#ratings"),
    notice = el("#ab-notice"),
    review = el("#assess");
  const panels = [];
  const dirty = () => saved !== serialize(rows);
  function refresh() {
    notice.textContent = dirty() ? "Unsaved ratings" : "";
    el("#draft").textContent = dirty() ? "● Compare A/B" : "Compare A/B";
  }
  function sources(parent, item) {
    const refs = add(parent, "details");
    add(refs, "summary", "Sources · " + item.sourceRefs.length);
    for (const ref of item.sourceRefs) {
      const source = evidence(ref);
      const citation = add(refs, "details");
      add(
        citation,
        "summary",
        source.path.split("/").pop() + " · line " + source.line,
      );
      add(citation, "pre", source.text);
      add(
        citation,
        "code",
        source.key +
          (source.revision
            ? "\nhttps://github.com/Verneri/esdm-linkml/blob/" +
              source.revision +
              "/" +
              source.path +
              "#L" +
              source.line
            : ""),
      );
    }
  }
  function change(edit) {
    if (busy || pending) return;
    try {
      rows = patch(rows, [edit]);
      revision = id();
      refresh();
      paint();
    } catch (error) {
      notice.textContent = error.message;
    }
  }
  function panel(v, index) {
    const article = add(el("#ab-columns"), "article");
    article.dataset.side = index ? "B" : "A";
    const head = add(article, "div");
    head.className = "ab-head";
    add(head, "h3", names[index]);
    const count = add(head, "span");
    const use = add(head, "button", "Edit OWM copy");
    use.onclick = () =>
      run(async () => {
        const result = projection(rows, v);
        if (!result.anchored) throw Error("Rate the customer need first.");
        if (!(await discard())) return;
        await load(result.owm, names[index], false);
        dialog.close();
      });
    const graph = add(article, "div");
    graph.className = "ab-map";
    const empty = add(
      graph,
      "p",
      "Enter both coordinates to place a candidate.",
    );
    const mount = add(graph, "div");
    mount.style.cssText = "height:100%;position:relative";
    const viewer = new NavigatedViewer({ container: mount });
    const scroll = add(article, "div");
    scroll.className = "ab-scroll";
    const table = add(scroll, "table");
    const header = table.createTHead().insertRow();
    for (const h of ["Need and components", "Visibility", "Evolution"])
      add(header, "th", h);
    const body = table.createTBody();
    const controls = [],
      targets = new Map(),
      drawingIds = new Map();
    viewer.on("element.click", ({ element }) => {
      const target = targets.get(drawingIds.get(element.id));
      if (!target) return;
      target.open = true;
      target.scrollIntoView({ block: "nearest" });
      target.querySelector("summary").focus({ preventScroll: true });
    });
    for (const n of v.nodes) {
      const tr = body.insertRow(),
        cell = tr.insertCell();
      add(cell, "strong", n.label);
      const shared = chain.views.every((other) =>
        other.nodes.some((x) => x.id === n.id),
      );
      add(
        cell,
        "small",
        n.id === v.anchorNeed
          ? "Customer need"
          : shared
            ? "Shared candidate · rated separately"
            : "",
      );
      sources(cell, n);
      targets.set(n.id, cell.querySelector("details"));
      const fields = ["Visibility", "Evolution"].map((axis) => {
        const input = add(tr.insertCell(), "input");
        Object.assign(input, {
          type: "number",
          min: "0",
          max: "1",
          step: "any",
          placeholder: "—",
        });
        input.setAttribute(
          "aria-label",
          names[index] + " " + n.label + " " + axis,
        );
        input.onchange = () => {
          if (!input.checkValidity()) {
            input.reportValidity();
            input.value =
              find(rows, v, n.id).position[fields.indexOf(input)] ?? "";
            notice.textContent = "Invalid value. Previous rating restored.";
            return;
          }
          change({
            view: v.id,
            id: n.id,
            position: fields.map((f) =>
              f.value === "" ? null : f.valueAsNumber,
            ),
          });
        };
        return input;
      });
      controls.push(() => {
        const row = find(rows, v, n.id);
        fields.forEach((f, i) => (f.value = row.position[i] ?? ""));
        tr.classList.toggle("placed", !row.position.includes(null));
      });
    }
    add(scroll, "h4", "Dependency candidates · " + v.dependencies.length);
    for (const d of v.dependencies) {
      const details = add(scroll, "details");
      details.className = "claim";
      targets.set(d.id, details);
      const summary = add(details, "summary");
      const select = add(details, "select");
      select.setAttribute("aria-label", title(v, d));
      for (const value of choices) add(select, "option", value);
      select.onchange = () =>
        change({ view: v.id, id: d.id, necessity: select.value });
      add(details, "p", d.reason);
      sources(details, d);
      controls.push(() => {
        select.value = find(rows, v, d.id).necessity;
        summary.textContent = title(v, d) + " · " + select.value;
      });
    }
    sources(scroll, v);
    let render = Promise.resolve();
    return () => {
      for (const control of controls) control();
      const { placed, links, anchored, owm } = projection(rows, v);
      use.disabled = !anchored;
      empty.hidden = placed.size > 0;
      count.textContent = v.nodes.length - placed.size + " unplaced";
      render = render
        .then(async () => {
          drawingIds.clear();
          await viewer.importDSL(owm);
          const data = viewer.exportMap();
          const ids = [...placed.keys()];
          data.elements.forEach((element, i) =>
            drawingIds.set(element.id, ids[i]),
          );
          data.edges.forEach((edge, i) => drawingIds.set(edge.id, links[i]));
        })
        .catch((error) => {
          notice.textContent = error.message;
        });
    };
  }
  function paint() {
    if (!dialog.open) return;
    if (!panels.length) chain.views.forEach((v, i) => panels.push(panel(v, i)));
    for (const render of panels) render();
  }
  function show() {
    if (!dialog.open) dialog.showModal();
    refresh();
    paint();
  }
  async function run(fn) {
    if (busy || pending) return;
    busy = true;
    try {
      await fn();
    } catch (error) {
      notice.textContent = error.message;
    } finally {
      busy = false;
    }
  }
  el("#ab-save").onclick = () =>
    run(async () => {
      const contents = serialize(rows);
      if (await host("saveRatings", contents)) {
        saved = contents;
        refresh();
        notice.textContent = "Assessments saved";
      }
    });
  el("#ab-load").onclick = () =>
    run(async () => {
      if (dirty() && !(await discard(true))) return;
      const file = await host("openRatings");
      if (!file) return;
      rows = restore(file[1]);
      revision = id();
      saved = serialize(rows);
      refresh();
      paint();
    });
  el("#ab-back").onclick = () => {
    if (!busy && !pending) dialog.close();
  };
  dialog.oncancel = (e) => {
    if (busy || pending) e.preventDefault();
  };
  function finish(outcome) {
    lastDecision = { proposal: pending.proposal, outcome };
    pending = undefined;
    review.close();
    el("#ab-list").replaceChildren();
    refresh();
    paint();
  }
  el("#ab-reject").onclick = () => finish("rejected");
  review.oncancel = (e) => {
    e.preventDefault();
    finish("rejected");
  };
  el("#ab-apply").onclick = () => {
    if (revision !== pending.revision) return finish("stale");
    rows = pending.next;
    revision = id();
    finish("accepted");
  };
  function request(method, params) {
    if (busy) throw Error("Finish the local comparison operation.");
    if (method === "wardley.compare")
      return {
        revision,
        chain,
        excerpts,
        fixture,
        names,
        assessments: rows,
        proposal: pending?.proposal ?? null,
        lastDecision,
      };
    if (method === "wardley.withdraw") {
      if (
        !pending ||
        params.proposal !== pending.proposal ||
        params.withdrawalKey !== pending.withdrawalKey
      )
        throw Error("Invalid or expired Wardley receipt.");
      finish("withdrawn");
      return { withdrawn: true, proposal: params.proposal };
    }
    if (method !== "wardley.assess" || pending || el("#ratings input:focus"))
      throw Error("Finish the current review first.");
    if (revision !== params.revision)
      throw Error("Stale comparison. Call dsm_wardley_compare again.");
    const next = patch(rows, params.assessments);
    const list = el("#ab-list");
    list.replaceChildren();
    for (const [i, row] of next.entries()) {
      if (fmt(row) === fmt(rows[i])) continue;
      const v = chain.views.find((v) => v.id === row.view);
      const item = [...v.nodes, ...v.dependencies].find((x) => x.id === row.id);
      const entry = add(list, "article");
      add(
        entry,
        "strong",
        names[chain.views.indexOf(v)] + " · " + title(v, item),
      );
      add(entry, "div", fmt(rows[i]) + " → " + fmt(row));
      if (item.reason) add(entry, "p", item.reason);
      sources(entry, item);
    }
    if (!list.children.length) throw Error("No assessment changes.");
    show();
    review.showModal();
    const proposal = id(),
      withdrawalKey = id();
    pending = { revision, proposal, withdrawalKey, next };
    return {
      queued: true,
      proposal,
      withdrawalKey,
      revision,
      reviewIn: "Egon",
    };
  }
  return {
    show,
    dirty,
    request,
    get reviewing() {
      return !!pending;
    },
  };
}
