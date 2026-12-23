import { updateIndex } from "./identity.mjs";
import { arrange, capture, restore } from "./sidecar.mjs";

const stacks = new WeakSet();
function apply(modeler, plan) {
  const registry = modeler.get("elementRegistry");
  const modeling = modeler.get("modeling");
  const stack = modeler.get("commandStack");
  const moves = [];
  for (const [id, pos] of plan.positions) {
    const shape = registry.get(id);
    const delta = { x: pos.x - shape.x, y: pos.y - shape.y };
    if (delta.x || delta.y) {
      // Only ask Egon to repair connections without an explicit route.
      const layout = [...shape.incoming, ...shape.outgoing].some(
        (edge) => !plan.routes.has(edge.id),
      );
      moves.push({ shape, delta, layout });
    }
  }
  const routes = Array.from(plan.routes, ([id, points]) => ({
    edge: registry.get(id),
    points,
  }));
  if (!stacks.has(stack)) {
    // diagram-js groups nested commands in preExecute into one undo step.
    stack.register("desktop.layout", {
      preExecute(ctx) {
        for (const { shape, delta, layout } of ctx.moves)
          modeling.moveShape(shape, delta, undefined, { layout });
        for (const { edge, points } of ctx.routes)
          modeling.updateWaypoints(edge, points);
      },
      execute() {},
      revert() {},
    });
    stacks.add(stack);
  }
  if (moves.length || routes.length)
    stack.execute("desktop.layout", { moves, routes });
  modeler.get("canvas").zoom("fit-viewport");
}

export class EditorLayout {
  pins = new Set();
  mark(modeler, pins) {
    const canvas = modeler.get("canvas");
    for (const id of this.pins) {
      if (modeler.get("elementRegistry").get(id))
        canvas.removeMarker(id, "desktop-pin");
    }
    this.pins = pins;
    for (const id of pins) {
      if (modeler.get("elementRegistry").get(id))
        canvas.addMarker(id, "desktop-pin");
    }
  }

  async run(action, modeler, objects, invoke, filename, unchanged) {
    const index =
      this.identity && ["saveLayout", "loadLayout"].includes(action)
        ? await updateIndex(this.identity, objects)
        : undefined;
    // Unexported graphical additions have no ESDM source trace yet.
    const complete = index && index.elements.length === objects.length;
    const data = capture(objects, this.pins, complete ? index : undefined);
    if (action === "pin" || action === "unpin") {
      const selection = new Set(
        modeler
          .get("selection")
          .get()
          .map((o) => o.id),
      );
      const selected = data.nodes.filter((o) => selection.has(o.id));
      if (!selected.length)
        throw Error("Select an actor or a work object first");
      const pins = new Set(this.pins);
      for (const { id } of selected) {
        if (action === "pin") pins.add(id);
        else pins.delete(id);
      }
      this.mark(modeler, pins);
      return (
        "Pinned nodes: " + pins.size + ". Use Save Layout As to keep pins."
      );
    }
    if (action === "saveLayout") {
      const saved = await invoke("save_layout", {
        name: filename,
        contents: JSON.stringify(data, null, 2),
      });
      if (!saved) return "";
      return index && !complete
        ? "Layout saved using EGN IDs. Reimport the edited YAML for persistent view identities."
        : "Layout saved";
    }
    let plan;
    if (action === "loadLayout") {
      const text = await invoke("open_layout");
      if (text == null) return "";
      plan = await restore(objects, JSON.parse(text), index);
    } else {
      plan = await arrange(objects, this.pins);
    }
    if (!unchanged()) throw Error("Story changed during layout. Try again.");
    apply(modeler, plan);
    this.mark(modeler, plan.pins);
    if (plan.identity) this.identity = plan.identity;
    return "Layout applied. Pinned nodes: " + plan.pins.size;
  }
}

export async function importEsdm(text, view, previous) {
  const { importStory } = await import("./esdm.mjs");
  return importStory(text, view, previous);
}

export async function exportEsdm(origin, current) {
  const { exportStory } = await import("./esdm.mjs");
  return exportStory(origin, current);
}

export async function proposeChanges(...args) {
  const { propose } = await import("./proposals.mjs");
  return propose(...args);
}

export async function draftStory(params) {
  const { draft } = await import("./proposals.mjs");
  return draft(params);
}
