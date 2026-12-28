import { build } from "esbuild";
import { writeFile, readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const { outputFiles } = await build({
  absWorkingDir: process.cwd(),
  entryPoints: ["map.mjs"],
  bundle: true,
  format: "iife",
  write: false,
  outdir: "out",
  minify: true,
  legalComments: "inline",
});
const bundle = (ext) => outputFiles.find((f) => f.path.endsWith(ext)).text;
const html = await readFile("map.html", "utf8");
const notices = [
  "Miragon Wardley Maps",
  await readFile("MIRAGON-LICENSE.txt", "utf8"),
];
const { packages } = JSON.parse(await readFile("package-lock.json", "utf8"));
for (const [dir, meta] of Object.entries(packages)) {
  if (!dir || meta.dev || dir.startsWith("node_modules/@miragon/wardley-"))
    continue;
  for (const name of await readdir(dir)) {
    if (/^(license|notice)$/i.test(name))
      notices.push(dir.slice(13), await readFile(dir + "/" + name, "utf8"));
  }
}
const doc =
  html.replace(
    "</body>",
    () =>
      '<template id="licenses">' +
      notices.join("\n").replaceAll("&", "&amp;").replaceAll("<", "&lt;") +
      "</template></body>",
  ) +
  "<style>" +
  bundle(".css") +
  "</style><script>" +
  bundle(".js").replaceAll(/<\/script/gi, "<\\/script") +
  "</script>";
await writeFile(
  "frame.generated.js",
  "export default " + JSON.stringify(doc) + ";\n",
);
