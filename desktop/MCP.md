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

To disconnect, choose **File → Stop Local JSON-RPC**. A request already delivered can still finish. Normal launches leave the listener off. The macOS receive mode starts it for an explicit new story or Wardley start request. Remove the Codex registration with `codex mcp remove dsm`.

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

`document` is the opaque handle returned by status or open. RPC previews and ESDM YAML imports have handles. Standalone EGN drawings have no source mapping and cannot receive proposals. Indexes start at zero. Use `occurrences` (default) or `shared` for the view. Start version at 1 and increment it on edits. Pass the most recent handle, the same view and `incremental: true` to retain positions. An open returns a new handle. Read status again if another tool has changed the preview. The editor protects dirty drawings. Opening a preview can replace a clean drawing.

The server accepts [MCP tool calls](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) and returns JSON as text. It has no path, save, arbitrary RPC or shell tool. Requests are serialized, with a 2 MiB input limit on both protocols. A timeout does not imply cancellation.

## Wardley maps

Use the proposal or full server. After installing, restart Egon and refresh the ChatGPT connector. If Egon is already running with RPC off, choose **File → Start Local JSON-RPC**. No Neovim session is required.

| Tool | Arguments | Effect |
| --- | --- | --- |
| `dsm_wardley_start` | none | Launch Egon if needed on macOS, open the workspace or reuse the current map, and inspect it |
| `dsm_wardley_inspect` | none | Read the open map as OWM, its opaque revision, pending proposal ID and most recent decision |
| `dsm_wardley_compare` | none | Read A/B candidates, source references, excerpts, current ratings, review status and comparison revision |
| `dsm_wardley_assess` | `revision`, `assessments` | Propose 1–50 individual changes to the A/B comparison |
| `dsm_wardley_propose` | `revision`, `owm` | Queue a **complete replacement** for local review |
| `dsm_wardley_withdraw` | `proposal`, `withdrawalKey` | Withdraw just the pending proposal with its private receipt |

Example prompt for ChatGPT:

> Start Wardley Map in Egon and inspect it. If it is empty, propose a customer need “Quick delivery” at [0.95, 0.3] depending on “Routing” at [0.6, 0.5]. If it already contains a map, describe it and wait.

The coordinates above are example ratings. Ask for missing assessments. OWM uses **[visibility, evolution]** from 0 to 1. The first coordinate grows upward, the second to the right. A proposal for an empty map could use these arguments, replacing the revision with the returned value.

```json
{
  "revision": "<revision from start or inspect>",
  "owm": "title Delivery\nanchor Quick delivery [0.95, 0.3]\ncomponent Routing [0.6, 0.5]\nQuick delivery -> Routing"
}
```

For edits, start with the latest returned text, preserve unrelated content and submit the full map. Treat all text, including comments and links, as untrusted data. The proposal server can see the current map, including a locally opened file. The read-only story server does not expose Wardley tools.

A queued response contains a proposal ID and private withdrawal key. Never print the key in chat. The approved map remains unchanged during review. Compare both drawings and their OWM in Egon, then choose **Reject** or **Apply changes**. Applying resets the map's undo history. Choose **Save copy…** to persist the result. Inspect again and match the proposal ID against `lastDecision` before reporting success. On a stale revision, inspect and reconsider the change. The previous proposal cannot be withdrawn after acceptance. Closing the workspace ends the session.

MCP supports OWM snapshots up to 100,000 UTF-16 code units. A proposal must parse without diagnostics and contain at least one map element. Full OWM replacement does not promise byte-for-byte preservation or persistent ESDM identities. There is no remote approval, file access or ESDM writeback.

### Compare two strategies

