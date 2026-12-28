# Local editor control

Start **File → Start Local JSON-RPC** in the running macOS app. The menu changes to **Stop Local JSON-RPC**. Normal launches leave the server off. A new [MCP story proposal](MCP.md#start-without-a-file) can launch a closed app with the server on. Stopping it removes the session file. A command already dispatched to the editor can still complete.

## Neovim

For LazyVim, copy [the local plugin specification](nvim/lazy.lua) to a new file under `~/.config/nvim/lua/plugins/` and restart Neovim. The plugin ships inside the installed app. Other Neovim configurations can prepend `/Applications/Domain Story Modeller.app/Contents/Resources/nvim` to `vim.opt.runtimepath` at startup. The plugin uses vim.uv and vim.json. Tested with Neovim 0.13.

Open a single Domain Storytelling v1 YAML document, a DST buffer or a supported DST block. Commands use unsaved buffer contents. It does not read or write the source file.

| Command | Result |
| --- | --- |
| `:DstReceive` | Wait for the accepted Egon story and fill the empty buffer once |
| `:DstOpenEgon` | Open or refresh a diagram with sentence-local work objects |
| `:DstOpenEgon shared` | Merge work objects by name for display |
| `:DstPreview [shared\|occurrences]` | Start live updates for this buffer or the DST block at the cursor |
| `:DstPreviewStop` | Stop live updates and clear preview diagnostics |
| `:DstStatus` | Show the session state and acknowledge invalidation notices |
| `:DstReview` | Compare semantic diagram edits with an open ESDM YAML buffer |
| `:DstApply` | Apply the reviewed changes in one undoable buffer edit |
| `:DstReject` | Close the review without changing the source or drawing |
| `:DstSelect 3` | Highlight the third sentence in source order and move to its source line |
| `:DstReplay` | Step through sequence order and wrap after the last sentence |
| `:DstReplay 2` | Go to the second step in sequence order |
| `:DstLayout` | Apply the editor's undoable layout with pins respected |
| `:DstFit` | Fit the diagram in the viewport |

With `:DstOpenEgon`, refresh manually after changing the buffer. Selection and replay use the original source snapshot. Source positions refer to the first line of the sentence mapping. A changed editor drawing must be saved before replacing it. Manual opens calculate a new layout. Save any layout you want to keep and release pins before reopening. For a separate YAML file, choose **File → Export ESDM YAML Copy…**.

## Receive a story

Use `:enew` followed by `:DstReceive` in Neovim before or after accepting a new story in Egon. A current desktop YAML import also works. The plugin pulls the accepted YAML over authenticated local RPC. It never writes a file or exposes Neovim to external commands. Switching buffers, editing, renaming or running `:DstPreviewStop` cancels the wait. Pending proposals stay in Egon.

Use `:write story.esdm.yaml` to save. Start `:DstPreview` before editing to take over live review in Neovim. On a clean empty buffer `:DstPreview` combines waiting and live handoff. The handoff checks the source, view and document handle, then keeps the existing diagram and positions. Local semantic edits in Egon must be exported and reimported before receiving.

Run `DSM_RECEIVE_SMOKE=1 npm --prefix desktop run smoke:rpc` after a debug build to test the first proposal, local review, protected buffers and live handoff.

## Review diagram edits in Neovim

1. Open a standalone ESDM YAML buffer and run `:DstPreview` or `:DstOpenEgon`. The [library reservation example](examples/kirjastovaraus.esdm.yaml) works for this exercise.
2. In Egon, rename `kirjastonhoitaja` to `virkailija` and finish editing the label.
3. In the source buffer run `:DstReview`. Inspect the read-only diff, including formatting changes. The plugin pauses automatic refresh during review.
4. Run `:DstApply` or `:DstReject` from the original YAML buffer or its diff. In the diff, `q` rejects. Closing the split with `:close` instead leaves an MCP proposal pending for another `:DstReview`. Rejection leaves diagram edits in Egon.
5. The accepted edit is local to the buffer. Use `u` to undo or `:write` to save. The plugin never writes to the source file.

Review uses the [existing ESDM exporter](README.md#export-an-edited-esdm-copy). DST syntax and embedded Markdown or Org blocks are preview-only. Selection, moves and layout alone do not generate YAML changes.

The editor checks the exact original YAML and the active preview handle. Neovim checks the buffer version and contents again before applying. A changed diagram, a replaced handle or another review invalidates approval. There is no automatic conflict merge. If both sides changed, keep the buffer and use **File → Export ESDM YAML Copy…** for a separate comparison.

After acceptance the plugin normally refreshes the preview using the reviewed YAML. Reviewed renames carry forward matched view UUIDs. Save important layouts separately. If a custom color, icon change, new element or attached EGN prevents safe reimport, the diff warns that the editor will stay unchanged and preview stops after applying. A failure during refresh leaves the reviewed YAML in memory. The two processes do not commit atomically.

## Live preview

Run `:DstPreview` once. Changes refresh after 400 ms of inactivity (configure with `vim.g.dst_preview_delay_ms`). Only one preview runs per Neovim instance. Another open or preview command, unloading the buffer or changing its filename stops the previous watch. A request already sent can finish. Parser errors appear as buffer diagnostics. Correct the input to resume. Switching focus or visiting other buffers keeps the session alive. Only the active source controls cursor navigation. Temporary transport failures retry via the local session file. Stopping and restarting Local JSON-RPC is supported while the same editor document remains open. On a different document handle, resolve the conflict and explicitly restart the preview.

A non-focusable indicator shows actionable states such as Review pending, Reviewing, Reconnecting, Invalid YAML or a reason for invalidation. It leaves the statusline intact. Use `:DstStatus` to inspect the state, or `require('dst').status()` from a statusline component. A pending proposal survives opening or closing the comparison until rejection, acceptance or invalidation. A changed source invalidates an old proposal when the new preview replaces it. Invalid input keeps the last valid diagram.

### Follow the cursor and preserve positions

During `:DstPreview`, move the cursor to a sentence in Normal mode to highlight its nodes and arrows. Select one arrow in Egon to jump to the beginning of its sentence. Selection is checked every 350 ms while the preview buffer is current and up to date. Insert mode and other buffers do not receive cursor jumps. Lines between sentence starts belong to the preceding sentence. In Markdown and Org, the block boundaries limit this lookup.

After the initial layout, live refresh keeps matched node coordinates, pins and routes with matching endpoints. New nodes use available space near their neighbors. New connections use straight segments and can cross other elements. Use `:DstLayout` for a fresh arrangement. Save Layout As still stores a separate layout file.

Matching is local to this projection. The editor tracks [view UUIDs](layout/README.md#view-identities) during incremental refresh and in saved version 2 layouts. Fresh external text has no UUIDs. Reconciliation uses unique structural matches and never relies solely on sequence numbers. Renaming a story or switching views can invalidate all matches. An unmatched pin blocks the update. Undo the text change or unpin the node and edit again. Semantic edits in a dirty diagram block replacement.

## Optional DST input

For a standalone `.dst` buffer or a buffer with filetype `dst`, the same commands can use ESDM-LinkML’s external Rust parser. Build `dst-preview` in that workspace and put it on PATH, or set `vim.g.dst_preview_cli` to its absolute executable path. No second grammar is bundled. The client runs `dst-preview --trace -` on stdin and checks the buffer version before sending the document as JSON, which the YAML importer accepts. A parser error leaves the previous diagram in place.

In Markdown (.md or .markdown), place the cursor inside a fenced `dst` block. Backticks and tildes work with up to three leading spaces. In Org use `#+begin_src dst` and `#+end_src`. Include a complete story in each block. Only the selected block body goes to the parser. Moving the cursor does not switch blocks. Run the command again to select another block or after replacing a delimiter.

Neovim maps the returned source index to the original DST line with `sourceMap["/sentences/<index>"].line + 1` plus the opening delimiter’s line number for embedded input. Column ranges are unused. The desktop source dialog refers to generated JSON for this input. The export produces an ESDM copy and does not rewrite DST syntax. Editing is one-way from Neovim to DSM.

## Desktop review

A local ESDM YAML import publishes a handle with `reviewIn: "Egon"` while RPC is active. A queued `story.propose` request opens a local [review dialog](MCP.md#review-in-egon). Only the desktop can apply it. Acceptance invalidates the old handle. Standalone Neovim YAML previews report `reviewIn: "Neovim"` and retain their existing flow.

## Protocol

The macOS server listens only on 127.0.0.1 with an OS-assigned TCP port. It creates a mode 0600 file at `~/Library/Application Support/io.github.verneri.domain-story-modeller/rpc-<pid>.json` containing `port` and a random `token`. Treat the token as private. Other processes running as your user can also read this file. Neovim looks for a single running instance. Stop extra sessions if needed.

Send one UTF-8 JSON-RPC 2.0 request terminated by a newline per connection. Read one newline-terminated response. Requests are serialized. Use a string or numeric ID and a params object containing the token. Batches and notifications are unsupported. The frame limit is 2 MiB. The server allows three seconds to read the frame and 30 seconds for an editor reply. A timeout does not imply cancellation.

```json
{"jsonrpc":"2.0","id":1,"method":"editor.status","params":{"token":"<session-token>"}}
```

| Method | Additional parameters | Result |
| --- | --- | --- |
| editor.status | none | title, dirty flag, remote document and version, selectedIndex for a single source arrow or null |
| story.open | text, nonnegative integer version, optional openRequest for idempotent retry, view (occurrences or shared), previous document for refresh, optional incremental and reviewable booleans and review ID | new opaque document handle, version, title, sentence count and source lines |
| story.proposeNew | domain, name, sentences | new proposal in a blank window or with an unchanged, still stored startup draft |
| story.receive | document | locally accepted desktop YAML and view |
| story.propose | document, changes, optional dryRun | validated candidate or pending proposal for standalone YAML review |
| story.review | document, original text | proposed YAML text, review ID and refresh flag |
| story.rejectReview | document, review | dismiss only the matching review and its proposal |
| story.withdraw | document, proposal, withdrawalKey | [withdraw a pending proposal](MCP.md#withdraw-a-proposal) or report its outcome |
| story.resolveReview | document, review, claim, applied | finish a local buffer decision or release it if the final checks failed |
| story.checkReview | document, review, claim for MCP proposals | verify the diagram still matches the proposal |
| story.inspect | document | status, view, sentence positions, pins and diagram elements with source references and view UUIDs |
| story.select | document, index | source index, sequence number, line, highlighted IDs |
| story.replay | document, index | same result in sequence order with ties in source order |
| story.layout | document | document handle |
| editor.fit | document | document handle |

Protocol indexes are zero-based. Lua commands and source lines are one-based. Every open returns a new document handle. Switching documents via the GUI invalidates the old one. A refresh with a lower version is rejected. A diagram created from a buffer can be refreshed while still dirty only when the handle matches and the snapshot has not changed. Same-view incremental refresh also accepts changes to node coordinates and edge waypoints. The API does not accept paths, invoke shell commands or save files.

Error codes include -32001 for invalid credentials, -32002 for an unavailable session, -32003 for a busy editor, -32004 for stale references, -32005 for a protected document, -32000 for other editor errors, -32601 for unknown methods and -32602 for invalid parameters.

## Local checks

With the debug app built, run `DSM_RECOVERY_SMOKE=1 npm --prefix desktop run smoke:rpc` from the repository root. This uses a private listener and headless Neovim. It exercises both review windows, simulated focus events, buffer changes, YAML recovery, a listener restart and a lost import response. It also uses real MCP subprocesses to check withdrawal before review, during review and during approval. A local approval reserves the proposal while Neovim checks focus and the source again. If the editor cannot confirm a decision after a lost connection, the outcome can remain `applying`. Check the buffer before retrying.

From desktop/, build the debug app and run `npm run smoke:rpc` with nvim on PATH. The test starts an isolated hidden WebView and listener with a temporary discovery directory. [Headless Neovim](nvim/smoke.lua) opens a buffer, checks both projections, selection, replay, layout, fit and rejection of stale and conflicting requests. The Rust tests cover invalid credentials and malformed frames. The test runner checks session file cleanup on stop.

To include the Rust parser and the H43–46 fixture in this test, run from desktop/ with absolute paths.

```sh
export DSM_DST_PREVIEW=/path/to/esdm-linkml/target/debug/dst-preview
export DSM_DST_FIXTURE=/path/to/esdm-linkml/experiments/013-it-project-discovery/dst-preview/fixture.dst
npm run smoke:rpc
```

The optional test expects four sentences, selects sentence 45 at line 10, verifies five selected elements (three nodes and two arrows), then checks that invalid DST input leaves the last document active.

The same fixture exercises live Markdown and Org previews, prose edits, source offsets, parser error recovery, stopping before a pending refresh and invalid delimiters.

The [hidden WebView test](nvim/editor-smoke.js) moves and pins a node, selects an arrow and verifies the pin and coordinates after adding a sentence. Neovim checks both cursor jumps.

The Neovim test also edits an actor and arrow through diagram-js, checks rejection, a custom color, changes on either side during review, and a single undo after applying. MCP can submit [semantic proposals](MCP.md#propose-semantic-changes). Neovim marks standalone YAML previews reviewable and shows a notice when a proposal is ready. Review and approval use the local RPC protocol. MCP tools cannot approve a Neovim buffer change.
