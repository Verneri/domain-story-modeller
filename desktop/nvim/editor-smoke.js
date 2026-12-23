// Exercise the diagram-js side of live preview in the hidden RPC test window.
window.runEditorSmokeTest = (editor, documents) => {
  // Drive real diagram commands. Selecting sentence 2 during review
  // simulates a concurrent change after Neovim has rendered its diff.
  let draftCount = 0;
  let renamed = false;
  let colored, previousColor;
  const edits = setInterval(() => {
    const draft = document.querySelector("#dsm-review");
    if (draft && draft.querySelector("pre").textContent.includes("name: receive-test")) {
      draft.querySelector(draftCount++ ? "[value=apply]" : "[value=reject]").click();
    }
    if (editor.title() !== "review-test") return;
    const model = window.egon;
    const objects = editor.snapshot().domainStory.businessObjects;
    const registry = model.get("elementRegistry");
    if (!renamed) {
      const actor = objects.find((o) => o.name === "clerk");
      model.get("modeling").updateLabel(registry.get(actor.id), "librarian");
      renamed = true;
    } else if (
      !colored &&
      model
        .get("selection")
        .get()
        .some((e) => e.id.endsWith("_2_0"))
    ) {
      const actor = objects.find((o) => o.name === "librarian");
      colored = registry.get(actor.id).businessObject;
      previousColor = colored.pickedColor;
      colored.pickedColor = "#123456";
    } else if (
      model
        .get("selection")
        .get()
        .some((e) => e.id.endsWith("_1_0"))
    ) {
      clearInterval(edits);
      if (colored) colored.pickedColor = previousColor;
      const edge = objects.find((o) => o.id.endsWith("_1_0"));
      model.get("commandStack").execute("element.updateLabel", {
        element: registry.get(edge.id),
        newLabel: "checks",
        newNumber: edge.number,
      });
    }
  }, 100);
  let moved;
  const timer = setInterval(async () => {
    if (editor.title() !== "sync-test") return;
    const model = window.egon;
    const selected = model.get("selection");
    const registry = model.get("elementRegistry");
    const objects = editor.snapshot().domainStory.businessObjects;
    const select = (id) => selected.select(registry.get(id));
    if (!moved) {
      if (!selected.get().some((e) => e.id.endsWith("_1_0"))) return;
      const shape = registry.get(objects.find((o) => !o.source).id);
      model.get("modeling").moveShape(shape, { x: 40, y: 20 });
      moved = { id: shape.id, x: shape.x, y: shape.y };
      select(shape.id);
      await documents.run("pin", () => {
        throw Error("Unexpected file operation");
      });
      select(objects.find((o) => o.id.endsWith("_0_0")).id);
    } else if (objects.filter((o) => o.source).length === 3) {
      if (!selected.get().some((e) => e.id.endsWith("_0_0"))) return;
      clearInterval(timer);
      const shape = registry.get(moved.id);
      if (
        shape.x !== moved.x ||
        shape.y !== moved.y ||
        !document.querySelector("#canvas .desktop-pin")
      ) {
        document.title = "SMOKE: lost pinned position";
        return;
      }
      select(shape.id);
      await documents.run("unpin", () => {
        throw Error("Unexpected file operation");
      });
      select(objects.find((o) => o.id.endsWith("_2_0")).id);
    }
  }, 100);
};
