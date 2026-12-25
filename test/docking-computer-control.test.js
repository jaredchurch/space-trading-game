import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createFlightState, stepFlight } from "../src/simulation/flight-model.js";
import { DOCKING_PORT, getDockingGuidance } from "../src/simulation/docking-model.js";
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

test("docking computer rejects engagement outside the three-dimensional port range", () => {
  const station = createStation();
  const { ship } = createShipAtPort(station, 400);
  ship.position.x += 500;
  const computer = createDockingComputerState({ equipped: true, failureProbability: 0 });
  const result = engageDockingComputer(computer, ship, station, { status: "approach" }, () => 0);
  assert.equal(result.ok, false);
  assert.match(result.error, /within 600 units/);
  assert.equal(computer.engaged, false);
});

test("docking computer rejects engagement when too close to the port", () => {
  const station = createStation();
  const { ship } = createShipAtPort(station, 40);
  const computer = createDockingComputerState({ equipped: true, failureProbability: 0 });
  const result = engageDockingComputer(computer, ship, station, { status: "approach" }, () => 0);
  assert.equal(result.ok, false);
  assert.match(result.error, /Too close/);
  assert.equal(computer.engaged, false);
});

test("docking computer rejects engagement above safe approach speed", () => {
  const station = createStation();
  const { ship } = createShipAtPort(station, 400);
  ship.velocity.set(0, 0, -55);
  const computer = createDockingComputerState({ equipped: true, failureProbability: 0 });
  const result = engageDockingComputer(computer, ship, station, { status: "approach" }, () => 0);
  assert.equal(result.ok, false);
  assert.match(result.error, /Approach speed too high/);
  assert.equal(computer.engaged, false);
});

test("docking computer retains engagement beyond its initial range with hysteresis", () => {
  const station = createStation();
  const { ship } = createShipAtPort(station, 400);
  const computer = createDockingComputerState({ equipped: true, failureProbability: 0 });
  const docking = { status: "approach" };
  assert.equal(engageDockingComputer(computer, ship, station, docking, () => 0).ok, true);

  ship.position.x += 500;
  const retainedInput = updateDockingComputer(computer, ship, station, docking);
  assert.notEqual(retainedInput.abort, true);
  assert.equal(computer.engaged, true, "small range increase beyond 600 units should not disengage the computer");

  ship.position.x += 200;
  const positionBeforeAbort = ship.position.clone();
  const input = updateDockingComputer(computer, ship, station, docking);
  assert.equal(input.abort, true);
  assert.equal(computer.engaged, false);
  assert.equal(computer.phase, "ABORTED");
  assert.match(computer.faultMessage, /OUT OF RANGE/);
  assert.ok(ship.position.equals(positionBeforeAbort), "abort must not teleport the ship");
});

test("docking computer aborts when the ship crosses behind the port plane", () => {
  const station = createStation();
  const { ship } = createShipAtPort(station, 400);
  const computer = createDockingComputerState({ equipped: true, failureProbability: 0 });
  const docking = { status: "approach" };
  assert.equal(engageDockingComputer(computer, ship, station, docking, () => 0).ok, true);
  const guidance = getDockingGuidance(ship, station);
  ship.position.copy(guidance.portPosition).addScaledVector(guidance.outward, -5);
  const positionBeforeAbort = ship.position.clone();
  const input = updateDockingComputer(computer, ship, station, docking);
  assert.equal(input.abort, true);
  assert.equal(computer.engaged, false);
  assert.equal(computer.phase, "ABORTED");
  assert.match(computer.faultMessage, /PLANE CROSSED/);
  assert.ok(ship.position.equals(positionBeforeAbort), "abort must not teleport the ship");
});

test("docking computer aims for a centred staging point before correcting port-axis alignment", () => {
  const station = createStation();
  const { ship } = createShipAtPort(station);
  ship.position.x += 30;
  ship.position.y += 30;
  const guidance = getDockingGuidance(ship, station);
  const targetForward = new THREE.Vector3(0, 0, -1).applyQuaternion(guidance.approachOrientation);
  const toStagingPoint = guidance.stagingPoint.clone().sub(ship.position).normalize();

  assert.equal(guidance.stagingActive, true);
  assert.ok(guidance.stagingPoint.distanceTo(guidance.portPosition.clone().addScaledVector(guidance.outward, DOCKING_PORT.stagingDistance)) < 1e-8);
  assert.ok(targetForward.dot(toStagingPoint) > 0.999999, "nose should point directly at the centred staging point");

  const docking = { status: "approach" };
  const computer = createDockingComputerState({ equipped: true, failureProbability: 0 });
  engageDockingComputer(computer, ship, station, docking, () => 0);
  const input = updateDockingComputer(computer, ship, station, docking);
  assert.equal(input.strafe, 0, "the first leg should fly directly to the staging point, not sidestep independently");
  assert.equal(input.lift, 0, "the first leg should fly directly to the staging point, not sidestep independently");
  assert.equal(input.thrust, 0, "computer must finish pointing at the staging point before applying forward thrust");
  assert.equal(computer.phase, "ALIGNING", "the staging leg must begin with attitude alignment");
});

