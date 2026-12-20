import test from "node:test";
import assert from "node:assert/strict";
import { calculatePlayerAvoidance, createNpc, stepNpc, PLAYER_COLLISION_RADIUS } from "../src/simulation/npc-model.js";

const vectorLength = value => Math.hypot(value.x, value.y, value.z);

test("uses a documented player collision envelope when the flight state has no hull radius", () => {\n  assert.equal(PLAYER_COLLISION_RADIUS, 28);\n  const npc = createNpc({ id: "radius", position: { x: -200, y: 0, z: 0 }, velocity: { x: 50, y: 0, z: 0 } });\n  const result = calculatePlayerAvoidance(npc, { x: 200, y: 0, z: 0 }, { x: -50, y: 0, z: 0 });\n  assert.equal(result.safeDistance, npc.collisionRadius + PLAYER_COLLISION_RADIUS + 36);\n});\n\ntest("predicts and evades a head-on collision before contact", () => {
  const npc = createNpc({ id: "head-on", role: "cargo", position: { x: -200, y: 0, z: 0 }, velocity: { x: 50, y: 0, z: 0 } });
  const result = calculatePlayerAvoidance(npc, { x: 200, y: 0, z: 0 }, { x: -50, y: 0, z: 0 });
  assert.equal(result.active, true);
  assert.ok(result.timeToClosestApproach > 3.9 && result.timeToClosestApproach < 4.1);
  assert.ok(vectorLength(result.direction) > 0.99);
  assert.ok(Math.abs(result.direction.y) + Math.abs(result.direction.z) > 0.1, "head-on avoidance must include a lateral manoeuvre");
});

test("detects crossing trajectories using relative velocity", () => {
  const npc = createNpc({ id: "crossing", position: { x: -100, y: -100, z: 0 }, velocity: { x: 30, y: 0, z: 0 } });
  const result = calculatePlayerAvoidance(npc, { x: 0, y: 100, z: 0 }, { x: 0, y: -30, z: 0 });
  assert.equal(result.active, true);
  assert.ok(result.closestDistance < result.safeDistance);
});

test("predicts collision with a stationary player", () => {
  const npc = createNpc({ id: "stationary-player", position: { x: -300, y: 0, z: 0 }, velocity: { x: 50, y: 0, z: 0 } });
  const result = calculatePlayerAvoidance(npc, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
  assert.equal(result.active, true);
  assert.ok(result.timeToClosestApproach > 5.9);
});

test("does not evade a distant non-intersecting trajectory", () => {
  const npc = createNpc({ id: "clear", position: { x: -300, y: 300, z: 0 }, velocity: { x: 50, y: 0, z: 0 } });
  const result = calculatePlayerAvoidance(npc, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
  assert.equal(result.active, false);
});

test("keeps a committed evasive direction until safe separation is restored", () => {
  const npc = createNpc({ id: "hysteresis", position: { x: -200, y: 0, z: 0 }, velocity: { x: 50, y: 0, z: 0 } });
  const first = calculatePlayerAvoidance(npc, { x: 200, y: 0, z: 0 }, { x: -50, y: 0, z: 0 });
  npc.playerAvoidance = { active: true, direction: first.direction };
  const continued = calculatePlayerAvoidance(npc, { x: 20, y: 0, z: 0 }, { x: -50, y: 0, z: 0 });
  assert.equal(continued.active, true);
  assert.deepEqual(continued.direction, first.direction);
  const recovered = calculatePlayerAvoidance(npc, { x: 300, y: 0, z: 0 }, { x: 50, y: 0, z: 0 });
  assert.equal(recovered.active, false);
});

test("pirates continue engaging at range while steering away from collision", () => {
  const npc = createNpc({ id: "pirate-engage", role: "pirate", position: { x: -300, y: 0, z: 0 }, velocity: { x: 50, y: 0, z: 0 } });
  stepNpc(npc, 0.1, { playerPosition: { x: 0, y: 0, z: 0 }, playerVelocity: { x: 0, y: 0, z: 0 }, nearby: [] });
  assert.equal(npc.state, "ATTACK");
  assert.equal(npc.targetId, "player");
  assert.equal(npc.playerAvoidance.active, true);
  assert.ok(Math.abs(npc.velocity.y) + Math.abs(npc.velocity.z) > 0, "pirate must manoeuvre rather than continue a direct ram course");
});

test("police retain their wanted-player engagement state while avoiding collision", () => {
  const npc = createNpc({ id: "police-engage", role: "police", position: { x: -500, y: 0, z: 0 }, velocity: { x: 50, y: 0, z: 0 } });
  npc.detection = "identified";
  stepNpc(npc, 0.1, { playerPosition: { x: 0, y: 0, z: 0 }, playerVelocity: { x: 0, y: 0, z: 0 }, playerCriminality: 50, nearby: [] });
  assert.equal(npc.state, "ATTACK");
  assert.equal(npc.targetId, "player");
  assert.equal(npc.playerAvoidance.active, true);
});

test("near-limit closing speeds trigger early lateral manoeuvring", () => {
  const npc = createNpc({ id: "high-speed", role: "cargo", position: { x: -300, y: 0, z: 0 }, velocity: { x: 160, y: 0, z: 0 }, maxSpeed: 160 });
  let playerPosition = { x: 300, y: 0, z: 0 };
  const playerVelocity = { x: -160, y: 0, z: 0 };
  for (let frame = 0; frame < 5; frame += 1) {
    stepNpc(npc, 0.1, { playerPosition, playerVelocity, nearby: [] });
    playerPosition = { x: playerPosition.x + playerVelocity.x * 0.1, y: 0, z: 0 };
  }
  assert.equal(npc.playerAvoidance.active, true);
  assert.ok(Math.abs(npc.velocity.y) + Math.abs(npc.velocity.z) > 10, "NPC should have started a lateral evasive manoeuvre");
});

test("avoidance disengages through stepNpc after separation and cruise resumes", () => {
  const npc = createNpc({ id: "recovery-step", role: "cargo", position: { x: -200, y: 0, z: 0 }, velocity: { x: 50, y: 0, z: 0 } });
  stepNpc(npc, 0.1, { playerPosition: { x: 200, y: 0, z: 0 }, playerVelocity: { x: -50, y: 0, z: 0 }, nearby: [] });
  assert.equal(npc.playerAvoidance.active, true);
  stepNpc(npc, 0.1, { playerPosition: { x: 2000, y: 0, z: 0 }, playerVelocity: { x: 0, y: 0, z: 0 }, nearby: [] });
  assert.equal(npc.playerAvoidance.active, false);
  assert.equal(npc.state, "CRUISE");
});
