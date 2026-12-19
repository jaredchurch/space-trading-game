import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";

const productionHtml = await readFile("dist/index.html", "utf8");
const testHtml = await readFile("dist-test/test/index.html", "utf8");
assert.match(productionHtml, /\/space-trading-game\//);
assert.match(testHtml, /\/space-trading-game\/test\//);

async function filesUnder(path) {
  const entries = await readdir(path, { withFileTypes: true });
  const nested = await Promise.all(entries.map(entry => {
    const child = join(path, entry.name);
    return entry.isDirectory() ? filesUnder(child) : Promise.resolve([child]);
  }));
  return nested.flat();
}
const productionFiles = await filesUnder("dist");
const testFiles = await filesUnder("dist-test");
const productionText = (await Promise.all(productionFiles.filter(file => /\.(html|js|css)$/.test(file)).map(file => readFile(file, "utf8")))).join("\n");
const testText = (await Promise.all(testFiles.filter(file => /\.(html|js|css)$/.test(file)).map(file => readFile(file, "utf8")))).join("\n");
for (const marker of ["createChaseCamera", "CHASE VIEW", "test-tools/chase-camera", "TEST TUNING", "test-tuning-menu", "Docking computer failure probability"]) {
  assert.ok(!productionText.includes(marker), `Production output contains test-only marker: ${marker}`);
}
assert.ok(testText.includes("createChaseCamera") || testText.includes("CHASE VIEW"), "Test output is missing its developer-only camera controls");\nassert.ok(testText.includes("TEST TUNING") && testText.includes("test-tuning-menu"), "Test output is missing the isolated tuning menu");
console.log("Build contract verified: Pages base paths and production/test separation.");
