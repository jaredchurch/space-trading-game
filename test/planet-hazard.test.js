import test from "node:test";
import assert from "node:assert/strict";
import {
  PLANET_HAZARD_CONFIG,
  getPlanetProximity,
  intersectsPlanetSweep
} from "../src/simulation/planet-hazard.js";

const planet = {
  id: "test-planet",
  name: "Test Planet",
  position: { x: 0, y: 0, z: 0 },
  radius: 100
};

test("planet proximity warning starts before the ship reaches the surface", () => {
  const proximity = getPlanetProximity(
    { x: 0, y: 0, z: 300 },
    { x: 0, y: 0, z: -10 },
    planet
  );
  assert.equal(proximity.warning, true);
  assert.equal(proximity.collisionCourse, true);
  assert.ok(Math.abs(proximity.clearance - 200) < 1e-9);
  assert.ok(Math.abs(proximity.impactEta - 18.8) < 1e-9);
});

test("planet warning identifies a close pass that is not on a collision course", () => {
  const proximity = getPlanetProximity(
    { x: 0, y: 0, z: 300 },
    { x: 10, y: 0, z: 0 },
    planet
  );
  assert.equal(proximity.warning, true);
  assert.equal(proximity.collisionCourse, false);
  assert.equal(proximity.impactEta, null);
});

test("planet proximity is quiet outside the warning clearance", () => {
  const proximity = getPlanetProximity(
    { x: 0, y: 0, z: 2500 },
    { x: 0, y: 0, z: 10 },
    planet
  );
  assert.equal(proximity.warning, false);
  assert.equal(proximity.collisionCourse, false);
  assert.equal(proximity.impactEta, null);
});

test("swept collision detects a fast flight through a planet", () => {
  assert.equal(
    intersectsPlanetSweep(
      { x: 0, y: 0, z: 500 },
      { x: 0, y: 0, z: -500 },
      planet
    ),
    true
  );
});

test("swept collision rejects a trajectory that clears the planet", () => {
  assert.equal(
    intersectsPlanetSweep(
      { x: 120, y: 0, z: 500 },
      { x: 120, y: 0, z: -500 },
      planet
    ),
    false
  );
});

test("a ship already inside the planet collision envelope is destroyed on contact", () => {
  assert.equal(
    intersectsPlanetSweep(
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: 0 },
      planet
    ),
    true
  );
});

test("planet hazard helpers reject malformed geometry safely", () => {
  assert.equal(PLANET_HAZARD_CONFIG.shipCollisionRadius, 12);
  assert.equal(getPlanetProximity({ x: NaN, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, planet).warning, false);
  assert.equal(intersectsPlanetSweep({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, null), false);
});
