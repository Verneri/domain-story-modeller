# Desktop architecture

## Current boundary

The Rust executable creates one system WebView. Tauri runs the Angular development server from the parent package during development and embeds the production output when packaging. Both paths register desktop providers before importing the unchanged upstream entry point. The Angular bootstrap listener reads the title and dirty flag, and the native window follows document title changes. Desktop scripts rely on the Cargo-installed Tauri CLI so the upstream npm lockfile stays intact.

The shell registers document commands and listens for native menu and window events. It has no network listener. The bundled editor uses its own WebView storage, separate from a browser session. Keep the application identifier stable between builds.

EditorAdapter reads structured data from the current modeler and returns detached EGN snapshots. It delegates current-format EGN loads to the upstream import service and refuses replacement when upstream reports pending edits. Renaming uses the existing command stack. Undo and redo resolve the stack on each call because a full import replaces the modeler.

## Native documents

The WebView receives an opaque numeric handle and display name. Rust owns the paths selected through native dialogs. Ordinary Save checks the current file against the last read or written contents, then writes a temporary file in the same directory and atomically replaces the destination. The comparison is not a filesystem lock.

The desktop Angular providers track full story replacements and clear the associated file, including for upstream New, Import and draft recovery. Browser download initiation cannot mark a desktop document saved. Save only clears pending changes when the acknowledged snapshot still matches the editor. Native Open and Close share a confirmation path and serialize operations while dialogs are active.

## Planned integration

See [Shared modelling engine and editor clients](SHARED-MODEL.md) for the proposed division of responsibilities, Neovim commands and first integration test.

Keep ESDM parsing separate from layout. Turn sentences into graph elements before assigning coordinates and waypoints. The first import should yield ordinary editable objects. Evaluate matching unchanged elements after testing real diagrams with repeated work objects.

Share editor operations between native menus, Neovim and MCP. For live previews, distinguish unsaved buffer revisions from saved documents. Avoid overwriting edits when both clients have changed a story.
