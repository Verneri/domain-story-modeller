# Desktop architecture

## Current boundary

The Rust executable creates one system WebView. Tauri runs the Angular development server from the parent package during development and embeds the production output when packaging. Both paths use the upstream entry point. Desktop scripts rely on the Cargo-installed Tauri CLI so the upstream npm lockfile stays intact.

The shell registers no custom commands, filesystem plugins or network listeners. The bundled editor uses its own WebView storage, separate from a browser session. Keep the application identifier stable between builds.

## Planned integration

Use a narrow adapter around the existing editor services. Read structured story data from the modeler and send changes through its command stack. Use full imports for document replacement only, since importStory restarts the editor and clears the dirty flag.

Keep path selection and writes in Rust. A cancelled or failed write must leave the document dirty. Avoid exposing arbitrary filesystem access to the WebView.

Keep ESDM parsing separate from layout. Turn sentences into graph elements before assigning coordinates and waypoints. The first import should yield ordinary editable objects. Evaluate matching unchanged elements after testing real diagrams with repeated work objects.

Share editor operations between native menus, Neovim and MCP. For live previews, distinguish unsaved buffer revisions from saved documents. Avoid overwriting edits when both clients have changed a story.
