import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  createDockingComputerState, engageDockingComputer, disengageDockingComputer,
  setDockingComputerEquipment, setDockingComputerFailureProbability,
  updateDockingComputer, validateFailureProbability
} from "../src/simulation/docking-computer.js";

function station() {
  const value = new THREE.Group();
  value.position.set(0, 0, -2800);
  return value;
}
function shipAt(distance = 400) {
  return {
    position: new THREE.Vector3(0, 70, -2800 + 220 + distance),
    velocity: new THREE.Vector3(0, 0, -4),
    orientation: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 4, "XYZ")),
    angularVelocity: new THREE.Vector3()
  };
}
function dockingState() { return { status: "approach", message: "manual" }; }

test("failure probability accepts only integer percentages from zero to one hundred", () => {
  for (const value of [0, 1, 50, 100]) assert.equal(validateFailureProbability(value), value);
  for (const value of [-1, 101, 2.5, "50", NaN]) assert.throws(() => validateFailureProbability(value), RangeError);
});

test("computer cannot engage without equipment or outside engagement range", () => {
  const target = station();
  const ship = shipAt(400);
  const docking = dockingState();
  const uninstalled = createDockingComputerState();
  assert.equal(engageDockingComputer(uninstalled, ship, target, docking).ok, false);
  const installed = createDockingComputerState({ equipped: true });
  assert.equal(engageDockingComputer(installed, shipAt(601), target, docking).ok, false);
  assert.equal(installed.engaged, false);
});

test("zero percent performs one probability roll and cannot fail", () => {
  const state = createDockingComputerState({ equipped: true, failureProbability: 0 });
  let calls = 0;
  const result = engageDockingComputer(state, shipAt(), station(), dockingState(), () => { calls += 1; return 0; });
  assert.equal(result.ok, true);
  assert.equal(calls, 1);
  assert.equal(state.attemptFailurePhase, null);
});

test("one hundred percent guarantees a failure and selects its phase separately", () => {
  const state = createDockingComputerState({ equipped: true, failureProbability: 100 });
  const target = station();
  const ship = shipAt();
  const beforePosition = ship.position.clone();
  const beforeVelocity = ship.velocity.clone();
  const docking = dockingState();
  let calls = 0;
  engageDockingComputer(state, ship, target, docking, () => (++calls === 1 ? 0 : 0));
  assert.equal(state.attemptFailurePhase, "ALIGNING");
  const control = updateDockingComputer(state, ship, target, docking, 1 / 60);
  assert.equal(control.fault, true);
  assert.equal(state.phase, "FAULT");
  assert.equal(state.engaged, false);
  assert.deepEqual(ship.position.toArray(), beforePosition.toArray());
  assert.deepEqual(ship.velocity.toArray(), beforeVelocity.toArray());
  assert.match(state.faultMessage, /MANUAL CONTROL RESTORED/);
  assert.equal(calls, 2);
});

test("failure probability is snapshotted at engagement; tuning applies next attempt", () => {
  const state = createDockingComputerState({ equipped: true, failureProbability: 100 });
  const target = station();
  const ship = shipAt();
  engageDockingComputer(state, ship, target, dockingState(), () => 0);
  assert.equal(state.attemptProbability, 100);
  setDockingComputerFailureProbability(state, 0);
  assert.equal(state.attemptProbability, 100);
  disengageDockingComputer(state);
  engageDockingComputer(state, ship, target, dockingState(), () => 0);
  assert.equal(state.attemptProbability, 0);
  assert.equal(state.attemptFailurePhase, null);
});

test("pilot can immediately disengage and equipment removal disengages", () => {
  const state = createDockingComputerState({ equipped: true });
  engageDockingComputer(state, shipAt(), station(), dockingState(), () => 0.5);
  assert.equal(state.engaged, true);
  disengageDockingComputer(state);
  assert.equal(state.engaged, false);
  assert.equal(state.phase, "STANDBY");
  engageDockingComputer(state, shipAt(), station(), dockingState(), () => 0.5);
  setDockingComputerEquipment(state, false);
  assert.equal(state.equipped, false);
  assert.equal(state.engaged, false);
});
