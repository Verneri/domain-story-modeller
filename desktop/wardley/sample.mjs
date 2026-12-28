// Public demo data. The local ESDM source pack is loaded only at runtime.
const ref = { source: "demo", heading: "Workshop notes" };
function view(id, labels, edges) {
  const nodes = labels.map((label, i) => ({
    id: label === "Stock records" ? "stock" : id + i,
    label,
    kind: i ? "component" : "userNeed",
    sourceRefs: [ref],
  }));
  return {
    id,
    anchorNeed: nodes[0].id,
    nodes,
    sourceRefs: [ref],
    dependencies: edges.map(([a, b], i) => ({
      id: id + "-link-" + i,
      from: nodes[a].id,
      to: nodes[b].id,
      reason:
        labels[a] +
        " may depend on " +
        labels[b] +
        ". Ask the shop team to verify this assumption.",
      sourceRefs: [ref],
      necessity: "unassessed",
      assessment: "draft",
    })),
  };
}
export const sample = {
  fixture: "shop-demo-1",
  names: ["A · In store", "B · Online"],
  chain: {
    version: "wardley-chain-draft-v0",
    sources: { demo: { path: "workshop.txt" } },
    views: [
      view(
        "store",
        [
          "Collect an order",
          "Pick up point",
          "Order lookup",
          "Counter staff",
          "Stock records",
          "Shelf space",
        ],
        [
          [0, 1],
          [1, 2],
          [1, 3],
          [2, 4],
          [1, 5],
        ],
      ),
      view(
        "online",
        [
          "Receive an order",
          "Delivery",
          "Picking",
          "Parcel labels",
          "Routing",
          "Packaging",
          "Stock records",
          "Payment",
        ],
        [
          [0, 1],
          [0, 2],
          [1, 3],
          [1, 4],
          [2, 5],
          [2, 6],
          [3, 4],
          [0, 7],
          [5, 6],
        ],
      ),
    ],
  },
  excerpts: {
    "demo:Workshop notes": {
      line: 1,
      text: "Fictional example. The shop offers both counter pickup and home delivery.",
    },
  },
};
