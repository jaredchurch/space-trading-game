import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { SYSTEM_OBJECTS, getStationNavigation, isSafeArrivalPosition, selectSafeArrivalPosition } from "../src/navigation/system-world.js";

test("Greenhaven station is registered independently of rendered visibility", () => {
  assert.equal(SYSTEM_OBJECTS.length, 2);
  assert.equal(SYSTEM_OBJECTS[0].id, "greenhaven-station");
  assert.equal(SYSTEM_OBJECTS[0].name, "Greenhaven Station");
  assert.equal(SYSTEM_OBJECTS[0].position.z, -2800);
});

test("scanner reports station ahead and updates range from world positions", () => {
  const ship = new THREE.Vector3(0, 0, 0);
  const orientation = new THREE.Quaternion();
  const station = new THREE.Vector3(0, 0, -2800);
  const first = getStationNavigation(ship, orientation, station);
  assert.equal(first.detected, true);
  assert.equal(first.distance, 2800);
  assert.equal(first.bearingDegrees, 0);
  assert.equal(first.radarY, 1);

  ship.z = -1200;
  const closer = getStationNavigation(ship, orientation, station);
  assert.equal(closer.distance, 1600);
  assert.ok(closer.distance < first.distance);
});

test("scanner bearing changes with ship heading and detects objects behind", () => {
  const ship = new THREE.Vector3();
  const station = new THREE.Vector3(1000, 0, 0);
  const facingForward = getStationNavigation(ship, new THREE.Quaternion(), station);
  assert.equal(facingForward.bearingDegrees, 90);

  const facingAway = getStationNavigation(
    ship,
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI),
    station
  );
  assert.equal(facingAway.detected, true);
  assert.equal(facingAway.distance, 1000);
  assert.equal(Math.abs(facingAway.bearingDegrees), 90);
});

test("both systems register a station and deterministic arrival selection returns open space", () => {
  for (const systemId of ["Greenhaven", "Ironfall"]) {
    const arrival = selectSafeArrivalPosition(systemId);
    assert.ok(arrival);
    const station = SYSTEM_OBJECTS.find(object => object.systemId === systemId);
    assert.ok(Math.hypot(arrival.x - station.position.x, arrival.y - station.position.y, arrival.z - station.position.z) >= 500);
  }
  assert.equal(selectSafeArrivalPosition("Unknown"), null);
});

test("arrival candidates remain within station bounds and outside the docking corridor", () => {
  const station = SYSTEM_OBJECTS.find(object => object.systemId === "Greenhaven");
  const arrival = selectSafeArrivalPosition("Greenhaven");
  const distance = Math.hypot(
    arrival.x - station.position.x,
    arrival.y - station.position.y,
    arrival.z - station.position.z
  );
  assert.ok(distance >= station.arrivalBounds.minDistance);
  assert.ok(distance <= station.arrivalBounds.maxDistance);
  assert.equal(isSafeArrivalPosition(
    { x: 0, y: 70, z: station.position.z + 280 },
    station,
    []
  ), false, "candidate in the docking corridor must be rejected");
});

test("arrival selection rejects candidates inside configured planet or moon exclusions", () => {
  const station = SYSTEM_OBJECTS.find(object => object.systemId === "Greenhaven");
  const candidate = { x: 0, y: 0, z: station.position.z + 2800 };
  const exclusions = [{ position: candidate, radius: 100 }];
  assert.equal(isSafeArrivalPosition(candidate, station, exclusions), false);
  assert.equal(selectSafeArrivalPosition("Greenhaven", {
    offsets: [{ x: 0, y: 0, z: 2800 }],
    exclusions
  }), null);
});

test("arrival selection fails when every candidate is excluded", () => {
  assert.equal(selectSafeArrivalPosition("Ironfall", {
    offsets: [{ x: 0, y: 0, z: 2800 }],
    exclusions: [{ position: { x: 0, y: 0, z: 0 }, radius: 5000 }]
  }), null);
});

test("arrival selection rejects candidates inside station clearance bounds", () => {
  assert.equal(selectSafeArrivalPosition("Greenhaven", {
    offsets: [{ x: 0, y: 0, z: 100 }],
    exclusions: []
  }), null);
});