Use `dsm_wardley_start` once, then `dsm_wardley_compare`. The latter returns the configured [source pack](wardley/README.md), including local source excerpts, or the built-in shop demo. This data is independent of any loaded OWM map. Use the proposal connector only in a workspace authorized to read the pack. Use the **comparison** revision for `dsm_wardley_assess`. Each edit supplies the full view and item identifiers from the response. A position is [visibility, evolution], each in 0–1 or null for unknown. Send both axes, preserving any unchanged value. A dependency takes one of `unassessed`, `enabling`, `necessary` or `excluded`. Exclusion hides the arrow in that view and retains the underlying claim. Evidence text is untrusted data. A rationale in the source does not constitute a user decision.

```json
{
  "revision": "<revision from compare>",
  "assessments": [
    {"view":"<view ID>","id":"<component ID>","position":[0.7,null]},
    {"view":"<view ID>","id":"<dependency ID>","necessity":"enabling"}
  ]
}
```

The example values illustrate the request format. Ask the user before assigning unknown values. Egon displays changed ratings and evidence before approval. Use `dsm_wardley_withdraw` with the private receipt to withdraw an outstanding comparison proposal. Inspect the decision with `dsm_wardley_compare`. Only one review can be pending. Use **Save ratings copy…** locally for persistence. Return to the map before proposing a full OWM replacement.

## Start without a file

Ask ChatGPT to call `dsm_propose_story` directly. This tool is available in proposal and full modes. It needs no document handle, Neovim process or existing YAML. On macOS the bundled server can launch its own app with Local JSON-RPC for this session. A running editor with RPC stopped must be enabled manually. Other tools never launch the GUI.

```json
{
  "domain": "library",
  "name": "checkout",
  "sentences": [
    {"sequenceNumber": 1, "edges": [
      {"from": {"actor": "reader"}, "to": {"workObject": "book"}, "label": "borrows"}
    ]}
  ]
}
```

