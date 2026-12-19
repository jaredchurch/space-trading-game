import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  DOCKING_PORT, createDockingState, getDockingGuidance,
  updateDocking, validateFlightState
} from "../src/simulation/docking-model.js";

function station() {
  const value = new THREE.Group();
  value.position.set(0, 0, -2800);
  return value;
}
function shipAt(distance, lateral = 0) {
  const diagonal = lateral * Math.SQRT1_2;
  return {
    position: new THREE.Vector3(diagonal, 70 + diagonal, -2800 + 220 + distance),
    velocity: new THREE.Vector3(-0.35, 0, -10),
    orientation: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 4, "XYZ")),
    angularVelocity: new THREE.Vector3()
  };
}
function primeCrossing(docking) {
  docking.previousPlaneDistance = 1;
}

test("port guidance exposes the rectangular aperture approach frame", () => {
  const guidance = getDockingGuidance(shipAt(400), station());
  assert.equal(guidance.distance, 400);
  assert.ok(Math.abs(guidance.angularError) < 0.01);
});

test("a correctly aligned, slow swept crossing docks", () => {
  const target = station();
  const ship = shipAt(249);
  const docking = createDockingState();
  primeCrossing(docking);
  updateDocking(docking, ship, target);
  assert.equal(docking.status, "docked");
  assert.equal(ship.velocity.length(), 0);
});

test("a misaligned crossing is rejected and safely recovered", () => {
  const target = station();
  const ship = shipAt(249, 30);
  const docking = createDockingState();
  primeCrossing(docking);
  updateDocking(docking, ship, target);
  assert.equal(docking.status, "approach");
  assert.match(docking.message, /HULL STRIKE/);
  assert.ok(ship.position.z > -2800 + DOCKING_PORT.localPosition.z + 100);
});

test("an excessively fast crossing cannot tunnel through the port", () => {
  const target = station();
  const ship = shipAt(249);
  ship.velocity.set(-80, 0, 0);
  const docking = createDockingState();
  primeCrossing(docking);
  updateDocking(docking, ship, target);
  assert.equal(docking.status, "approach");
  assert.match(docking.message, /TOO FAST/);
  assert.ok(ship.position.z > -2800 + DOCKING_PORT.localPosition.z);
});

test("rotating station transforms the port position and alignment frame", () => {
  const target = station();
  target.rotation.z = Math.PI / 2;
  const guidance = getDockingGuidance(shipAt(400), target);
  assert.ok(Math.abs(guidance.portPosition.x + 70) < 0.001);
  assert.ok(Math.abs(guidance.portPosition.y) < 0.001);
});

test("invalid or unbounded flight state is rejected", () => {
  const valid = shipAt(400);
  assert.equal(validateFlightState(valid), true);
  valid.velocity.x = Number.POSITIVE_INFINITY;
  assert.equal(validateFlightState(valid), false);
});
