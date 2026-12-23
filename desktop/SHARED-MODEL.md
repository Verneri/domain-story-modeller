# Shared modelling engine and editor clients

Design proposal. The Neovim commands, shared engine and transports below are planned. The existing desktop adapter and native EGN documents provide the first integration boundary.

## One story, multiple representations

```text
Neovim (Markdown / Org) ──┐
                           ├── CLI / LSP ── parsers ── source trees ── resolver
VS Code ──────────────────┘                                              │
                                                               typed story graph
                                                                         │
Egon / Tauri ── editor adapter ── EGN mapping ────────────────────────────┘
```

Each source format gets a syntax tree (AST) with file and range information. Keep the original text so a rename can edit only the relevant tokens, preserving surrounding prose, comments and formatting. Resolve names into a shared semantic graph (ASG) using ESDM concepts and LinkML types. Attach source locations to diagnostics and references. Incomplete edits should yield useful diagnostics while the preview retains the last valid graph.

The shared engine owns parsing, resolution, linting, refactoring and format conversions. The proposed home for the language tooling is ESDM-LinkML. Keep a versioned contract and fixtures between repositories. Avoid build dependencies on sibling checkout paths. The implementation language and packaging remain open.

## Editor boundaries

- Neovim sends buffer text, URI, document version and cursor position through a thin Lua client. Use the same language server for VS Code. Let the server handle references, diagnostics and workspace edits.
- The CLI supports local conversion and checks without a running GUI. It can read unsaved text from standard input. No separate MCP client is required.
- Egon owns interactive canvas edits, undo, selection, replay and native files. Use the desktop adapter to apply commands. Keep any local editor control API focused on live views and session state. MCP can reuse these operations.
- A preview belongs to a buffer version. Ignore stale results. Open a generated story separately from a dirty canvas. A graphical change to a text-backed story should propose a source edit against the originating version and require conflict resolution if the buffer changed.

## Proposed Neovim commands

| Command | Behavior |
| --- | --- |
| `:DstPreview` | Render the story under the cursor from the current buffer, including unsaved edits. |
| `:DstExport` | Generate validated ESDM YAML for that story and report unsupported constructs. |
| `:DstOpenEgon` | Open an editable version in the desktop app without overwriting the source. |
| `:DstLayout` | Calculate initial positions or arrange new elements while preserving manual placements. |
| `:DstReplay` | Step through sentences in sequence order and highlight the matching source range. |
| `:DstLint` | Show diagnostics at the relevant source locations using the shared rules. |

Evaluate diagram.nvim and markdown-preview.nvim as optional preview frontends. Keep parsing and validation in the shared engine.

## Outputs and limits

| Target | Mapping |
| --- | --- |
| ESDM YAML | Domain Storytelling v1 document with story-level actors and sentence-local work objects |
| EGN / Egon | Editable diagram with icon set, coordinates and routed edges |
| RDF / Cytoscape | Semantic triples and a graph view linked by stable identifiers |
| PlantUML / SVG | Read-only diagram projections |
| CML | Context maps when bounded contexts and relationships are explicitly modelled |
| Given–When–Then | Scenario drafts when preconditions, triggers and expected outcomes are known |

A story alone may leave context boundaries or expected outcomes unspecified. Report missing information before generating CML or executable tests. Keep layout data separate from semantic identity. Repeated work objects with the same name in different sentences can have different positions.

## First integration test

1. Start with one validated ESDM YAML example containing a repeated work object in two sentences. Use it as the reference before choosing a Markdown or Org grammar.
2. Resolve it into a typed graph, generate an editable Egon view with automatic layout, then manually move one element.
3. Add a sentence and refresh. Check that the existing element stays in place and the new occurrence gets its own position. Ask for user resolution if matching is ambiguous.
4. Export ESDM and compare the semantic graph, including edge direction and sentence order. Changing only layout must leave semantics unchanged.
5. Exercise the same story through a Neovim buffer. Check that lint ranges, preview selection and replay refer to the same sentence. A stale preview must never overwrite a newer edit.