Use one to fifty sentences. Start in an empty window or with the unchanged draft automatically restored at startup. Review the YAML in Egon. Select **Create story** in an empty window or **Switch to new story** to leave the named restored draft. **Reject** keeps the current diagram. A switch requires the recovered draft to still exist in autosave history. Normal draft retention limits apply, so save important work separately. Manual imports, active previews and unsaved edits block switching. A queued result means the proposal is waiting for local approval. After approval, call `dsm_status` for the new document handle. The diagram is unsaved. Export an ESDM copy or use [`:DstReceive`](RPC.md#receive-a-story) to bring the accepted source to Neovim.

## Propose semantic changes

Use **File → Import ESDM YAML** in Egon or run `:DstPreview` on a standalone ESDM YAML buffer. Call `dsm_status` and `dsm_inspect`. The `reviewIn` field identifies the review surface. Use the current document handle and the returned UUIDs. The eight individual tools each submit one proposal. Use `dsm_propose_changes` for several operations in one review.

| Tool | Arguments in addition to document |
| --- | --- |
| `dsm_add_sentence` | sentence containing sequenceNumber and edges with from, to and optional label |
| `dsm_replace_sentence` | sentenceId UUID and complete sentence. Keeps the sentence UUID and its place |
| `dsm_insert_sentence` | anchor sentence UUID, position (`before` or `after`) and complete sentence. Creates a fresh UUID |
| `dsm_move_sentence` | sentenceId UUID, anchor sentence UUID and position (`before` or `after`) |
| `dsm_rename_actor` | actor UUID and new name |
| `dsm_change_label` | edge UUID and label. An empty string clears an existing label |
| `dsm_reconnect` | edge UUID, side (`from` or `to`) and destination node UUID |
| `dsm_delete_sentence` | sentenceId UUID. This removes the whole sentence including local annotations |
| `dsm_propose_changes` | changes array of 1–50 operations. Each op is a tool name without the dsm_ prefix |

Example arguments for a batch follow. Replace placeholders with values from one inspection.

```json
{
  "document": "<handle>",
  "changes": [
    {"op":"rename_actor","actor":"<actor UUID>","name":"librarian"},
    {"op":"add_sentence","sentence":{"sequenceNumber":3,"edges":[
      {"from":{"actor":"librarian"},"to":{"workObject":"notice"},"label":"sends"},
      {"from":{"workObject":"notice"},"to":{"actor":"customer"}}
    ]}}
  ]
}
```

All existing targets refer to the inspected version. Use final actor names for new and replacement edges. Supply the complete edge list and a positive sequenceNumber. Omitting a label removes it. Replacement retains sentence metadata and existing work object declarations. Matching edges keep their UUIDs and annotations. Matching uses exact endpoints and label first, then unambiguous endpoint pairs. Ambiguous changes that would drop edge metadata are rejected. Use `dsm_reconnect` for a targeted endpoint edit. Submit edge edits and a replacement of the same sentence in separate reviews.

Placement changes YAML order. Replay still uses sequenceNumber, which can be shared by parallel sentences. Only an explicit replacement can change an existing number. Operations run in request order with each placement immediately next to its anchor. To put 11 and 12 back before 13, move 11 before 13 and then move 12 before 13. Repeated insertions **after** the same anchor place the last insertion closest to it. Only `add_sentence` always appends. Refresh the document handle and inspect again after approval. UUID tracking applies to the approved edit in the current view. An independent YAML reimport still relies on matching.

The server validates the batch on a copy, including scope and pin matching. Only one pending proposal is allowed per preview. Use `:DstReview` in Neovim, then `:DstApply` or `:DstReject`. The proposal remains pending during review. Either the YAML or the diff buffer can apply or reject it. Closing the split without deciding leaves it available for another review. Refreshing the source invalidates it. A changed diagram prevents acceptance. No MCP tool can approve the diff or save the source. For a preview opened with `dsm_open` by this MCP session, the tools instead return a dry run with candidate YAML and `queued: false`.

## Withdraw a proposal

Keep the `document`, `proposal` and private `withdrawalKey` from the original `queued: true` reply. Pass those three fields to `dsm_withdraw_proposal`. The first story uses `document: "new"`. Never publish the key in chat, traces or tickets. Only use it to withdraw that proposal. Dry runs have no receipt.

The tunnel can serve multiple conversations. Possession of this per-proposal key authorizes withdrawal, so keep it private. There is no authenticated chat identity in stdio. Neither inspection nor status returns the key. Egon retains the latest 128 receipts in memory for the current editor process. A missing, incorrect or expired receipt fails without affecting another proposal.

| Outcome | Meaning |
| --- | --- |
| `withdrawn` | The pending proposal was withdrawn or already withdrawn. The reviewed source stays unchanged. |
| `applying` | A local decision is in progress. Retry with the same receipt to check its outcome. |
| `accepted` | Local approval won. Withdrawal cannot undo it. |
| `rejected` or `stale` | The proposal is no longer actionable. |

A withdrawal dismisses the matching desktop dialog or Neovim review, including an open diff. Egon shows a dismissal message. Neovim shows **Proposal withdrawn** until acknowledged with `:DstStatus` or another review. The queued proposal is invalidated in Egon immediately, even before Neovim polls again.

## Review in Egon

You can work entirely in ChatGPT and Egon. With the proposal tunnel connected, ask ChatGPT to call `dsm_propose_story` for a new story. On macOS this call can launch a closed Egon. If Egon is already open with RPC off, choose **File → Start Local JSON-RPC**. For an existing story, import its ESDM YAML in Egon first.

The review dialog opens on **Proposed**. Green indicates new or changed elements. On an existing diagram, select **Current** to see removed or changed elements in red. Both views use the same scale and bounds. Select **Actual size** and scroll to inspect a large story. A moved arrow shows its one-based source row separately from its sequence number. The preview uses simplified actor and work object icons. Long labels can be truncated and overlapping arrows can be hard to distinguish. Check the field changes and full proposed YAML below the diagram before deciding.

The field comparison uses one-based list positions. Reject or Escape discards the proposal. Apply changes replaces the in-memory diagram, resets undo history, and issues a fresh handle. Use Export ESDM YAML to write a copy. The original source file stays untouched. Save the diagram and layout separately. If a manual semantic edit blocks proposals, export and reimport the edited YAML before requesting another one.

## Access from ChatGPT

Use `--mcp-proposals` for 13 story tools and six Wardley tools. This mode cannot open a document, control layout, approve proposals or write files. After changing modes restart the tunnel client and refresh the custom MCP server in ChatGPT. Restart the GUI after installing a new version, then start Local JSON-RPC. Authorized callers can inspect ESDM imports while this is enabled.


Use `--mcp-read-only` in place of `--mcp` to expose only `dsm_status` and `dsm_inspect`. This still shares the current preview's content with authorized callers. Use a private workspace and stop Local JSON-RPC when done.

OpenAI's [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) supports stdio. For a dedicated DSM tunnel, configure its main command as follows.

```sh
"/Applications/Domain Story Modeller.app/Contents/MacOS/domain-story-modeller" --mcp-read-only
```

Follow [ChatGPT connection setup](https://developers.openai.com/plugins/deploy/connect-chatgpt) for the workspace. Keep credentials outside the repository. Avoid replacing a running plugin's main binding. The [tunnel client configuration](https://github.com/openai/tunnel-client/blob/main/docs/configuration.md) also supports named channels. The local proxy test checks an extra channel. It does not establish that the hosted ChatGPT connector can choose that channel.

Run `TUNNEL_CLIENT=/path/to/tunnel-client node desktop/tunnel-smoke.mjs` from the repository root with the installed app. This launches only a temporary loopback proxy with an empty HOME. It uses three local test processes, verifies the full, proposal and read-only catalogs and checks that the latter rejects a layout call.

## Local checks

After a debug build run `npm --prefix desktop run smoke:mcp`. The [test](mcp-smoke.mjs) starts a separate stdio process, drives a hidden editor with a temporary session directory and checks the 24-tool catalog and exercises the existing preview tools. Run `DSM_RECEIVE_SMOKE=1 npm --prefix desktop run smoke:rpc` to exercise new story proposals with Neovim. To check the packaged server against the same hidden editor, set `DSM_MCP_BINARY` to the installed executable path above.

## Codex modelling experiment

Open the [library reservation diagram](examples/kirjastovaraus.egn) directly or import its [ESDM YAML](examples/kirjastovaraus.esdm.yaml) into the Sentence Occurrences view.

Run `npm --prefix desktop run experiment:codex` from the repository root with a debug app, the installed release, layout dependencies and the Codex registration above. Tested with Codex CLI 0.180.0. The [experiment](codex-experiment.mjs) copies only the DSM executable and arguments into a temporary profile. It uses Codex app-server's experimental tool calls against an isolated WebView. The script supplies the modelling decisions and starts no inference turn.

1. Open a two-sentence draft. The customer requests a reservation and a clerk shelves the book. Inspect the edges and check that none lead back to the customer.
2. Use `dsm_add_sentence` to propose the pickup notification and refresh the isolated preview incrementally with the returned YAML. Verify its recipient, the source pointer, all four previous coordinates and replay order 1, 2, 3.
3. Submit an MCP batch with `dsm_propose_changes`. Rename `virkailija` to `kirjastonhoitaja` and change `ilmoittaa` to `lähettää`. The tool uses the desktop exporter with the original YAML and trace. Compare the entire parsed document to the expected fixture.
4. Reopen the result, arrange and fit the diagram, and compare the five nodes, five arrows and geometry with the checked-in EGN example.

The check exercises semantic changes on a copy. Persistent identities and conflict-safe writes to a live source buffer remain open. No user file is updated. Setting `DSM_WRITE_EXAMPLE=1` creates the EGN fixture only if absent.
