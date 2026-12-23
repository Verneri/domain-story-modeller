# Local editor control

Start **File → Start Local JSON-RPC** in the running macOS app. The menu changes to **Stop Local JSON-RPC**. The server is off at launch. Stopping it removes the session file. A command already dispatched to the editor can still complete.

## Neovim

For LazyVim, copy [the local plugin specification](nvim/lazy.lua) to a new file under `~/.config/nvim/lua/plugins/` and restart Neovim. The plugin ships inside the installed app. Other Neovim configurations can prepend `/Applications/Domain Story Modeller.app/Contents/Resources/nvim` to `vim.opt.runtimepath` at startup. The plugin uses vim.uv and vim.json. Tested with Neovim 0.13.

Open a single Domain Storytelling v1 YAML document. The plugin sends the entire current buffer on explicit request, including unsaved edits. It does not read or write the source file.

| Command | Result |
| --- | --- |
| `:DstOpenEgon` | Open or refresh a diagram with sentence-local work objects |
| `:DstOpenEgon shared` | Merge work objects by name for display |
| `:DstSelect 3` | Highlight the third sentence in source order and move to its YAML line |
| `:DstReplay` | Step through sequence order and wrap after the last sentence |
| `:DstReplay 2` | Go to the second step in sequence order |
| `:DstLayout` | Apply the editor's undoable layout with pins respected |
| `:DstFit` | Fit the diagram in the viewport |

Refresh after changing the buffer. Selection and replay use the original source snapshot. Source positions refer to the first line of the sentence mapping. A changed editor drawing must be saved before replacing it. Save any layout you want to keep and release pins before reopening. Refresh calculates a new layout. No editor edits are sent back to the buffer. To use the YAML export, choose **File → Export ESDM YAML Copy…**.

## Optional DST input

For a standalone `.dst` buffer or a buffer with filetype `dst`, the same commands can use ESDM-LinkML’s external Rust parser. Build `dst-preview` in that workspace and put it on PATH, or set `vim.g.dst_preview_cli` to its absolute executable path. No second grammar is bundled. The client runs `dst-preview --trace -` on stdin and checks the buffer version before sending the document as JSON, which the YAML importer accepts. A parser error leaves the previous diagram in place.

Neovim maps the returned source index to the original DST line with `sourceMap["/sentences/<index>"].line + 1`. Column ranges are unused. The desktop source dialog refers to generated JSON for this input. The export produces an ESDM copy and does not rewrite DST syntax. Markdown and Org block extraction, automatic refresh on typing and bidirectional editing are outside this version.

## Protocol

The macOS server listens only on 127.0.0.1 with an OS-assigned TCP port. It creates a mode 0600 file at `~/Library/Application Support/io.github.verneri.domain-story-modeller/rpc-<pid>.json` containing `port` and a random `token`. Treat the token as private. Other processes running as your user can also read this file. Neovim looks for a single running instance. Stop extra sessions if needed.

Send one UTF-8 JSON-RPC 2.0 request terminated by a newline per connection. Read one newline-terminated response. Requests are serialized. Use a string or numeric ID and a params object containing the token. Batches and notifications are unsupported. The frame limit is 2 MiB. The server allows three seconds to read the frame and 30 seconds for an editor reply. A timeout does not imply cancellation.

```json
{"jsonrpc":"2.0","id":1,"method":"editor.status","params":{"token":"<session-token>"}}
```

| Method | Additional parameters | Result |
| --- | --- | --- |
| editor.status | none | title, dirty flag, remote document and version if available |
| story.open | text, nonnegative integer version, optional view (occurrences or shared), previous document for refresh | new opaque document handle, version, title, sentence count |
| story.select | document, index | source index, sequence number, line, highlighted IDs |
| story.replay | document, index | same result in sequence order with ties in source order |
| story.layout | document | document handle |
| editor.fit | document | document handle |

Protocol indexes are zero-based. Lua commands and source lines are one-based. Every open returns a new document handle. Switching documents via the GUI invalidates the old one. A refresh with a lower version is rejected. A diagram created from a buffer can be refreshed while still dirty only when the handle matches and the snapshot has not changed. The API does not accept paths, invoke shell commands or save files.

Error codes include -32001 for invalid credentials, -32002 for an unavailable session, -32003 for a busy editor, -32004 for stale references, -32005 for a protected document, -32000 for other editor errors, -32601 for unknown methods and -32602 for invalid parameters.

## Local checks

From desktop/, build the debug app and run `npm run smoke:rpc` with nvim on PATH. The test starts an isolated hidden WebView and listener with a temporary discovery directory. [Headless Neovim](nvim/smoke.lua) opens a buffer, checks both projections, selection, replay, layout, fit and rejection of stale and conflicting requests. The Rust tests cover invalid credentials and malformed frames. The test runner checks session file cleanup on stop.

To include the Rust parser and the H43–46 fixture in this test, run from desktop/ with absolute paths.

```sh
export DSM_DST_PREVIEW=/path/to/esdm-linkml/target/debug/dst-preview
export DSM_DST_FIXTURE=/path/to/esdm-linkml/experiments/013-it-project-discovery/dst-preview/fixture.dst
npm run smoke:rpc
```

The optional test expects four sentences, selects sentence 45 at line 10, verifies five selected elements (three nodes and two arrows), then checks that invalid DST input leaves the last document active.
