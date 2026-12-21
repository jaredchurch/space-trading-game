import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createFlightState, stepFlight } from "../src/simulation/flight-model.js";
import { getDockingGuidance } from "../src/simulation/docking-model.js";
import { createDockingComputerState, engageDockingComputer, updateDockingComputer } from "../src/simulation/docking-computer.js";

function createStation() {
  const station = new THREE.Group();
  station.position.set(0, 0, -2800);
  return station;
}

function createShipAtPort(station, distance = 400) {
  const ship = createFlightState();
  const portPosition = new THREE.Vector3(0, 70, 220);
  station.localToWorld(portPosition);
  const portOrientation = station.quaternion.clone().multiply(
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 4, "XYZ"))
  );
  ship.position.copy(portPosition).add(
    new THREE.Vector3(0, 0, distance).applyQuaternion(station.quaternion)
  );
  ship.orientation.copy(portOrientation);
  ship.velocity.set(0, 0, -4);
  return { ship, portOrientation };
}

test("flight model supports lateral and vertical thruster inputs", () => {
  const ship = createFlightState();
  stepFlight(ship, { strafe: 1, lift: -1, thrust: 0 }, 1 / 60);
  assert.ok(ship.velocity.x > 0);
  assert.ok(ship.velocity.y < 0);
  assert.equal(ship.velocity.z, 0);
});

test("docking computer corrects lateral and vertical port offsets", () => {
  const station = createStation();
  const { ship } = createShipAtPort(station);
  ship.position.y += 30;
  const docking = { status: "approach" };
  const computer = createDockingComputerState({ equipped: true, failureProbability: 0 });
  engageDockingComputer(computer, ship, station, docking, () => 0);
  const input = updateDockingComputer(computer, ship, station, docking);
  assert.ok(input.strafe < 0, "computer should counter positive lateral offset");
  assert.ok(input.lift < 0, "computer should counter positive vertical offset");
});

test("docking computer aligns from large attitude errors on all three axes", () => {
  const scenarios = [
    { axis: new THREE.Vector3(1, 0, 0), degrees: 15 },
    { axis: new THREE.Vector3(0, 1, 0), degrees: 45 },
    { axis: new THREE.Vector3(0, 0, 1), degrees: 90 }
  ];

  for (const scenario of scenarios) {
    const station = createStation();
    const { ship, portOrientation } = createShipAtPort(station);
    ship.orientation.copy(portOrientation).multiply(
      new THREE.Quaternion().setFromAxisAngle(scenario.axis, THREE.MathUtils.degToRad(scenario.degrees))
    );
    const computer = createDockingComputerState({ equipped: true, failureProbability: 0 });
    const docking = { status: "approach" };
    assert.equal(engageDockingComputer(computer, ship, station, docking, () => 0).ok, true);

    for (let frame = 0; frame < 900; frame += 1) {
      const input = updateDockingComputer(computer, ship, station, docking);
      stepFlight(ship, input, 1 / 60);
    }

    const guidance = getDockingGuidance(ship, station);
    assert.ok(
      guidance.angularError <= 3,
      `expected ${scenario.degrees} degree initial error to converge; got ${guidance.angularError.toFixed(2)} degrees`
    );
  }
});

test("approach returns to alignment and cuts forward thrust when alignment is lost", () => {
  const station = createStation();
  const { ship, portOrientation } = createShipAtPort(station);
  ship.orientation.copy(portOrientation).multiply(
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(12))
  );
  const computer = createDockingComputerState({ equipped: true, failureProbability: 0 });
  computer.engaged = true;
  computer.phase = "APPROACHING";

  const input = updateDockingComputer(computer, ship, station, { status: "approach" });
  assert.equal(computer.phase, "ALIGNING");
  assert.equal(input.thrust, 0);
  assert.ok(Math.abs(input.yaw) > 0, "computer should actively correct the new yaw error");
});

test("attitude controller damps existing angular velocity while correcting", () => {
  const station = createStation();
  const { ship, portOrientation } = createShipAtPort(station);
  ship.orientation.copy(portOrientation).multiply(
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), THREE.MathUtils.degToRad(20))
  );
  ship.angularVelocity.x = 0.4;
  const computer = createDockingComputerState({ equipped: true, failureProbability: 0 });
  computer.engaged = true;
  computer.phase = "ALIGNING";

  const input = updateDockingComputer(computer, ship, station, { status: "approach" });
  assert.ok(input.pitch < 0, "correction should rotate toward the port frame");
});
