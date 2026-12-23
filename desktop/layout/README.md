# ELK layout experiment

Standalone Node 24 experiment. Run in this directory with a flat EGN story containing actors, work objects and activities. Use a fresh output filename.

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
