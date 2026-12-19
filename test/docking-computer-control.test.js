import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createFlightState, stepFlight } from "../src/simulation/flight-model.js";
import { createDockingComputerState, engageDockingComputer, updateDockingComputer } from "../src/simulation/docking-computer.js";

test("flight model supports lateral and vertical thruster inputs", () => {
  const ship = createFlightState();
  stepFlight(ship, { strafe: 1, lift: -1, thrust: 0 }, 1 / 60);
  assert.ok(ship.velocity.x > 0);
  assert.ok(ship.velocity.y < 0);
  assert.equal(ship.velocity.z, 0);
});

test("docking computer corrects lateral and vertical port offsets", () => {
  const station = new THREE.Group();
  station.position.set(0, 0, -2800);
  const ship = {
    position: new THREE.Vector3(20, 90, -2800 + 220 + 400),
    velocity: new THREE.Vector3(),
    orientation: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 4, "XYZ")),
    angularVelocity: new THREE.Vector3()
  };
  const docking = { status: "approach" };
  const computer = createDockingComputerState({ equipped: true, failureProbability: 0 });
  engageDockingComputer(computer, ship, station, docking, () => 0);
  const input = updateDockingComputer(computer, ship, station, docking, 1 / 60);
  assert.ok(input.strafe < 0, "computer should counter positive lateral offset");
  assert.ok(input.lift < 0, "computer should counter positive vertical offset");
});
