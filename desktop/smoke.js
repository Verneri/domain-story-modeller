function smoke(fixture) {
  function check(condition, message) {
    if (!condition) throw new Error(message);
  }

  async function waitFor(predicate, message) {
    for (let i = 0; i < 60; i++) {
      if (predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(message);
  }

  localStorage.setItem(
    "autosaveConfiguration",
    JSON.stringify({
      activated: true,
      interval: 1,
      maxDrafts: 2,
    }),
  );

  window.runEditorSmokeTest = (editor) => {
    setTimeout(async () => {
      try {
        if (sessionStorage.getItem("recover")) {
          check(editor.title() === "Desktop test", "recovered draft title");
          check(
            editor.snapshot().domainStory.businessObjects.length ===
              fixture.domainStory.businessObjects.length,
            "recovered draft elements",
          );
          check(
            document.querySelector("#canvas .djs-connection"),
            "recovered diagram",
          );
          document.title = "SMOKE: passed";
          return;
        }
        const original = JSON.stringify(fixture);
        const transfer = new DataTransfer();
        transfer.items.add(new File([original], "example.egn"));
        document.querySelector("#canvas").dispatchEvent(
          new DragEvent("drop", {
            dataTransfer: transfer,
            bubbles: true,
            cancelable: true,
          }),
        );
        await waitFor(
          () => editor.title() === fixture.domainStory.title,
          "EGN file drop",
        );
        const snapshot = editor.snapshot();
        const story = snapshot.domainStory;
        check(story.title === fixture.domainStory.title, "imported title");
        check(
          story.businessObjects.length ===
            fixture.domainStory.businessObjects.length,
          "imported elements",
        );
        check(document.querySelector("#canvas .djs-shape"), "rendered shape");
        check(
          document.querySelector("#canvas .djs-connection"),
          "rendered connection",
        );
        check(!editor.dirty(), "clean after import");
        editor.fit();

        story.businessObjects[0].name = "detached";
        check(
          editor.snapshot().domainStory.businessObjects[0].name !== "detached",
          "detached snapshot",
        );
        const saved = JSON.stringify(editor.snapshot());
        editor.openEgn(saved, "round-trip.egn");
        check(
          editor.snapshot().domainStory.scope.pointInTime ===
            fixture.domainStory.scope.pointInTime,
          "round-trip scope",
        );
        editor.rename("Desktop test");
        check(
          editor.dirty() && editor.title() === "Desktop test",
          "dirty after rename",
        );
        let refused = false;
        try {
          editor.openEgn(original, "overwrite.egn");
        } catch (error) {
          refused = error.message === "Unsaved changes";
        }
        check(
          refused && editor.title() === "Desktop test",
          "protect dirty story",
        );
        editor.undo();
        check(editor.title() === story.title, "undo after import");
        editor.redo();
        check(editor.title() === "Desktop test", "redo after import");
        const close = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(close);
        check(close.defaultPrevented, "dirty beforeunload");
        await waitFor(
          () =>
            JSON.parse(localStorage.getItem("autosaveDrafts") || "[]")[0]
              ?.title === "Desktop test",
          "autosave",
        );
        check(document.title.includes("• Desktop test"), "dirty window title");
        sessionStorage.setItem("recover", "1");
        location.reload();
      } catch (error) {
        setTimeout(() => {
          document.title = "SMOKE: " + String(error);
        }, 0);
      }
    }, 0);
  };
}