test("docking computer aims directly at the centre of an offset port, not merely parallel to its plane", () => {
  const station = createStation();
  const { ship, portOrientation } = createShipAtPort(station, 400);
  const portRight = new THREE.Vector3(1, 0, 0).applyQuaternion(portOrientation);
  ship.position.addScaledVector(portRight, 40);

  const guidance = getDockingGuidance(ship, station);
  const shipForwardAtTarget = new THREE.Vector3(0, 0, -1).applyQuaternion(guidance.approachOrientation);
  const lineToStagingPoint = guidance.stagingPoint.clone().sub(ship.position).normalize();

  assert.ok(guidance.angularError < 0.01, "the ship is parallel to the port plane in this scenario");
  assert.ok(guidance.approachAngularError > 1, "the centre-line target must include the lateral offset");
  assert.ok(
    shipForwardAtTarget.dot(lineToStagingPoint) > 0.999999,
    "the target ship nose must point at the centred staging point before the final dock approach"
  );

  const computer = createDockingComputerState({ equipped: true, failureProbability: 0 });
  const docking = { status: "approach" };
  assert.equal(engageDockingComputer(computer, ship, station, docking, () => 0).ok, true);
  const input = updateDockingComputer(computer, ship, station, docking);
  assert.ok(input.yaw > 0.01, "the controller must yaw toward the centred staging point instead of remaining parallel to the port plane");
});

test("docking computer aligns from large attitude errors on all three axes", () => {
  const axes = [
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, 0, 1)
  ];
  const scenarios = axes.flatMap(axis => [15, 45, 90].map(degrees => ({ axis, degrees })));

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
  const computer = createDockingComputerState({ equipped: true, failureProbability: 0 });
  computer.engaged = true;
  computer.phase = "ALIGNING";

  const withoutRate = updateDockingComputer(computer, ship, station, { status: "approach" }).pitch;
  ship.angularVelocity.x = -0.4;
  const withRate = updateDockingComputer(computer, ship, station, { status: "approach" }).pitch;
  assert.ok(withoutRate < 0, "correction should rotate toward the port frame");
  assert.ok(
    Math.abs(withRate) < Math.abs(withoutRate),
    "controller should reduce its command when angular velocity is already carrying the ship toward alignment"
  );
});


test("docking computer damps rotation before beginning the approach", () => {
  const station = createStation();
  const { ship, portOrientation } = createShipAtPort(station);
  ship.orientation.copy(portOrientation);
  ship.angularVelocity.y = 0.5;
  const computer = createDockingComputerState({ equipped: true, failureProbability: 0 });
  computer.engaged = true;
  computer.phase = "ALIGNING";

  const input = updateDockingComputer(computer, ship, station, { status: "approach" });
  assert.equal(computer.phase, "ALIGNING", "ship should remain in alignment until angular motion settles");
  assert.equal(input.thrust, 0, "forward thrust should remain disabled while the ship is rotating");
  assert.ok(input.yaw < 0, "controller should counter residual yaw even when attitude error is zero");
});


test("docking computer follows the changing staging target frame", () => {
  const station = createStation();
  const { ship } = createShipAtPort(station, 400);
  const computer = createDockingComputerState({ equipped: true, failureProbability: 0 });
  const docking = { status: "approach" };
  assert.equal(engageDockingComputer(computer, ship, station, docking, () => 0).ok, true);

  station.rotation.z += DOCKING_PORT.stationAngularSpeed / 60;
  const input = updateDockingComputer(computer, ship, station, docking);
  assert.ok(
    Math.hypot(input.pitch, input.yaw, input.roll) > 0,
    "controller should feed forward the moving line-of-sight target even before a large attitude error develops"
  );
});

test("docking computer tracks the rotating station port frame", () => {
  const station = createStation();
  const { ship } = createShipAtPort(station, 400);
  const computer = createDockingComputerState({ equipped: true, failureProbability: 0 });
  const docking = { status: "approach" };
  assert.equal(engageDockingComputer(computer, ship, station, docking, () => 0).ok, true);

  for (let frame = 0; frame < 1200 && computer.engaged; frame += 1) {
    const input = updateDockingComputer(computer, ship, station, docking);
    if (input.abort) break;
    stepFlight(ship, input, 1 / 60);
    station.rotation.z += DOCKING_PORT.stationAngularSpeed / 60;
  }

  const guidance = getDockingGuidance(ship, station);
  assert.notEqual(computer.phase, "ABORTED", "tracking a rotating port must not lose the docking envelope");
  assert.ok(guidance.angularError <= 4, `ship should track station rotation; angular error was ${guidance.angularError.toFixed(2)}°`);
  assert.ok(Math.abs(guidance.lateral) < 15, `ship should remain near the rotating port centre; offset was ${guidance.lateral.toFixed(2)}`);
});


test("docking computer commands a higher cruise speed when farther from the dock", () => {
  function getCruiseThrust(distance) {
    const station = createStation();
    const { ship } = createShipAtPort(station, distance);
    const guidance = getDockingGuidance(ship, station);
    ship.orientation.copy(guidance.approachOrientation);
    ship.velocity.set(0, 0, 0);
    const computer = createDockingComputerState({ equipped: true, failureProbability: 0 });
    computer.engaged = true;
    computer.phase = "APPROACHING";
    return updateDockingComputer(computer, ship, station, { status: "approach" }).thrust;
  }

  const nearDockThrust = getCruiseThrust(150);
  const farDockThrust = getCruiseThrust(500);
  assert.ok(farDockThrust > nearDockThrust, "cruise thrust should increase with distance from the dock");
  assert.ok(farDockThrust > 0, "the distant approach should accelerate toward its higher cruise speed");
});