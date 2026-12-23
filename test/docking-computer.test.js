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

test("computer accepts engagement speeds up to 50 u/s and rejects faster approaches", () => {
  const target = station();
  const docking = dockingState();
  const makeShipAtSpeed = speed => {
    const ship = shipAt(400);
    ship.velocity.set(0, 0, -speed);
    return ship;
  };
  for (const speed of [0, 20, 49.9, 50]) {
    const state = createDockingComputerState({ equipped: true });
    const result = engageDockingComputer(state, makeShipAtSpeed(speed), target, docking, () => 0.5);
    assert.equal(result.ok, true, `Expected ${speed} u/s to be accepted`);
  }
  const drifting = createDockingComputerState({ equipped: true });
  const driftShip = makeShipAtSpeed(4);
  driftShip.velocity.x = 5;
  const driftResult = engageDockingComputer(drifting, driftShip, target, docking, () => 0.5);
  assert.equal(driftResult.ok, false);
  assert.match(driftResult.error, /Lateral drift too high/);

  const tooFast = createDockingComputerState({ equipped: true });
  const result = engageDockingComputer(tooFast, makeShipAtSpeed(50.1), target, docking, () => 0.5);
  assert.equal(result.ok, false);
  assert.match(result.error, /50 u\/s or less/);
  assert.match(tooFast.faultMessage, /50 u\/s OR LESS/);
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

test("intermediate failure probability is evaluated once per attempt", () => {
  const target = station();
  const docking = dockingState();
  const failing = createDockingComputerState({ equipped: true, failureProbability: 50 });
  let calls = 0;
  const rolls = [0.49, 0.5];
  engageDockingComputer(failing, shipAt(), target, docking, () => { calls += 1; return rolls.shift(); });
  assert.equal(failing.attemptFailurePhase, "APPROACHING");
  assert.equal(calls, 2);

  const passing = createDockingComputerState({ equipped: true, failureProbability: 50 });
  calls = 0;
  engageDockingComputer(passing, shipAt(), target, docking, () => { calls += 1; return 0.51; });
  assert.equal(passing.attemptFailurePhase, null);
  assert.equal(calls, 1);
});

test("simulation boundary rejects a corrupted failure probability", () => {
  const state = createDockingComputerState({ equipped: true });
  state.failureProbability = 101;
  assert.throws(() => engageDockingComputer(state, shipAt(), station(), dockingState(), () => 0), RangeError);
  assert.equal(state.engaged, false);
});

test("failures in every control phase safely return control without moving the ship", () => {
  const scenarios = [
    { phase: "ALIGNING", phaseRoll: 0, distance: 400 },
    { phase: "APPROACHING", phaseRoll: 0.4, distance: 400 },
    { phase: "ENTERING", phaseRoll: 0.8, distance: 80 }
  ];
  for (const scenario of scenarios) {
    const state = createDockingComputerState({ equipped: true, failureProbability: 100 });
    const target = station();
    const ship = shipAt(scenario.distance);
    const beforePosition = ship.position.clone();
    const beforeVelocity = ship.velocity.clone();
    const beforeOrientation = ship.orientation.clone();
    const rolls = [0, scenario.phaseRoll];
    engageDockingComputer(state, ship, target, dockingState(), () => rolls.shift());
    // Exercise the selected fault handler directly for each supported control phase.
    state.phase = scenario.phase;
    assert.equal(state.attemptFailurePhase, scenario.phase);
    const control = updateDockingComputer(state, ship, target, dockingState());
    assert.equal(control.fault, true, scenario.phase);
    assert.equal(state.phase, "FAULT", scenario.phase);
    assert.equal(state.engaged, false, scenario.phase);
    assert.deepEqual(ship.position.toArray(), beforePosition.toArray(), scenario.phase);
    assert.deepEqual(ship.velocity.toArray(), beforeVelocity.toArray(), scenario.phase);
    assert.deepEqual(ship.orientation.toArray(), beforeOrientation.toArray(), scenario.phase);
  }
});
