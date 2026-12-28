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

  window.runEditorSmokeTest = (editor, documents, rpc, workspace) => {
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
          const call = async (method, params = {}) =>
            (await rpc.reply({ method, params })).result;
          const recovered = JSON.stringify(editor.snapshot());
          workspace.route("wardley");
          await waitFor(
            () => document.querySelector("#dsm-wardley[data-ready]"),
            "Wardley Map startup",
          );
          workspace.route("close");
          await waitFor(
            () => !document.querySelector("#dsm-wardley"),
            "Wardley Map close",
          );
          check(
            JSON.stringify(editor.snapshot()) === recovered,
            "Wardley changed the story",
          );
          const drafts = () =>
            JSON.parse(localStorage.getItem("autosaveDrafts"));
          const persisted = JSON.stringify(drafts()[0]);
          const firstStory = {
            name: "new-story",
            domain: "library",
            sentences: [
              {
                sequenceNumber: 1,
                edges: [
                  {
                    from: { actor: "reader" },
                    to: { workObject: "book" },
                    label: "borrows",
                  },
                ],
              },
            ],
          };
          const offer = async () => {
            const reply = await rpc.reply({
              method: "story.proposeNew",
              params: firstStory,
            });
            check(
              reply.result?.queued,
              "startup proposal: " + reply.error?.message,
            );
            check(
              document
                .querySelector("#dsm-review header")
                .textContent.includes("Desktop test"),
              "missing restored draft warning",
            );
            check(
              JSON.stringify(editor.snapshot()) === recovered,
              "preview changed restored diagram",
            );
            return reply.result;
          };
          const withdraw = ({ document, proposal, withdrawalKey }) =>
            call("story.withdraw", { document, proposal, withdrawalKey });
          const draft = await offer();
          check(
            document.querySelector("#dsm-review svg polyline") &&
              document.querySelector("#dsm-review [value=current]").hidden,
            "new story preview",
          );
          check(
            (await withdraw(draft)).withdrawn &&
              !document.querySelector("#dsm-review") &&
              JSON.stringify(editor.snapshot()) === recovered,
            "withdraw first story",
          );
          await offer();
          document.querySelector("#dsm-review [value=reject]").click();
          check(
            JSON.stringify(editor.snapshot()) === recovered,
            "reject changed restored draft",
          );
          const acceptedDraft = await offer();
          check(
            (await withdraw(draft)).withdrawn &&
              document.querySelector("#dsm-review"),
            "old withdrawal closed new proposal",
          );
          document.querySelector("#dsm-review [value=apply]").click();
          await waitFor(() => !documents.isBusy, "waiting for first story");
          check(
            (await withdraw(acceptedDraft)).outcome === "accepted",
            "cannot undo new story",
          );
          check(
            editor.title() === "new-story" && editor.dirty(),
            "switch from recovered draft",
          );
          check(
            drafts().some((d) => JSON.stringify(d) === persisted),
            "draft removed on switch",
          );
          check(
            !(await call("story.proposeNew", firstStory)),
            "second proposal replaced dirty story",
          );
          const yaml = `apiVersion: schema.esdm.io/domain-storytelling/v1
kind: domain-story
scope: {domain: kirjasto}
name: testi
sentences:
  - sequenceNumber: 1
    edges:
      - from: {actor: asiakas}
        to: {workObject: varaus}
        label: tekee
`;
          await documents.run("occurrences", async (command) =>
            command === "confirm_changes"
              ? "discard"
              : ["testi.esdm.yaml", yaml],
          );
          const status = await call("editor.status");
          check(status.reviewIn === "Egon", "missing desktop preview");
          const params = {
            document: status.document,
            changes: [
              {
                op: "add_sentence",
                sentence: {
                  sequenceNumber: 2,
                  edges: [
                    {
                      from: { actor: "asiakas" },
                      to: { workObject: "kirja" },
                      label: "tilaa",
                    },
                  ],
                },
              },
            ],
          };
          const propose = async () =>
            check(
              (await call("story.propose", params))?.queued,
              "desktop proposal",
            );
          const originalImport = JSON.stringify(editor.snapshot());
          const offerEdit = await call("story.propose", params);
          check(
            !(await withdraw({ ...offerEdit, withdrawalKey: "wrong" })) &&
              document.querySelector("#dsm-review"),
            "unauthorized withdrawal",
          );
          check(
            !(await withdraw({ ...offerEdit, document: "wrong" })),
            "wrong document",
          );
          check(
            (await withdraw(offerEdit)).withdrawn &&
              !document.querySelector("#dsm-review") &&
              JSON.stringify(editor.snapshot()) === originalImport,
            "withdraw desktop change",
          );
          await propose();
          check(
            document
              .querySelector("#dsm-review section")
              .textContent.includes("tilaa"),
            "diff",
          );
          const diagram = () =>
            document.querySelector("#dsm-review .viewport svg");
          check(
            diagram().textContent.includes("tilaa") &&
              diagram().querySelectorAll("polyline").length === 2,
            "proposed diagram",
          );
          document.querySelector("#dsm-review [value=current]").click();
          check(
            !diagram().textContent.includes("tilaa") &&
              diagram().querySelectorAll("polyline").length === 1,
            "current diagram",
          );
          document.querySelector("#dsm-review [value=proposed]").click();
          document.querySelector("#dsm-review [value=zoom]").click();
          check(
            diagram().style.width.endsWith("px") &&
              JSON.stringify(editor.snapshot()) === originalImport,
            "zoom changed story",
          );
          check(!(await call("story.propose", params)), "pending proposal");
          document.querySelector("#dsm-review [value=reject]").click();
          check(
            JSON.stringify(editor.snapshot()) === originalImport,
            "reject changed story",
          );
          await propose();
          document.querySelector("#dsm-review [value=apply]").click();
          await waitFor(() => !documents.isBusy, "apply pending");
          const updated = await call("editor.status");
          check(
            updated.document !== status.document && updated.dirty,
            "apply must refresh and mark dirty",
          );
          check(
            (await call("story.inspect", { document: updated.document }))
              .sentences.length === 2,
            "applied sentence",
          );
          check(!(await call("story.propose", params)), "stale handle");
          const [a, b] = (
            await call("story.inspect", { document: updated.document })
          ).sentences;
          const addition = params.changes[0];
          params.document = updated.document;
          params.changes = [
            {
              op: "move_sentence",
              sentenceId: b.uuid,
              anchor: a.uuid,
              position: "before",
            },
            {
              op: "replace_sentence",
              sentenceId: b.uuid,
              sentence: { ...addition.sentence, sequenceNumber: 7 },
            },
            {
              op: "insert_sentence",
              anchor: b.uuid,
              position: "after",
              sentence: addition.sentence,
            },
          ];
          await propose();
          document.querySelector("#dsm-review [value=apply]").click();
          await waitFor(() => !documents.isBusy, "move pending");
          params.document = (await call("editor.status")).document;
          const reordered = (
            await call("story.inspect", { document: params.document })
          ).sentences;
          check(
            reordered.length === 3 &&
              reordered[0].uuid === b.uuid &&
              reordered[2].uuid === a.uuid,
            "sentence identities",
          );
          params.changes = [addition];
          params.changes[0].sentence.sequenceNumber = 3;
          params.changes[0].sentence.edges[0].to.workObject = "kuitti";
          await propose();
          editor.rename("Local edit");
          document.querySelector("#dsm-review [value=apply]").click();
          await waitFor(() => !documents.isBusy, "conflict check");
          check(
            editor.title() === "Local edit" &&
              (await call("editor.status")).document === params.document,
            "stale proposal overwrote manual changes",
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
        check(
          (await rpc.reply({ method: "story.proposeNew", params: {} })).error
            ?.code === -32005,
          "manual EGN import treated as restored draft",
        );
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
