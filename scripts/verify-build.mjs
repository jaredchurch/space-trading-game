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
assert.ok(!productionFiles.some(file => file.endsWith("test/index.html")), "Production output contains the test entry page");
assert.ok(!productionFiles.some(file => file.includes("dev-entry") || file.includes("test-tools/tuning")), "Production output contains test-only entry or tuning assets");
const productionText = (await Promise.all(productionFiles.filter(file => /\.(html|js|css)$/.test(file)).map(file => readFile(file, "utf8")))).join("\n");
const testText = (await Promise.all(testFiles.filter(file => /\.(html|js|css)$/.test(file)).map(file => readFile(file, "utf8")))).join("\n");
for (const marker of ["createChaseCamera", "CHASE VIEW", "test-tools/chase-camera", "TEST TUNING", "test-tuning-menu"]) {
  assert.ok(!productionText.includes(marker), `Production output contains test-only marker: ${marker}`);
}
assert.ok(testText.includes("createChaseCamera") || testText.includes("CHASE VIEW"), "Test output is missing its developer-only camera controls");
assert.ok(testText.includes("TEST TUNING") && testText.includes("test-tuning-menu") && testText.includes("Docking computer failure probability"), "Test output is missing the isolated tuning menu and failure control");
console.log("Build contract verified: Pages base paths and production/test separation.");
