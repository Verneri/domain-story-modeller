// Exercise the diagram-js side of live preview in the hidden RPC test window.
window.runEditorSmokeTest = (editor, documents) => {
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
