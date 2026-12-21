import test from "node:test";
import assert from "node:assert/strict";
import { createFlightState, stepFlight } from "../src/simulation/flight-model.js";
import { constrainToSunSurface, SYSTEM_ENVIRONMENTS } from "../src/navigation/system-world.js";
import * as THREE from "three";

test("flight can travel beyond the docking-guidance proximity range", () => {
  const state = createFlightState();
  for (let frame = 0; frame < 900; frame += 1) {
    stepFlight(state, { thrust: 1 }, 1 / 60);
  }
  assert.ok(state.position.length() > 600, "Flight movement must not stop at the docking-guidance threshold");
});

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

test("the ship can fly from system origin to the primary star's surface boundary", () => {
  const sun = SYSTEM_ENVIRONMENTS.Greenhaven.sun;
  const centre = new THREE.Vector3(sun.position.x, sun.position.y, sun.position.z);
  const state = createFlightState();
  state.orientation.setFromUnitVectors(new THREE.Vector3(0, 0, -1), centre.clone().normalize());

  for (let frame = 0; frame < 12000; frame += 1) {
    stepFlight(state, { thrust: 1 }, 1 / 60);
    constrainToSunSurface(state.position, state.velocity, sun);
  }

  assert.ok(Math.abs(state.position.distanceTo(centre) - (sun.radius + 80)) < 0.01,
    "Continuous forward flight should reach and stop at the primary star's surface boundary");
});
