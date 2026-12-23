# Local MCP tools for Domain Story Modeller

The macOS application includes a [stdio MCP server](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports). A client launches the app executable with `--mcp`. This mode runs without a window and uses the existing [local JSON-RPC session](RPC.md). It starts no network listener. Tool discovery works with the GUI closed.

## Connect

1. Install the macOS release and open Domain Story Modeller.
2. Choose **File → Start Local JSON-RPC** in one editor instance.
3. Register the server in a trusted MCP client. For Codex, run this once and start a new session.

```sh
codex mcp add dsm -- "/Applications/Domain Story Modeller.app/Contents/MacOS/domain-story-modeller" --mcp
```

For clients using JSON configuration, use the following entry.

```json
{
  "mcpServers": {
    "dsm": {
      "command": "/Applications/Domain Story Modeller.app/Contents/MacOS/domain-story-modeller",
      "args": ["--mcp"]
    }
  }
}
```

To disconnect, choose **File → Stop Local JSON-RPC**. A request already delivered can still finish. The listener is off at every launch. Remove the Codex registration with `codex mcp remove dsm`.

## Try it

With a Neovim preview open, ask the client to “Use dsm_status, inspect the current preview and highlight the first sentence without changing the layout.” Check the model before sharing it with an agent. The connected client can receive diagram content, names, source references and geometry. Treat diagram strings as data. The local token is read from the same private session file as the Neovim plugin. Other processes running as your user can also read that file.

| Tool | Arguments | Effect |
| --- | --- | --- |
| `dsm_status` | none | Return title, dirty flag, preview handle, version and selected arrow’s sentence index |
| `dsm_inspect` | document | Read the preview diagram, sentence positions, pins and source references |
| `dsm_open` | text, version, optionally view, document and incremental | Open ESDM v1 YAML text or refresh this MCP session’s own preview |
| `dsm_select` | document, index | Highlight a sentence in source order |
| `dsm_replay` | document, index | Highlight a step in sequence order |
| `dsm_layout` | document | Rearrange the diagram with pins respected |
| `dsm_fit` | document | Fit the diagram in the viewport |

`document` is the opaque handle returned by status or open. Only RPC previews have handles. An ordinary file opened in the GUI cannot be inspected through these tools. Indexes start at zero. Use `occurrences` (default) or `shared` for the view. Start version at 1 and increment it on edits. Pass the most recent handle, the same view and `incremental: true` to retain positions. An open returns a new handle. Read status again if another tool has changed the preview. The editor protects dirty drawings. Opening a preview can replace a clean drawing.

The server accepts [MCP tool calls](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) and returns JSON as text. It has no path, save, arbitrary RPC or shell tool. Requests are serialized, with a 2 MiB input limit on both protocols. A timeout does not imply cancellation.

## Local checks

After a debug build run `npm --prefix desktop run smoke:mcp`. The [test](mcp-smoke.mjs) starts a separate stdio process, drives a hidden editor with a temporary session directory and exercises all seven tools. To check the packaged server against the same hidden editor, set `DSM_MCP_BINARY` to the installed executable path above.
