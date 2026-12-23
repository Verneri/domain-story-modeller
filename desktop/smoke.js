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

  window.runEditorSmokeTest = (editor, documents) => {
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
        const invoke = window.__TAURI__.core.invoke;
        await documents.run("saveAs", invoke);
        check(
          !editor.dirty() && documents.file()?.name === "test.egn",
          "native Save As",
        );
        const first = documents.file().id;
        editor.rename("Second revision");
        await documents.run("save", invoke);
        check(!editor.dirty() && documents.file().id !== first, "native Save");
        editor.openEgn(original, "other.egn");
        check(!documents.file(), "import detaches previous file");
        await documents.run("open", invoke);
        check(
          editor.title() === "Second revision" && !editor.dirty(),
          "native Open",
        );
        editor.rename("Desktop test");
        const current = documents.file().id;
        await documents.run("saveAs", async () => null);
        check(
          editor.dirty() && documents.file().id === current,
          "cancel Save As",
        );
        let closed = false;
        await documents.run("close", async (command) => {
          if (command === "confirm_changes") return "save";
          if (command === "finish_close") closed = true;
          return null;
        });
        check(!closed && editor.dirty(), "cancel save while closing");
        let failed = false;
        try {
          await documents.run("save", async () => {
            throw new Error("disk full");
          });
        } catch (error) {
          failed = error.message === "disk full";
        }
        check(
          failed && editor.dirty() && documents.file().id === current,
          "failed save",
        );
        await documents.run("save", async () => {
          editor.rename("Edit during write");
          return documents.file();
        });
        check(editor.dirty(), "pending change during save");
        editor.rename("Desktop test");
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
        document.title = "SMOKE_REQUEST_CLOSE";
        await waitFor(
          () => window.smokeClosePrompt,
          "native close confirmation",
        );
        check(editor.dirty(), "cancel native close");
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
