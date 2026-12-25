import test from "node:test";
import assert from "node:assert/strict";
import {
  SCANNER_CONFIG, projectScannerContact, scannerViewAngle, isInsideScannerViewVolume
} from "../src/simulation/scanner-model.js";

test("scanner projects horizontal position and exposes altitude independently", () => {
  const above = projectScannerContact({ x: 2100, y: 2100, z: -2100 });
  assert.equal(above.left, 72);
  assert.equal(above.top, 28);
  assert.equal(above.altitude, "above");
  assert.equal(above.altitudeOffset, 8);
  const below = projectScannerContact({ x: 0, y: -4200, z: 0 });
  assert.equal(below.altitude, "below");
  assert.equal(below.altitudeOffset, -16);
});

test("scanner keeps the configured scope range and contact retention hysteresis", () => {
  assert.equal(SCANNER_CONFIG.range, 4200);
  assert.equal(SCANNER_CONFIG.retentionRange, 4800);
  assert.equal(projectScannerContact({ x: 9000, y: 0, z: 0 }).left, 94);
});

test("scanner viewing frustum follows all four camera directions", () => {
  const cases = [
    ["forward", { x: 0, y: 0, z: -100 }, { x: 0, y: 0, z: 100 }, 0],
    ["backward", { x: 0, y: 0, z: 100 }, { x: 0, y: 0, z: -100 }, 180],
    ["left", { x: -100, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }, -90],
    ["right", { x: 100, y: 0, z: 0 }, { x: -100, y: 0, z: 0 }, 90]
  ];
  for (const [view, inside, behind, angle] of cases) {
    assert.equal(isInsideScannerViewVolume(inside, view), true, view);
    assert.equal(isInsideScannerViewVolume(behind, view), false, view);
    assert.equal(scannerViewAngle(view), angle);
  }
});

test("scanner view frustum follows the actual viewport field of view", () => {
  assert.equal(isInsideScannerViewVolume({ x: 90, y: 0, z: -100 }, "forward"), false);
  assert.equal(isInsideScannerViewVolume(
    { x: 90, y: 0, z: -100 }, "forward", { horizontalHalfFov: 50, verticalHalfFov: 36 }
  ), true);
  assert.equal(isInsideScannerViewVolume(
    { x: 0, y: 90, z: -100 }, "forward", { horizontalHalfFov: 50, verticalHalfFov: 36 }
  ), false);
});

test("scanner viewing frustum excludes contacts outside horizontal or vertical field of view", () => {
  assert.equal(isInsideScannerViewVolume({ x: 200, y: 0, z: -100 }, "forward"), false);
  assert.equal(isInsideScannerViewVolume({ x: 0, y: 100, z: -100 }, "forward"), false);
  assert.equal(isInsideScannerViewVolume({ x: 0, y: 20, z: -100 }, "forward"), true);
  assert.equal(isInsideScannerViewVolume({ x: NaN, y: 0, z: -100 }, "forward"), false);
});
