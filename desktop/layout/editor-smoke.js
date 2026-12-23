function projections(cases) {
  function check(condition, message) {
    if (!condition) throw new Error(message);
  }
  window.runEditorSmokeTest = (editor, documents) => {
    setTimeout(async () => {
      try {
        const invoke = window.__TAURI__.core.invoke;
        for (const [index, bytes] of cases.entries()) {
          const text = new TextDecoder().decode(Uint8Array.from(bytes));
          const story = JSON.parse(text).domainStory;
          const nodes = story.businessObjects.filter((o) => !o.source);
          const arrows = story.businessObjects.filter((o) => o.source);
          check(
            nodes.length === [41, 69][index] && arrows.length === 90,
            "fixture size",
          );
          function verify(dx) {
            const objects = editor.snapshot().domainStory.businessObjects;
            const byId = new Map(objects.map((o) => [o.id, o]));
            check(
              objects.length === nodes.length + arrows.length,
              "size " + objects.length,
            );
            // Egon aligns the entire drawing to the origin on import.
            const anchor = byId.get(nodes[1].id);
            const left = anchor.x - nodes[1].x;
            const top = anchor.y - nodes[1].y;
            for (const node of nodes) {
              const actual = byId.get(node.id);
              check(
                actual?.x === left + node.x + (node === nodes[0] ? dx : 0) &&
                  actual.y === top + node.y &&
                  actual.name === node.name,
                "position or name " + node.id + " after shift " + dx,
              );
            }
            for (const edge of arrows) {
              const actual = byId.get(edge.id);
              check(
                actual?.source === edge.source &&
                  actual.target === edge.target &&
                  actual.name === edge.name &&
                  (actual.number ?? null) === (edge.number ?? null),
                "arrow " + edge.id + " number " + actual?.number,
              );
            }
            check(
              document.querySelectorAll("#canvas .djs-connection").length ===
                90,
              "rendered arrows",
            );
          }
          editor.openEgn(text, "projection.egn");
          verify(0);
          const shape = window.egon.get("elementRegistry").get(nodes[0].id);
          window.egon.get("modeling").moveShape(shape, { x: 40, y: 0 });
          verify(40);
          check(editor.dirty(), "dirty after move");
          window.egon.get("selection").select(shape);
          await documents.run("pin", invoke);
          const routes = () =>
            editor
              .snapshot()
              .domainStory.businessObjects.filter((o) => o.source)
              .map((o) => o.waypoints.map(({ x, y }) => [x, y]));
          const savedRoutes = JSON.stringify(routes());
          await documents.run("saveLayout", invoke);
          check(editor.dirty(), "layout save must leave story dirty");
          await documents.run("saveAs", invoke);
          check(
            !editor.dirty() && documents.file()?.name === "test.egn",
            "save as",
          );
          editor.openEgn(text, "original.egn");
          verify(0);
          await documents.run("open", invoke);
          verify(40);
          const current = window.egon.get("elementRegistry").get(nodes[0].id);
          window.egon.get("modeling").moveShape(current, { x: 80, y: 0 });
          await documents.run("loadLayout", invoke);
          verify(40);
          check(JSON.stringify(routes()) === savedRoutes, "restored routes");
          check(document.querySelector("#canvas .desktop-pin"), "restored pin");
          const px = current.x,
            py = current.y;
          await documents.run("arrange", invoke);
          check(current.x === px && current.y === py, "locked position");
          editor.undo();
          verify(40);
          window.egon.get("selection").select(current);
          await documents.run("unpin", invoke);
          check(!document.querySelector("#canvas .desktop-pin"), "removed pin");
          await documents.run("arrange", invoke);
          editor.undo();
          verify(40);
          await documents.run("save", invoke);
        }
        setTimeout(() => {
          document.title = "SMOKE: passed";
        }, 50);
      } catch (error) {
        setTimeout(() => {
          document.title = "SMOKE: " + String(error);
        }, 50);
      }
    }, 100);
  };
}
