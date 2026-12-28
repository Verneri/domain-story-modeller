# Domain Story Modeller for macOS

This Tauri 2 shell packages the existing Angular app. The root web workflow is unchanged. The File menu works with current-format `.egn` documents.

| Command | Shortcut | Behavior |
| --- | --- | --- |
| Open | ⌘O | Choose an EGN file and associate it with the editor |
| Save | ⌘S | Save to the current file, or choose a destination the first time |
| Save As | ⇧⌘S | Save a copy and switch to that file |
| Close or Quit | ⌘W or ⌘Q | Offer Save, Discard and Cancel for pending changes |

The window title shows the associated filename and a bullet for pending edits. An ordinary Save stops if the current file changed on disk. Use Save As to keep your version separately. Choose a filename ending in .egn and select the original file if using symbolic links.

The toolbar retains the web import and export tools. Imports from the toolbar, file drops and recovered drafts have no associated path, so their first Save asks for a destination. Autosaved drafts remain in WebView storage. Discarding edits does not erase existing recovery drafts.

## Wardley Map

Choose **File → Wardley Map…**. The map opens in an isolated editor over the current story. Start blank with the palette, choose **Open OWM…** for a local `.owm` file, or select **Compare A/B** to review [two value chain hypotheses](wardley/README.md) side by side. Drag a component to reassess its position. **Save copy…** requires a new `.owm` filename. **Back to Egon** returns to the unchanged story. While the map is open, native Open and Save target the map and the first close request returns to the story. Save separately before quitting. Use [Wardley MCP tools](MCP.md#wardley-maps) to review a proposed map from ChatGPT without Neovim. Maps have no automatic recovery.

In **Compare A/B**, use **Save ratings copy…** to keep both sets of assessments in one new `.wardley.json` file. Reopen with **Open ratings…**. **Edit OWM copy** opens one projected map in the drawing editor. Save the drawing separately. Moving elements there does not change the comparison.

## Neovim and local control

The macOS app includes a [local MCP server](MCP.md) for inspecting and controlling a preview from an agent.

Choose **File → Start Local JSON-RPC** and run `:DstPreview` in Neovim for live updates or `:DstOpenEgon` for one import. Use Domain Storytelling YAML directly. With dst-preview installed, standalone DST and Markdown or Org dst blocks also work. To bring diagram edits into a standalone YAML buffer, run [`:DstReview` and `:DstApply`](RPC.md#review-diagram-edits-in-neovim). See [setup, commands and protocol](RPC.md). Normal launches leave the listener off. To [start from scratch](MCP.md#start-without-a-file), call `dsm_propose_story` from ChatGPT and accept in Egon. Optionally run `:DstReceive` in an empty Neovim buffer.

## Import an ESDM story

Choose **File → Import ESDM YAML → Sentence Occurrences…** and select a single `.esdm.yaml` Domain Storytelling v1 document. Actors appear once per story. Each sentence gets separate work objects. **Share Work Objects by Name…** combines matching work object names for display only. In both views ELK arranges the drawing automatically.

Select a node or arrow and choose **File → Show ESDM Source Location…** for the original YAML line numbers and paths. These refer to the imported snapshot, even after graphical edits. Opening another document clears this information.

Use **Layout → Load Layout…** to restore a layout previously saved from the same YAML view. Each view has its own UUIDs. Keep the domain, story name and view unchanged. The version 2 layout can track reordered sentences and renames made in the editor. Layouts from the earlier fixture-specific EGN generator use different IDs.

**Save** asks for a new EGN destination on first save. It cannot write to YAML. The editor uses generic Person and Document icons. Groups, annotations and other source-only metadata remain in the original YAML and in the in-memory source snapshot. They are not represented in the EGN copy. The importer checks projection inputs, not the entire ESDM schema. Multi-document files and YAML aliases are unsupported.

## Export an edited ESDM copy

After importing YAML, use **File → Export ESDM YAML Copy…** and choose a new filename ending in `.esdm.yaml`. The app uses the original import snapshot. It never replaces an existing YAML file. Reimport the exported copy to use it as the next source. An EGN opened by itself has no YAML source trace.

- Rename actors using lowercase ESDM names such as `sales-agent`. All original actor references are updated, including implicit actors.
- Edit an activity label without changing its number. Clearing an existing label removes the field. Unchanged empty and absent labels stay distinct.
- Rename a work object in **Sentence Occurrences** to update its declaration and references in that sentence. A shared node spanning several sentences cannot be renamed on export. A duplicate name within the same sentence also blocks export.
- Reconnect an arrow to an existing actor or to a work object already present in the arrow’s sentence. Removing the last reference to an undeclared actor or work object would erase it from the source, so export stops in that case.
- Add actors and work objects using lowercase ESDM names. Connect each new work object to a single sentence. A new numbered activity with an unused number creates a sentence at the end of the document. New arrows with that same number join it.
- To extend an existing sentence, use its number or connect an unnumbered continuation to a work object that identifies the sentence. When several sentences have the same number, use a sentence-specific work object to distinguish them. Ambiguous new arrows block export.
- Delete an arrow or node by removing it in the diagram. To delete a sentence, remove all its arrows and its work objects. Keep at least one sentence. Use Sentence Occurrences to remove a work object shared across sentences. Removing an element also removes its annotations and memberships from the exported copy.
- Changes to story properties, existing activity numbers or element types still block export. Use EGN to keep those edits.
- Visual edits stay in EGN or a separate layout file. YAML export leaves the EGN dirty flag alone.

Without semantic edits the copy preserves the input text. After edits the YAML library may reformat the document. The exporter reparses it and checks the resulting structure against the intended edits. This check covers the supported projection and does not run the official ESDM linter. After renaming in the editor, save the layout again alongside the edited YAML before closing the drawing.

## Layout menu on the experiment branch

1. Select one or more actors or work objects. Choose **Layout → Pin Selected Nodes**. A dashed teal outline marks each pinned node. Dragging a pinned node manually changes its anchor.
2. Choose **Arrange Unpinned Nodes**. With pins, existing pinned coordinates stay fixed and the editor adjusts affected connections. With no pins, ELK computes all positions and routes. Undo reverses the geometry in one step.
3. Choose **Save Layout As…** to write positions, routes and pins to a separate file ending in `.layout.json`. Save the story separately with ⌘S. Pins are session state until exported. Closing or replacing a document clears them without a prompt.
4. Reimport the edited YAML in the same view or open the corresponding EGN and choose **Load Layout…**. Matching nodes regain their stored positions and pins. The editor places additional nodes around them. Version 2 refuses to move anything if a pin cannot be matched. Use **Unpin Selected Nodes** to release anchors.

YAML-backed drawings save [version 2 layouts](layout/README.md#view-identities) with UUIDs for sentences, nodes and arrows. Fresh YAML imports get new UUIDs until you load the matching layout. An external rename without an editor trace may break a match. Keep the YAML and layout together. The layout includes the story and domain names, element IDs and comparison fingerprints. Treat it as project data.

Existing version 1 layouts and plain EGN drawings use exact EGN IDs. New graphical additions without source references also use version 1 until exported and reimported. Matching IDs and node types cannot prove two stories are related. Loading replaces the pin selection. Undo affects geometry only. Groups and annotations are unsupported.

## Setup

Install Node.js 24, Chrome, Xcode Command Line Tools, stable Rust with Clippy and rustfmt, and the Tauri 2 CLI. From the repository root run the following commands, skipping the Cargo install if cargo tauri --version already reports 2.x.

```sh
cargo install tauri-cli --version '^2' --locked
npm ci
npm --prefix desktop/layout ci
npm --prefix desktop/wardley ci
npm --prefix desktop run dev
```

The development command starts Angular on localhost port 4200. Leave that port free. The experiment branch installs elkjs and yaml separately under desktop/layout.

## macOS release

After setup, run the following from the repository root.

```sh
npm --prefix desktop run release:mac
```

This builds the optimized app for the Mac running the command, checks the executable, icon and signature, then installs **/Applications/Domain Story Modeller.app** and selects it in Finder. The installer verifies the staged copy and swaps it with the previous app on the same volume. It checks the bundle ID and refuses symbolic links. The previous version goes to Trash when available. Any open session continues until you quit and reopen the app. You need write access to /Applications. The build output is `desktop/src-tauri/target/release/bundle/macos/Domain Story Modeller.app`. A later build replaces that output. Pass `-- --no-reveal` to skip Finder while still installing the app. The macOS configuration defaults to an app bundle. The script uses an ad hoc signature for unsigned local builds. External distribution requires separate signing and notarization.

To regenerate the macOS icon and desktop PNGs from [the SVG source](src-tauri/icons/story.svg), run these commands from desktop/src-tauri.

```sh
cargo tauri icon icons/story.svg -o target/story-icons
cp target/story-icons/{icon.icns,icon.png,32x32.png,128x128.png,128x128@2x.png} icons/
```

## Local verification

Run these commands from desktop/.

| Command | What it runs |
| --- | --- |
| `npm run check` | Angular formatting and architecture checks, Rust formatting and Clippy |
| `npm test` | Angular tests once in headless Chrome and Rust tests |
| `npm run verify` | Both checks followed by a production Angular build packaged in a debug macOS app and the native smoke test |
| `npm run smoke:mcp` | Check the MCP catalog and exercise preview tools against an isolated editor |
| `npm run smoke:rpc` | Test local control with headless Neovim and a debug WebView |
| `npm run smoke` | Rerun the previously built debug binary with its embedded tests |
| `npm run release:mac` | Build and verify the release app, then reveal it in Finder |

The first run downloads Rust dependencies. Karma uses port 9876. No GitHub Actions runner or Docker daemon is required.

The debug smoke test runs the embedded app in a hidden private WebView with a 30-second timeout. It drops a synthetic File containing the upstream EGN fixture, checks diagram rendering, snapshots and reimport, exercises rename and undo/redo, and reloads the autosaved draft. It exercises native Open, Save and Save As using a temporary directory instead of interactive pickers. It also checks failed and cancelled writes, the browser beforeunload handler and a native close request with a simulated Cancel response. Manually check the actual dialogs, window close and Quit when changing the native menu. The Rust test runner is excluded from release builds.

After verification, stop any development server and launch the bundle from desktop/.

```sh
open "src-tauri/target/debug/bundle/macos/Domain Story Modeller.app"
```

Check that the canvas, icons and toolbar appear, add an actor, move it and undo the move. For changes to file handling, also open a disposable story, save a copy, reopen it and confirm cancelling a save preserves pending edits.

See [upstream integration](UPSTREAM.md) and the [roadmap](ROADMAP.md).
