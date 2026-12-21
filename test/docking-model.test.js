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
  const ship = shipAt(-1);
  const docking = createDockingState();
  primeCrossing(docking);
  updateDocking(docking, ship, target);
  assert.equal(docking.status, "docked");
  assert.equal(ship.velocity.length(), 0);
});

test("a misaligned crossing is rejected and safely recovered", () => {
  const target = station();
  const ship = shipAt(-1, 30);
  const docking = createDockingState();
  primeCrossing(docking);
  updateDocking(docking, ship, target);
  assert.equal(docking.status, "approach");
  assert.match(docking.message, /HULL STRIKE/);
  assert.ok(ship.position.z > -2800 + DOCKING_PORT.localPosition.z + 100);
});

test("crossing the docking plane outside the approach corridor does not recover the ship", () => {
  const target = station();
  const ship = shipAt(-1, 300);
  const docking = createDockingState();
  primeCrossing(docking);
  const before = ship.position.clone();
  updateDocking(docking, ship, target);
  assert.equal(docking.status, "approach");
  assert.deepEqual(ship.position.toArray(), before.toArray());
  assert.doesNotMatch(docking.message, /RECOVERING|SAFE RECOVERY/);
});

test("an excessively fast crossing cannot tunnel through the port", () => {
  const target = station();
  const ship = shipAt(-1);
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

test("a grazing approach to station structure is swept and recovered", () => {
  const target = station();
  const ship = shipAt(100);
  ship.position.set(170, 0, -2800);
  const docking = createDockingState();
  docking.previousPlaneDistance = -200;
  docking.previousShipPosition = new THREE.Vector3(170, 0, -2700);
  updateDocking(docking, ship, target);
  assert.match(docking.message, /HULL COLLISION/);
  assert.ok(ship.position.z > -2800 + 220);
});

test("backing out of an approach does not trigger docking", () => {
  const target = station();
  const ship = shipAt(20);
  const docking = createDockingState();
  updateDocking(docking, ship, target);
  ship.position.z += 10;
  ship.velocity.set(0.35, 0, 10);
  updateDocking(docking, ship, target);
  assert.equal(docking.status, "approach");
  assert.doesNotMatch(docking.message, /CLAMPS ENGAGED/);
});

test("a docked ship follows the station as its port rotates", () => {
  const target = station();
  const ship = shipAt(-1);
  const docking = createDockingState();
  docking.status = "docked";
  const before = ship.position.clone();
  target.rotation.z = 0.2;
  updateDocking(docking, ship, target);
  assert.ok(ship.position.distanceTo(before) > 1);
  assert.ok(ship.velocity.length() > 0);
});

test("docking tolerance is validated and defaults to a modestly forgiving setting", async () => {
  const { DEFAULT_DOCKING_TOLERANCE_PERCENT, getDockingLimits, setDockingTolerance } =
    await import("../src/simulation/docking-model.js");
  const docking = createDockingState();
  assert.equal(docking.tolerancePercent, DEFAULT_DOCKING_TOLERANCE_PERCENT);
  assert.equal(getDockingLimits(docking).angularErrorDegrees, DOCKING_PORT.maxAngularErrorDegrees * 1.25);
  assert.equal(setDockingTolerance(docking, 150), 150);
  assert.throws(() => setDockingTolerance(docking, 151), /100 to 150/);
  assert.throws(() => createDockingState({ tolerancePercent: 99 }), /100 to 150/);
});

test("increased docking tolerance allows a small additional position margin", () => {
  const target = station();
  const strictShip = shipAt(-1, 17);
  const strict = createDockingState({ tolerancePercent: 100 });
  primeCrossing(strict);
  updateDocking(strict, strictShip, target);
  assert.equal(strict.status, "approach");

  const forgivingShip = shipAt(-1, 17);
  const forgiving = createDockingState({ tolerancePercent: 150 });
  primeCrossing(forgiving);
  updateDocking(forgiving, forgivingShip, target);
  assert.equal(forgiving.status, "docked");
});
