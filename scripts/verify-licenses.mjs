import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const lock = JSON.parse(await readFile("package-lock.json", "utf8"));
const packages = Object.entries(lock.packages)
  .filter(([path]) => path.startsWith("node_modules/"))
  .map(([path, metadata]) => ({ path, license: metadata.license }))
  .sort((a, b) => a.path.localeCompare(b.path));

const missing = packages.filter(pkg => !pkg.license);
assert.equal(missing.length, 0,
  `Missing licence metadata in package-lock.json: ${missing.map(pkg => pkg.path).join(", ")}`);

const counts = new Map();
for (const pkg of packages) {
  const license = Array.isArray(pkg.license) ? pkg.license.join(" OR ") :
    typeof pkg.license === "object" ? JSON.stringify(pkg.license) : String(pkg.license);
  counts.set(license, (counts.get(license) ?? 0) + 1);
}
console.log(`Verified licence metadata for ${packages.length} locked packages.`);
for (const [license, count] of [...counts.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  console.log(`${license}: ${count}`);
}
