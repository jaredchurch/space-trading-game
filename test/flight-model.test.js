import test from "node:test";
import assert from "node:assert/strict";
import { createFlightState, getSignedForwardSpeed, stepFlight, toggleFlightAssist } from "../src/simulation/flight-model.js";
import { createSolarHeatState, updateSolarHeat } from "../src/simulation/solar-heat.js";

const neutral = { pitch: 0, yaw: 0, roll: 0, thrust: 0 };

test("thrust accelerates the ship and released thrust preserves inertia", () => {
  const state = createFlightState();
  stepFlight(state, { ...neutral, thrust: 1 }, 1 / 60);
  const speedAfterBurn = state.velocity.length();
  assert.ok(speedAfterBurn > 0);
  for (let i = 0; i < 60; i += 1) stepFlight(state, neutral, 1 / 60);
  assert.ok(state.velocity.length() > speedAfterBurn * 0.8);
  assert.ok(state.position.length() > 0);
});

test("reverse thrust reduces forward velocity", () => {
  const state = createFlightState();
  for (let i = 0; i < 30; i += 1) stepFlight(state, { ...neutral, thrust: 1 }, 1 / 60);
  const before = state.velocity.length();
  for (let i = 0; i < 30; i += 1) stepFlight(state, { ...neutral, thrust: -1 }, 1 / 60);
  assert.ok(state.velocity.length() < before);
});

test("rotation responds to pitch, yaw and roll input", () => {
  const state = createFlightState();
  for (let i = 0; i < 20; i += 1) stepFlight(state, { ...neutral, pitch: 1, yaw: -1, roll: 1 }, 1 / 60);
  assert.ok(Math.abs(state.orientation.x) > 0);
  assert.ok(Math.abs(state.orientation.y) > 0);
  assert.ok(Math.abs(state.orientation.z) > 0);
});

test("flight assist can be toggled without changing linear velocity", () => {
  const state = createFlightState();
  state.velocity.set(12, -3, 4);
  const before = state.velocity.clone();
  assert.equal(toggleFlightAssist(state), false);
  assert.deepEqual(state.velocity.toArray(), before.toArray());
  assert.equal(toggleFlightAssist(state), true);
});

test("simulation rejects invalid frame steps", () => {
  assert.throws(() => stepFlight(createFlightState(), neutral, 0.2), RangeError);
});


test("flight assist damps lateral and vertical drift but retains forward inertia", () => {
  const assisted = createFlightState();
  const unassisted = createFlightState();
  assisted.velocity.set(10, 10, -20);
  unassisted.velocity.set(10, 10, -20);
  unassisted.assist = false;
  for (let i = 0; i < 60; i += 1) {
    stepFlight(assisted, neutral, 1 / 60);
    stepFlight(unassisted, neutral, 1 / 60);
  }
  assert.ok(Math.abs(assisted.velocity.x) < Math.abs(unassisted.velocity.x));
  assert.ok(Math.abs(assisted.velocity.y) < Math.abs(unassisted.velocity.y));
  assert.ok(Math.abs(assisted.velocity.z) > 15);
});

test("forward speed remains exactly constant when thrust keys are released", () => {
  const state = createFlightState();
  for (let i = 0; i < 30; i += 1) stepFlight(state, { ...neutral, thrust: 1 }, 1 / 60);
  const velocityAfterBurn = state.velocity.clone();
  for (let i = 0; i < 180; i += 1) stepFlight(state, neutral, 1 / 60);
  assert.ok(state.velocity.distanceTo(velocityAfterBurn) < 1e-10,
    "Releasing W/S must preserve the ship's velocity without passive drag");
});


test("signed forward speed is negative when travelling backwards", () => {
  const state = createFlightState();
  state.velocity.set(0, 0, 12);
  assert.equal(getSignedForwardSpeed(state), -12);
  state.velocity.set(0, 0, -12);
  assert.equal(getSignedForwardSpeed(state), 12);
});

test("signed forward speed excludes lateral drift", () => {
  const state = createFlightState();
  state.velocity.set(8, 0, -12);
  assert.equal(getSignedForwardSpeed(state), 12);
});


test("solar heat rises progressively as the ship approaches the sun", () => {
  const state = createSolarHeatState();
  updateSolarHeat(state, 4 * 1000, 1000, 1);
  const outerHeat = state.temperature;
  updateSolarHeat(state, 1.2 * 1000, 1000, 1);
  assert.ok(state.temperature > outerHeat);
  assert.ok(state.temperature > 2);
});

test("solar heat cools after retreating beyond the danger radius", () => {
  const state = createSolarHeatState();
  updateSolarHeat(state, 1.2 * 1000, 1000, 1);
  const heated = state.temperature;
  updateSolarHeat(state, 5 * 1000, 1000, 1);
  assert.ok(state.temperature < heated);
  updateSolarHeat(state, 5 * 1000, 1000, 20);
  assert.equal(state.temperature, 0);
});

test("sustained proximity to the photosphere overheats and destroys the ship", () => {
  const state = createSolarHeatState();
  let result = { destroyed: false };
  for (let frame = 0; frame < 3600 && !result.destroyed; frame += 1) {
    result = updateSolarHeat(state, 1.08 * 1000, 1000, 1 / 60);
  }
  assert.equal(result.destroyed, true);
  assert.equal(state.temperature, 100);
});

test("solar heat ignores invalid frame inputs", () => {
  const state = createSolarHeatState();
  assert.equal(updateSolarHeat(state, 1000, 1000, 0).temperature, 0);
  assert.equal(updateSolarHeat(state, Number.NaN, 1000, 1).temperature, 0);
});
