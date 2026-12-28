# Wardley Map experiment

**File → Wardley Map…** opens the [Miragon editor](https://github.com/Miragon/modeler-suite/tree/426329831da45db3ac0b4134b65b43680c8bad2e/modelers/wardley-maps) inside the desktop app. The npm lock pins the renderer to 0.20.0 and the OWM parser to 0.12.0. A separate bundle keeps diagram-js, keyboard shortcuts and styles scoped to a sandboxed frame. The parent owns native dialogs. No online editor or Neovim session is required.

## Compare buyer strategies

Open **Compare A/B**. The editor loads a user-specific source pack from the app data directory. Without a local pack it uses [two fictional shop scenarios](sample.mjs). Both views are independent of the current Egon story and OWM map. The proposal and full MCP servers can return the comparison and its source excerpts to authorized clients.

1. Review the customer need and components. Assign visibility and evolution independently from 0 to 1. Higher visibility is closer to the customer. Evolution runs from genesis to commodity. Blank values remain unknown. Both axes are needed to draw a node. Empty maps on first open are intentional.
2. Select a node or arrow on the map or expand a row in the list. **Sources** opens excerpts with file, line, pointer or subject and pinned URL. The A/B drafts do not establish subdomain boundaries.
3. Review each dependency as unassessed, enabling, necessary or excluded. Unassessed arrows remain hypotheses. A link is visible when both endpoints have positions and it has not been excluded.
4. Save both sets of ratings via **Save ratings copy…** to a new `.wardley.json` file. **Open ratings…** checks the fixture revision and requires one entry per view/item pair. A shared candidate has separate entries for each view. Blank axes, excluded dependencies and unplaced candidates survive reopening. The file refers to the bundled draft and does not embed a copy of the story. There is no migration or automatic recovery.
5. Once the customer need is positioned, **Edit OWM copy** opens the selected projection on the drawing canvas. Save a fresh `.owm` copy there. Miragon may move comments. Ordinary OWM links do not encode necessity. Free-form edits and drag gestures stay in the copy and are not merged into the comparison.

## Review MCP proposals

The [Wardley tools](../MCP.md#wardley-maps) support both complete OWM proposals and targeted comparison edits. The `wardley.compare` and `wardley.assess` RPC methods use a separate revision from `wardley.inspect` and `wardley.propose`. A stale proposal fails. `wardley.withdraw` uses the private receipt. Approval and file dialogs stay local. The comparison file format is experimental and specific to DSM.

## Evidence preparation

The bundled demo has no external data dependencies. To prepare the optional ESDM-LinkML staffing/delivery draft locally, use a trusted checkout, the original `wardley-chain-draft-v0` JSON and the exact 40-character commit ID that supplied it. From `desktop/wardley` run:

```sh
node evidence.mjs /path/to/esdm-linkml /path/to/draft.json "$DRAFT_COMMIT" "$HOME/Library/Application Support/io.github.verneri.domain-story-modeller/wardley-source.json"
```

[The extraction script](evidence.mjs) verifies each referenced source Git blob and writes a new owner-only file. The destination directory must exist. It checks document index, sentence pointer and number in the pinned YAML style or matches the heading or prefixed Turtle subject line. This is a textual check. No RDF inference or general ESDM resolver runs here. Excerpts are truncated at 750 characters. Keep local source packs outside version control. Reopen Wardley to reload the pack. The full source pack must remain available to reopen its assessment copies.

## Verify

After the [desktop setup](../README.md), run from the repository root with Chrome installed.

```sh
npm --prefix desktop/wardley test
npm --prefix desktop run verify
npm --prefix desktop run smoke:mcp
```

Set `DSM_AB_SOURCE` to an absolute path to the staffing/delivery pack to repeat the Chrome test on that source revision. The Chrome test exercises the real embedded editor with in-memory file dialogs, synthetic positions, partial placement, discard protection, reopening, a pointer drag, stale revisions, rejection, withdrawal and local approval. The stdio test exercises the six tools against a hidden Tauri WebView. Rust tests check file extensions and no-overwrite writes. The Tauri smoke test opens and exits the workspace over a recovered diagram and checks its snapshot. The build regenerates the embedded page before dev and build. Run `npm --prefix desktop run wardley` after changing the frame during development.
