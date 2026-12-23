function esdmSmoke(bytes) {
  function check(ok, what) {
    if (!ok) throw Error(what);
  }
  const text = new TextDecoder().decode(Uint8Array.from(bytes));
  window.runEditorSmokeTest = (editor, documents) =>
    setTimeout(async () => {
      let result = "passed";
      try {
        let location, exported;
        const invoke = (cmd, args) => {
          if (cmd === "open_esdm")
            return ["supplier-led-project-initiative.esdm.yaml", text];
          if (cmd === "export_esdm") {
            exported = args.contents;
            return window.__TAURI__.core.invoke(cmd, {
              ...args,
              name: crypto.randomUUID() + ".esdm.yaml",
            });
          }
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
          await documents.run("exportEsdm", invoke);
          check(exported === text, "layout-only export");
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
          const registry = window.egon.get("elementRegistry");
          const actor = objects.find((o) => o.name === "it-seller");
          const edge = objects.find((o) => o.source && o.id.endsWith("_0_0"));
          window.egon
            .get("modeling")
            .updateLabel(registry.get(actor.id), "sales-agent");
          const buyer = registry.get(
            objects.find((o) => o.name === "buyer").id,
          );
          const continuation = registry.get(
            objects.find((o) => o.source && o.id.endsWith("_0_1")).id,
          );
          window.egon.get("modeling").reconnectEnd(continuation, buyer, {
            x: buyer.x + 40,
            y: buyer.y + 40,
          });
          if (view === "occurrences")
            window.egon
              .get("modeling")
              .updateLabel(registry.get(edge.target), "new-project-idea");
          window.egon.get("commandStack").execute("element.updateLabel", {
            element: registry.get(edge.id),
            newLabel: "esittelee ehdotuksen",
            newNumber: edge.number,
          });
          await documents.run("exportEsdm", invoke);
          check(
            exported.includes("sales-agent") &&
              exported.includes("esittelee ehdotuksen") &&
              editor.dirty(),
            "edited YAML copy",
          );
          select(actor.id);
          await documents.run("pin", invoke);
          const actorX = registry.get(actor.id).x;
          await documents.run("saveLayout", invoke);
          await documents.run(view, (cmd) =>
            cmd === "confirm_changes"
              ? "discard"
              : ["edited.esdm.yaml", exported],
          );
          await documents.run("loadLayout", invoke);
          const edited = snapshot();
          const renamed = edited.find((o) => o.name === "sales-agent");
          check(
            renamed.x === actorX &&
              window.egon.get("canvas").hasMarker(renamed.id, "desktop-pin"),
            "restored renamed actor pin",
          );
          const byId = new Map(edited.map((o) => [o.id, o]));
          check(
            byId.get(byId.get(continuation.id).target).name === "buyer",
            "reconnected continuation",
          );
          if (view === "occurrences")
            check(
              byId.get(byId.get(edge.id).target).name === "new-project-idea",
              "renamed occurrence",
            );
          check(
            edited.some((o) => o.name === "sales-agent") &&
              edited.some((o) => o.name === "esittelee ehdotuksen"),
            "reimport edited YAML",
          );
        }
        const openCopy = (input) =>
          documents.run("occurrences", (cmd) =>
            cmd === "confirm_changes"
              ? "discard"
              : ["structure.esdm.yaml", input],
          );
        await openCopy(`apiVersion: schema.esdm.io/domain-storytelling/v1
kind: domain-story
scope: {domain: orders}
name: shipping
sentences:
  - sequenceNumber: 1
    edges:
      - from: {actor: sender}
        to: {actor: recipient}
        label: contacts
`);
        const model = window.egon.get("modeling");
        const root = window.egon.get("canvas").getRootElement();
        const create = (type, name, x) =>
          model.createShape(
            { type: "domainStory:" + type, name },
            { x, y: 700 },
            root,
          );
        const courier = create("actorPerson", "courier", 200);
        const parcel = create("workObjectDocument", "parcel", 600);
        const arrow = model.connect(courier, parcel, {
          type: "domainStory:activity",
        });
        window.egon.get("commandStack").execute("element.updateLabel", {
          element: arrow,
          newLabel: "delivers",
          newNumber: 2,
        });
        await documents.run("exportEsdm", invoke);
        await openCopy(exported);
        const objects = () => editor.snapshot().domainStory.businessObjects;
        check(
          objects().length === 6 &&
            objects().some((o) => o.name === "delivers" && o.number === 2),
          "add sentence",
        );
        const created = objects()
          .filter((o) => ["courier", "parcel"].includes(o.name))
          .map((o) => window.egon.get("elementRegistry").get(o.id));
        window.egon.get("modeling").removeElements(created);
        await documents.run("exportEsdm", invoke);
        check(
          !exported.includes("courier") &&
            !exported.includes("parcel") &&
            !exported.includes("sequenceNumber: 2"),
          "delete sentence",
        );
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
