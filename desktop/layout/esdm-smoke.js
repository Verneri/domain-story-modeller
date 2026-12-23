function esdmSmoke(bytes) {
  function check(ok, what) {
    if (!ok) throw Error(what);
  }
  const text = new TextDecoder().decode(Uint8Array.from(bytes));
  window.runEditorSmokeTest = (editor, documents) =>
    setTimeout(async () => {
      let result = "passed";
      try {
        let location;
        const invoke = (cmd, args) => {
          if (cmd === "open_esdm")
            return ["supplier-led-project-initiative.esdm.yaml", text];
          if (cmd === "show_source") {
            location = args.message;
            return;
          }
          if (cmd === "confirm_changes") return "discard";
          return window.__TAURI__.core.invoke(cmd, args);
        };
        for (const [view, count] of [
          ["occurrences", 69],
          ["shared", 41],
        ]) {
          await documents.run(view, invoke);
          const snapshot = () => editor.snapshot().domainStory.businessObjects;
          const objects = snapshot();
          check(!documents.file() && editor.dirty(), "detached EGN copy");
          check(
            objects.filter((o) => !o.source).length === count,
            "node count " + objects.length,
          );
          check(
            document.querySelectorAll("#canvas .djs-connection").length === 90,
            "arrow count",
          );
          const select = (id) =>
            window.egon
              .get("selection")
              .select(window.egon.get("elementRegistry").get(id));
          select(objects.find((o) => o.source && o.id.endsWith("_0_0")).id);
          await documents.run("source", invoke);
          check(location?.includes("/sentences/0/edges/0"), "source location");
          const id = objects.find((o) => !o.source).id;
          select(id);
          const shape = window.egon.get("elementRegistry").get(id);
          window.egon.get("modeling").moveShape(shape, { x: 40, y: 20 });
          const x = shape.x,
            y = shape.y;
          await documents.run("pin", invoke);
          await documents.run("saveLayout", invoke);
          await documents.run("save", invoke);
          check(
            documents.file()?.name === "test.egn" && !editor.dirty(),
            "saved EGN copy",
          );
          await documents.run(view, invoke);
          await documents.run("loadLayout", invoke);
          const restored = window.egon.get("elementRegistry").get(id);
          check(
            restored.x === x &&
              restored.y === y &&
              document.querySelector("#canvas .desktop-pin"),
            "restored manual layout",
          );
        }
        const before = JSON.stringify(editor.snapshot());
        let rejected = false;
        try {
          await documents.run("shared", (cmd) =>
            cmd === "confirm_changes"
              ? "discard"
              : ["broken.esdm.yaml", "kind: invalid"],
          );
        } catch {
          rejected = true;
        }
        check(
          rejected &&
            before === JSON.stringify(editor.snapshot()) &&
            editor.dirty(),
          "failed import protects edits",
        );
      } catch (e) {
        result = String(e);
      }
      setTimeout(() => (document.title = "SMOKE: " + result), 50);
    }, 100);
}
