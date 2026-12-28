# Desktop roadmap

- [x] Isolated Tauri shell and local verification commands.
- [x] Add a [macOS release script](README.md#macos-release) and custom desktop icon.
- [x] Exercise a synthetic EGN file drop, rendering, snapshot reimport, dirty state and autosave recovery in a private WebView.
- [ ] Check Finder drag and drop, browser downloads, external links and all three choices in the macOS confirmation sheet.
- [x] Add an internal adapter for EGN snapshots and import, title edits, fit-to-screen, undo and redo.
- [x] Add native Open, Save and Save As for .egn files. Mark documents clean only after successful writes.
- [x] Compare both measured projections of experiment 013 in an [offline viewer](layout/README.md#interactive-comparison) on the layout experiment branch.
- [x] Generate [two editable EGN copies](layout/README.md#editable-egn-copies) for the pinned story and verify native save and reopen after moving a node.
- [x] [Import a single ESDM Domain Storytelling v1 story](README.md#import-an-esdm-story) into either view, trace selected elements to YAML and restore manual positions.
- [ ] Support multi-document YAML and visual representation of ESDM groups and annotations.
- [x] [Export a new YAML copy](README.md#export-an-edited-esdm-copy) after actor and activity label edits. Check source structure and reject ambiguous or unsupported changes.
- [x] Export sentence-scoped work object renames and reconnected endpoints with scope and implicit reference checks.
- [x] Export actor, work object, arrow and sentence additions and deletions when the sentence is unambiguous. Test structural round trips in both views.
- [ ] Integrate ESDM validation, explicit sentence selection for ambiguous arrows and cross-revision identity.
- [x] Test [separate layout files and pinned nodes](README.md#layout-menu-on-the-experiment-branch) in the Tauri experiment. Place new nodes around saved positions on load.
- [x] Persist view UUIDs for sentences, nodes and arrows in version 2 layouts. Test renames, reordering and ambiguous pins.
- [ ] Resolve ambiguous external renames explicitly and coordinate identities across views.
- [ ] Agree on a shared story graph and conversion fixtures with ESDM-LinkML. See [the proposed engine and client design](SHARED-MODEL.md).
- [x] Use the external ESDM-LinkML dst-preview CLI and source map for standalone DST buffers.
- [x] Preview Markdown and Org DST blocks through the shared CLI with live refresh and source navigation.
- [ ] Connect Neovim to the shared LSP for Markdown and Org. Reuse the language server in VS Code.
- [x] Add [opt-in local JSON-RPC and Neovim commands](RPC.md) for YAML buffer import, selection, replay and layout.
- [x] Expose preview inspection and control through [local MCP tools](MCP.md) with explicit document handles.
- [x] Synchronize the Neovim cursor and editor arrow selection during live preview.
- [x] Preserve matched positions, pins and routes during incremental live refresh.
- [x] Run a [Codex modelling experiment](MCP.md#codex-modelling-experiment) with a traced actor rename and activity label edit on a preview copy.
- [x] Review and apply semantic edits to a standalone Neovim YAML buffer with conflict detection and undo.
- [x] Recover live preview after temporary RPC and YAML errors, show pending reviews and allow decisions from either review buffer.
- [x] Propose UUID-targeted semantic changes over MCP and accept or reject them through Neovim.
- [x] Replace, insert and move sentences by UUID through reviewed MCP proposals in Egon and Neovim. Keep YAML order separate from replay numbering.
- [x] Withdraw a pending proposal with its private receipt, including during local review.
- [x] Review MCP proposals on desktop ESDM imports in Egon and restrict the tunnel to inspection and proposals.
- [x] Propose the first story without a file or Neovim, including after automatic draft recovery, and transfer accepted YAML into an empty Neovim buffer.
- [x] Test read-only DSM access with a loopback tunnel proxy.
- [ ] Verify the hosted ChatGPT connection in an authorized workspace.
- [ ] Coordinate source-preserving DST edits and cross-revision identity with ESDM-LinkML.

ESDM language server development belongs in ESDM-LinkML. No separate MCP client is planned.
