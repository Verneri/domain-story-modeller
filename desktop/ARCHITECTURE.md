# Desktop architecture

## Current boundary

The Rust executable creates one system WebView. Tauri runs the Angular development server from the parent package during development and embeds the production output when packaging. Both paths register desktop providers before importing the unchanged upstream entry point. The Angular bootstrap listener reads the title and dirty flag, and the native window follows document title changes. Desktop scripts rely on the Cargo-installed Tauri CLI so the upstream npm lockfile stays intact.

The shell registers no custom commands, filesystem plugins or network listeners. The bundled editor uses its own WebView storage, separate from a browser session. Keep the application identifier stable between builds.

EditorAdapter reads structured data from the current modeler and returns detached EGN snapshots. It delegates current-format EGN loads to the upstream import service and refuses replacement when upstream reports pending edits. Renaming uses the existing command stack. Undo and redo resolve the stack on each call because a full import replaces the modeler.

## Planned integration

Keep path selection and writes in Rust. A cancelled or failed write must leave the document dirty. Avoid exposing arbitrary filesystem access to the WebView.

Keep ESDM parsing separate from layout. Turn sentences into graph elements before assigning coordinates and waypoints. The first import should yield ordinary editable objects. Evaluate matching unchanged elements after testing real diagrams with repeated work objects.

Share editor operations between native menus, Neovim and MCP. For live previews, distinguish unsaved buffer revisions from saved documents. Avoid overwriting edits when both clients have changed a story.
