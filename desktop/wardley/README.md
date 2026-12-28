# Wardley Map experiment

**File → Wardley Map…** opens the [Miragon editor](https://github.com/Miragon/modeler-suite/tree/426329831da45db3ac0b4134b65b43680c8bad2e/modelers/wardley-maps) inside the desktop app. The npm lock pins the renderer to 0.20.0 and the OWM parser to 0.12.0. A separate bundle keeps diagram-js, keyboard shortcuts and styles scoped to a sandboxed frame. The parent owns native dialogs. No online editor or Neovim session is required.

## Try a value chain

**Value chain…** opens a fixed [delivery strategy hypothesis](https://github.com/Verneri/esdm-linkml/blob/a802daa9227cc3e7b932f21482abc40ba0188bd7/experiments/013-it-project-discovery/model-draft/meta-ontology/strategic-discovery/wardley-story-projection.md). It is independent of the loaded Egon story. P numbers refer to the supplier-led project story in that revision.

1. Review the customer need and the proposed dependencies. Enter visibility and evolution in that order, each from 0 to 1. Higher visibility is closer to the customer. Evolution runs left to right from genesis to commodity.
2. Enter both values for each component to include. Omitted rows and their incident links stay outside the map. Only the need is required. The table contains candidate links, including tentative supporting relationships. Creating a map draws these as ordinary OWM dependencies for review. Remove any you disagree with.
3. Choose **Create map**. Use the canvas to move components and edit connections. Reopening the form creates a new projection from the form entries. It does not import subsequent canvas edits.
4. Save to a fresh `.owm` file. The editor exports readable OWM with source hints in comments. These comments are not stable identities. Keep the original file. Unsupported syntax reported by the parser prevents import.

## Review MCP proposals

The [Wardley tools](../MCP.md#wardley-maps) use the local RPC methods `wardley.start`, `wardley.inspect`, `wardley.propose` and `wardley.withdraw`. The workspace sends only these methods into the frame over one-shot message channels. Local file operations and review buttons are separate. A pending proposal is rendered in two read-only viewers. Its acceptance checks the active revision again before loading OWM into the editable map. The original source file and the background Egon story are independent.

## Proposed handoff to ESDM-LinkML

The [small fixture](chain.mjs) exercises the UI only. Its array indexes have no cross-project meaning. The next useful input is a reviewed user need, candidate components and directed dependency claims. Each claim needs an ID, an assessment status and its supporting source references or explicit hypothesis. For story evidence, include source revision, document index and pointer. A component can depend on multiple occurrences. A story arrow alone does not establish a dependency.

Let DSM keep a separate assessment per map, anchor and component with optional visibility and evolution. An unknown value must stay unknown. Neither ELK positions, sequence numbers nor DDD classifications fill these fields. Moving an item edits the OWM assessment only. A durable link from an edited OWM map to ESDM concepts remains open. There is no agreed API, shared schema change or writeback here.

## Verify

After the [desktop setup](../README.md), run from the repository root with Chrome installed.

```sh
npm --prefix desktop/wardley test
npm --prefix desktop run verify
npm --prefix desktop run smoke:mcp
```

The Chrome test exercises the real embedded editor with in-memory file dialogs, synthetic positions, partial placement, discard protection, reopening a pointer drag, stale revisions, rejection, withdrawal and local approval. The stdio test exercises the four tools against a hidden Tauri WebView. Rust tests check file extensions and no-overwrite writes. The Tauri smoke test opens and exits the workspace over a recovered diagram and checks its snapshot. The build regenerates the embedded page before dev and build. Run `npm --prefix desktop run wardley` after changing the frame during development.
