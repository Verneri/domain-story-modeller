# ELK layout experiment

The [desktop Layout menu](../README.md#layout-menu-on-the-experiment-branch) and the standalone Node 24 experiment share the same placement code. Run in this directory with a flat EGN story containing actors, work objects and activities. Use a fresh output filename.

```sh
npm ci
npm test
node full.mjs input.egn > arranged.egn
node metrics.mjs input.egn arranged.egn
node positions.mjs input.egn > positions.json
node positions.mjs updated.egn arranged.egn > incremental.json
```

Full layout uses elkjs 0.12.2, layered placement, orthogonal routes, fixed seed 42, sorted IDs and ordered activities. It preserves the input envelope (legacy dst or current domainStory.businessObjects). The prototype assumes 80 × 80 symbols. Groups and annotations are unsupported.

Positions mode returns an ID-to-coordinate mapping for a separate router. With a previous story, matching IDs retain their exact positions, including manual off-grid edits. New shapes use a neighboring anchor and ELK's preferred direction, then search free 40-unit grid cells. This does not route new arrows or repair old ones. Reusing the ESDM experiment's grid router for off-grid anchors would require terminal adapters.

## Local comparison

ESDM-LinkML experiment 013, supplier-led-project-initiative.egn, 41 nodes and 90 arrows. The original source was unchanged. For the middle row a temporary copy of layout-egn.mjs read positions.json instead of its literal coordinates and used max coordinate / 40 + 10 for each grid bound.

| Layout | Strict crossings | Interior waypoints | Manhattan length |
| --- | ---: | ---: | ---: |
| Original manual placement and grid router | 318 | 294 | 134800 |
| ELK placement and grid router | 315 | 303 | 146680 |
| ELK placement and ELK routes | 157 | 186 | 120333 |

Crossings count perpendicular segment pairs from different arrows, excluding endpoint touches and collinear overlaps. Metrics ignore text, arrowhead visibility and reading order. ELK's bounding box grew from 4240 to 5541 units high. Check the picture before choosing defaults.

Repeated full runs produced identical output locally. Reversing the input preserved positions. In a separate incremental run one existing object was moved off grid and one new connected shape added. All 41 old coordinates stayed fixed. That guarantee depends on stable IDs across imports.

See [the projection comparison](evidence/README.md) for the 41-node and 69-node measurements and reproduction steps.

## Interactive comparison

Build a self-contained, read-only Finnish HTML page for the two [measured layouts](evidence/README.md). Use Python with PyYAML 6.0.3 and the pinned ESDM-LinkML checkout. The HTML template needs data from the generator. Each run takes a new output filename.

```sh
mkdir -p preview
python3 compare.py /path/to/esdm-linkml preview/DSM-vertailu.html
node compare.test.mjs preview/DSM-vertailu.html
```

Open the generated file locally. Arrow keys move between sentences. Select a node to list related sentences. Switch between the full story and a fitted sentence, or use the text differences button to cycle through differences. The browser test uses Chrome on macOS or the executable specified by CHROME_BIN.

The [fixture map](evidence/edge-map.json) lists legacy EGN arrows in YAML sentence and edge order. The initial mapping used directed endpoints and sentence numbers, with numeric ID prefixes for the 21 unnumbered continuations. The generator now reads this explicit table, checks both source blobs, verifies direction and available numbers, and requires complete coverage. It never parses IDs to resolve a sentence. The EGN IDs connection_22a and connection_22b both have number 23. Five activity labels differ between the source formats.

| Sentence | EGN ID | Occurrence geometry ID |
| --- | --- | --- |
| 11 | connection_11b | e-10-7 |
| 14 | connection_14a | e-13-0 |
| 17 | connection_17a | e-16-0 |
| 21 | connection_21a | e-20-0 |
| 22 | connection_22_prepare | e-21-0 |

Display names come from EGN. Activity labels and work object notes come from YAML, with the original EGN wording shown for differences. This mapping is specific to the source blobs in compare.py. It cannot disambiguate arbitrary parallel sentences or produce stable IDs across revisions. The generated page contains source text and stays local.

## Editable EGN copies

From desktop/layout, use the same pinned checkout and a fresh output directory. Generated files contain source text and stay local. The generator refuses to reuse a directory to protect manual edits.

```sh
mkdir -p preview
python3 compare.py /path/to/esdm-linkml preview/egon/vertailu.html --editor-dir preview/egon
npm --prefix .. run build -- --debug --bundles app
DSM_PROJECTION_TEST_DIR="$PWD/preview/egon" npm --prefix .. run smoke
```

Open shared.egn (41 nodes) or occurrences.egn (69 nodes) in the desktop app with Cmd+O. Save As keeps the generated input available for another test. Each EGN 4 copy uses the same YAML activity labels, including the five differences above, and the legacy icon set, description and node names. Unlabelled edges display empty text without a sequence number. Neither source file changes. Scope is unspecified. Annotations, groups and the distinction between absent and empty text cannot be recovered reliably from these copies.

In trace.json each arrow in both drawings maps to an edge and sentence JSON Pointer in the identified YAML Git blob. The pointers work only for that revision. They do not establish identity across edits or revisions. The trace describes the initial projections and is not updated by the editor.

The [debug WebView test](editor-smoke.js) imports both copies, moves one node 40 units right using the editor command stack, saves to a temporary file, restores the unmodified input and reopens the saved file. It checks all node names and relative positions, 90 rendered connections, directed endpoints, labels and numbers. Egon aligns the drawing to the origin on import, so the test allows a uniform translation. It also pins the moved node, saves the layout separately, reopens the EGN, moves the node again and loads the layout. It checks the restored positions, waypoint coordinates and pin marker, then exercises constrained placement, unpinning, full ELK layout and undo. The test substitutes temporary paths for native picker interaction. It does not write semantic edits to YAML.

## Experimental layout file

[sidecar.mjs](sidecar.mjs) implements a DSM-local version 1 file for one EGN view. The nodes array contains id, type, x, y and pinned. The edges array contains id, source, target and waypoints. The file is independent of the YAML trace and includes no activity labels or node names. It is not a shared ESDM schema.

Loading anchors every matching node, including unpinned ones. Only pinned nodes stay fixed on a subsequent Arrange command. Previously saved routes apply only when the edge ID and both endpoint IDs match and both endpoint positions are available. The editor repairs other affected connections. When pins constrain placement, the editor uses its normal connection adjustment, so orthogonal obstacle avoidance is not guaranteed. Without pins ELK supplies the complete routes.

## View identities

[identity.mjs](identity.mjs) creates random UUIDs for an imported view’s sentences, nodes and arrows. EGN IDs still identify the objects in the current drawing. The version 2 layout stores a view-scoped identity index alongside version 1 geometry. Loading an exact EGN copy checks its IDs, endpoint links and fingerprints. Reopening YAML requires the original domain, story name and projection. No UUIDs are written to ESDM YAML.

During incremental refresh and layout restore, the matcher first honors known UUIDs. For new imports, it compares directed endpoint roles and name fingerprints, edge label fingerprints and sequence numbers. It accepts unique matches on both sides, including unchanged edges after renumbering. A sequence number alone never establishes correspondence. Occurrence nodes stay scoped to their matched sentence. An unmatched pin blocks the operation. Unmatched unpinned elements receive fresh identities. A saved layout can carry names indirectly through EGN IDs. The fingerprints are comparison aids, not anonymization.

An editor rename retains the original EGN ID during editing. Save Layout As after the rename or apply it through Neovim review so the index can use the updated names. Independent text edits, indistinguishable parallel sentences and replacement stories with the same names remain ambiguous. This is a DSM view index, separate from any future cross-project semantic identity service.

## Direct YAML import tests

The experimental [import adapter](esdm.mjs) reads one YAML snapshot without the legacy EGN file or its mapping table. It retains sequence numbers as story data. Sentence and edge indexes in this snapshot distinguish parallel sentences and edges. A node trace contains declaration and reference locations. The source model retains missing labels even when the editor displays empty text.

Run from desktop/layout after installing dependencies and building the debug app. Set `experiment` to an absolute path in the ESDM-LinkML checkout.

```sh
experiment=/path/to/esdm-linkml/experiments/013-it-project-discovery
DSM_ESDM_EXPERIMENT_013="$experiment" npm test
DSM_ESDM_TEST_FILE="$experiment/supplier-led-project-initiative.esdm.yaml" npm --prefix .. run smoke
```

The optional Node test checks a work object rename in sentence 44 of work-item-rejection against the entire original story, including annotations on the other occurrences. It processes both views of the stories in the experiment root, variants and process directories. The [Tauri test](esdm-smoke.js) replaces the YAML picker and source dialog with test data, checks both rendered projections, saves an EGN copy, reimports the YAML, restores a pinned position from disk and verifies that a failed import leaves the drawing intact. It also exports a layout-only copy, edits an actor and a label, reconnects a continuation to another actor, renames a work object in the occurrence view, writes a new YAML file and reimports the edited contents in both views. The test substitutes temporary paths for the export dialog. It does not exercise Finder or write to the source repository.


## Structural YAML edits

[The structural edit planner](structure.mjs) resolves incoming and outgoing endpoints against the imported sentence indexes. Existing edges keep their source paths. New arrows use a positive number or a work object whose sentence can be resolved. A fresh number creates one new sentence. This convention cannot express a second new parallel sentence with that number. The planner rejects ambiguous assignments, conflicting scopes and disconnected new work objects.

The exporter applies changes to the original document before removing list entries in descending index order. Optional lists disappear when emptied. Unchanged sentence numbers and the relative order of surviving source entries are preserved. New sentences are appended in ascending order of their numbers. After a structural edit, reimport the exported copy before relying on its new source locations.

The optional experiment 013 test adds a courier, a box and a numbered activity, exports the new sentence, then removes all three from the reimported graph. It compares the entire parsed result to the original source for every story in both views. The Tauri test performs the same operation on a small synthetic story via the editor's modeling commands.
