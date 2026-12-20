import test from "node:test";
import assert from "node:assert/strict";
import { createFlightState, stepFlight } from "../src/simulation/flight-model.js";

test("flight can travel beyond the docking-guidance proximity range", () => {
  const state = createFlightState();
  for (let frame = 0; frame < 900; frame += 1) {
    stepFlight(state, { thrust: 1 }, 1 / 60);
  }
  assert.ok(state.position.length() > 600, "Flight movement must not stop at the docking-guidance threshold");
});
