# Two projections of supplier-led-project-initiative

DSM experiment for [coordination issue 39](https://github.com/Verneri/esdm-linkml/issues/39). The measurements used the [layout implementation](../layout.mjs) and [measurement code](../metrics.mjs) at [75eb38c8](https://github.com/Verneri/domain-story-modeller/commit/75eb38c8d5acdc0c9eb7a41126c275863531106f).

| Geometry | Nodes | Edges | Crossings | Interior waypoints | Manhattan length | Width × height | Area |
|---|---:|---:|---:|---:|---:|---:|---:|
| [Shared objects](shared.json) | 41 | 90 | 157 | 186 | 120333 | 2320 × 5541 | 12855120 |
| [Sentence occurrences](occurrences.json) | 69 | 90 | 28 | 164 | 186194 | 4120 × 7701 | 31728120 |

The shared input uses the [existing EGN](https://github.com/Verneri/esdm-linkml/blob/7707abc1f7a64f96eb422c399bf5b5e84bd4222c/experiments/013-it-project-discovery/supplier-led-project-initiative.egn). The occurrence input uses the [ESDM YAML](https://github.com/Verneri/esdm-linkml/blob/7707abc1f7a64f96eb422c399bf5b5e84bd4222c/experiments/013-it-project-discovery/supplier-led-project-initiative.esdm.yaml). Both source blobs match the earlier local revision 183ff59cb73c2d63185d27a1e655cc03426912bc. The script checks the Git blob IDs before use.

The second input has 13 actors plus 56 work object occurrences across 47 sentences. The script uses sentence-local names and temporary positional IDs for this measurement only. The JSON files preserve coordinates and routes for measurement. They omit labels, annotations, groups and metadata. They are neither import fixtures nor the proposed ASG exchange format.

Both runs use elkjs 0.12.2, layered RIGHT, ORTHOGONAL, seed 42, 80 × 80 nodes, node and inter-layer spacing 240, padding 160, sorted inputs and integer rounding. Count strict perpendicular intersections of segments from distinct arrows. Omit endpoint contacts and collinear overlaps. Area covers the node rectangles, excluding labels and any routes outside the bounds.

The second drawing has 82.2% fewer crossings and uses 2.47 times the area. IDs, graph topology and ordering differ. This comparison does not isolate a single causal factor or measure readability.

## Reproduce

From desktop/layout with Node 24 and Python with PyYAML 6.0.3, use an ESDM-LinkML checkout at 7707abc1f7a64f96eb422c399bf5b5e84bd4222c.

```sh
npm ci
npm test
python3 reproduce.py /path/to/esdm-linkml
git diff --exit-code -- evidence
```

To recount crossings, bends and length directly from the saved coordinates, only Node is needed.

```sh
node metrics.mjs evidence/shared.json evidence/occurrences.json
```
