import test from "node:test";
import assert from "node:assert/strict";
import { getSweptSphereCollision, collisionImpactDamage } from "../src/simulation/collision-model.js";

test("swept collision detects asteroids and ships even when a frame crosses their centre", () => {
  const body = { id: "asteroid-1", position: { x: 0, y: 0, z: 0 }, radius: 20 };
  const hit = getSweptSphereCollision({ x: 0, y: 0, z: 100 }, { x: 0, y: 0, z: -100 }, body, 12);
  assert.ok(hit);
  assert.equal(hit.penetration, 32);
});

test("station collision envelope protects the rectangular docking approach", () => {
  const station = { position: { x: 0, y: 0, z: 0 }, radius: 190 };
  assert.equal(getSweptSphereCollision({ x: 0, y: 70, z: 400 }, { x: 0, y: 70, z: 230 }, station, 12), null);
  assert.ok(getSweptSphereCollision({ x: 0, y: 0, z: 400 }, { x: 0, y: 0, z: 160 }, station, 12));
});

test("swept collision rejects misses and malformed object geometry", () => {
  const body = { position: { x: 0, y: 0, z: 0 }, radius: 20 };
  assert.equal(getSweptSphereCollision({ x: 40, y: 0, z: 100 }, { x: 40, y: 0, z: -100 }, body, 12), null);
  assert.equal(getSweptSphereCollision({ x: 0, y: 0, z: 100 }, { x: 0, y: 0, z: -100 }, { ...body, radius: NaN }, 12), null);
  assert.equal(getSweptSphereCollision({ x: NaN, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, body), null);
});

test("moving bodies are tested in relative motion across the simulation step", () => {
  const moving = { position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: -200 }, radius: 10 };
  const hit = getSweptSphereCollision(
    { x: 0, y: 0, z: 100 }, { x: 0, y: 0, z: 100 }, moving, 12, 1
  );
  assert.ok(hit, "a moving ship or asteroid crossing the stationary player must collide");
});

test("collision damage scales with relative impact speed and has a safe threshold", () => {
  assert.equal(collisionImpactDamage(0), 0);
  assert.equal(collisionImpactDamage(1), 0.8);
  assert.equal(collisionImpactDamage(18), 14.4);
  assert.equal(collisionImpactDamage(1000), 60);
  assert.equal(collisionImpactDamage(NaN), 0);
});
