// Local adapter fixture based on the hypothesis at Verneri/esdm-linkml a802daa.
// No coordinates or canonical concept IDs have been assigned by the source.
export const chain = [
  ["Hyödyllinen IT-muutos", "Ostava asiakas · deliveryStrategy", [1, 2]],
  ["Ongelman ja ratkaisun discovery", "P8–11 · strategiahypoteesi", [3, 5]],
  ["Kehityskyvykkyys", "P29–45 · developmentComponent", [3, 4]],
  ["Osaava tiimi", "P11 ja P22", [6]],
  ["Työskentelyprosessi", "P27 ja prosessitarinat", [7]],
  ["Domain-osaaminen", "Strategiahypoteesi", [6]],
  ["Osaamisen kehittäminen", "expertDevelopmentNeed", []],
  ["Työvälineet", "Työkaluhypoteesi", []],
];

export function projection(ratings) {
  const lines = [
    "title Hyödyllinen IT-muutos (hypoteesi)",
    "// Review draft · ESDM-LinkML a802daa · P = supplier-led-project-initiative",
  ];
  if (!ratings[0]) throw Error("Rate the customer need first.");
  for (const [i, [name, source]] of chain.entries()) {
    const pair = ratings[i];
    if (!pair) continue;
    if (
      pair.length !== 2 ||
      !pair.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
    )
      throw Error("Enter both values from 0 to 1 for " + name);
    lines.push(
      "// " + source,
      (i ? "component " : "anchor ") + name + " [" + pair.join(", ") + "]",
    );
  }
  for (const [i, [name, , targets]] of chain.entries()) {
    if (ratings[i])
      for (const j of targets)
        if (ratings[j]) lines.push(name + " -> " + chain[j][0]);
  }
  return lines.join("\n") + "\n";
}
