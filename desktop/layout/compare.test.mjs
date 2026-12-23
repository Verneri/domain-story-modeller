import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const page = readFileSync(resolve(process.argv[2]), "utf8");
const test = `
function expect(test) {if(!test)throw Error('check failed at '+index)}
expect(data.sentences.length===47);
expect(JSON.stringify(data.stats)==='[[157,186,12855120],[28,164,31728120]]');
for(let i=0;i<47;i++){
  show(i);
  for(const panel of document.querySelectorAll('article')){
    expect(panel.querySelectorAll('.highlight').length===data.sentences[i].links.length);
    expect(panel.querySelectorAll('.active').length>=2);
  }
}
expect(document.querySelector('#next').disabled);
const different=[];
for(let i=0;i<5;i++){
 document.querySelector('#diffs').click();
 expect(document.querySelector('.diff'));
 different.push(data.sentences[index].number);
}
expect(different.join()==='11,14,17,21,22');
document.querySelector('#all').click();
expect(overview && document.querySelectorAll('.distant').length===2);
for(let i=0;i<10;i++)document.querySelector('.tools button:nth-child(2)').click();
expect(document.querySelectorAll('.distant').length===1);
document.querySelector('#focus').click();
expect(!overview);
document.querySelector('#back').click();
expect(index===20);
document.querySelector('.active').dispatchEvent(new MouseEvent('click'));
expect(document.querySelector('#detail').textContent.includes('Lauseet'));
document.body.dataset.result='passed';
`;
const dir = mkdtempSync(join(tmpdir(), "dsm-compare-"));
try {
  const file = join(dir, "test.html");
  writeFileSync(
    file,
    page.replace(/<\/script>\s*<\/html>/, () => test + "</script></html>"),
  );
  const html = execFileSync(
    process.env.CHROME_BIN ||
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    [
      "--headless",
      "--disable-background-networking",
      "--no-first-run",
      "--window-size=1380,900",
      "--user-data-dir=" + join(dir, "profile"),
      "--dump-dom",
      pathToFileURL(file).href,
    ],
    { encoding: "utf8", timeout: 45000, maxBuffer: 5000000 },
  );
  assert.ok(
    html.includes('<body data-result="passed"'),
    "Browser checks did not complete",
  );
  console.log(
    "Passed both views, all 47 sentences, differences, zoom, navigation and selection",
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
