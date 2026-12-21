import test from "node:test";
import assert from "node:assert/strict";
import { createFlightState, stepFlight } from "../src/simulation/flight-model.js";
import * as THREE from "three";

test("flight can travel beyond the docking-guidance proximity range", () => {
  const state = createFlightState();
  for (let frame = 0; frame < 900; frame += 1) {
    stepFlight(state, { thrust: 1 }, 1 / 60);
  }
  assert.ok(state.position.length() > 600, "Flight movement must not stop at the docking-guidance threshold");
});

import { constrainToSunSurface, SYSTEM_ENVIRONMENTS } from "../src/navigation/system-world.js";

test("primary star can be approached but not traversed", () => {
  const sun = SYSTEM_ENVIRONMENTS.Greenhaven.sun;
  const centre = new THREE.Vector3(sun.position.x, sun.position.y, sun.position.z);
  const position = centre.clone().add(new THREE.Vector3(sun.radius + 20, 0, 0));
  const velocity = new THREE.Vector3(-50, 12, 0);

  const collided = constrainToSunSurface(position, velocity, sun);

  assert.equal(collided, true);
  assert.ok(Math.abs(position.distanceTo(centre) - (sun.radius + 80)) < 0.001);
  assert.ok(Math.abs(velocity.x) < 0.001, "Inward velocity must be removed at the star boundary");
  assert.equal(velocity.y, 12, "Tangential velocity should remain available");
});

test("flight can travel to the primary star's vicinity", () => {
  const sun = SYSTEM_ENVIRONMENTS.Ironfall.sun;
  const centre = new THREE.Vector3(sun.position.x, sun.position.y, sun.position.z);
  const start = new THREE.Vector3();
  assert.ok(start.distanceTo(centre) > sun.radius + 80);
  assert.ok(start.distanceTo(centre) < 40000, "The primary star must remain inside the flight camera's render distance");
});
