import test from "node:test";
import assert from "node:assert/strict";
import {
  SOLAR_HEAT_CONFIG, createSolarHeatState, updateSolarHeat, getSolarHeatWarningLevel
} from "../src/simulation/solar-heat.js";

test("solar heat progresses through staged warnings", () => {
  assert.equal(getSolarHeatWarningLevel(0), "normal");
  assert.equal(getSolarHeatWarningLevel(50), "warning");
  assert.equal(getSolarHeatWarningLevel(70), "danger");
  assert.equal(getSolarHeatWarningLevel(85), "critical");
});

test("a pilot has at least sixteen seconds to escape after the first warning at maximum exposure", () => {
  const state = createSolarHeatState();
  const radius = 100;
  state.temperature = SOLAR_HEAT_CONFIG.warningThreshold;
  let elapsed = 0;
  while (state.temperature < 100 && elapsed < 30) {
    updateSolarHeat(state, radius * SOLAR_HEAT_CONFIG.surfaceRadiusMultiplier, radius, 1);
    elapsed += 1;
  }
  assert.equal(state.temperature, 100);
  assert.ok(elapsed >= 16, `expected at least 16 seconds, got ${elapsed}`);
});

test("heat cools after the ship leaves the danger radius", () => {
  const state = { temperature: 60 };
  const result = updateSolarHeat(state, 10000, 100, 1);
  assert.equal(result.temperature, 36);
  assert.equal(result.warningLevel, "normal");
  assert.equal(result.destroyed, false);
});
