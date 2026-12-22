import { createShipDefence } from "./ship-defence.js";
import { createWeaponState, stepWeapon } from "./weapon-model.js";

export const NPC_ROLES = Object.freeze(["cargo", "police", "pirate"]);
// Collision-envelope radius in simulation units; the flight state has no hull-radius field yet.
export const PLAYER_COLLISION_RADIUS = 28;

const finiteVector = vector => vector && Number.isFinite(vector.x) && Number.isFinite(vector.y) && Number.isFinite(vector.z);
const length = vector => Math.hypot(vector.x, vector.y, vector.z);
const normalise = vector => { const size = length(vector) || 1; return { x: vector.x / size, y: vector.y / size, z: vector.z / size }; };
const separation = (a, b) => length({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const PLAYER_AVOIDANCE = Object.freeze({
  predictionHorizon: 8,
  separationMargin: 36,
  recoveryMultiplier: 1.45,
  lateralBias: 1.2
});

function stableAvoidanceSide(id) {
  let hash = 0;
  for (const character of String(id)) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return hash & 1 ? 1 : -1;
}

/**
 * Predicts whether an NPC and the player are on a collision course.
 * Returns a stable evasive direction when avoidance is required.
 */
export function calculatePlayerAvoidance(npc, playerPosition, playerVelocity, playerRadius = PLAYER_COLLISION_RADIUS) {
  if (!npc || !finiteVector(npc.position) || !finiteVector(npc.velocity) ||
      !finiteVector(playerPosition) || !finiteVector(playerVelocity)) {
    return { active: false, direction: null, timeToClosestApproach: 0, closestDistance: Infinity, safeDistance: 0 };
  }

  const relativePosition = {
    x: playerPosition.x - npc.position.x,
    y: playerPosition.y - npc.position.y,
    z: playerPosition.z - npc.position.z
  };
  const relativeVelocity = {
    x: playerVelocity.x - npc.velocity.x,
    y: playerVelocity.y - npc.velocity.y,
    z: playerVelocity.z - npc.velocity.z
  };
  const speedSquared = relativeVelocity.x ** 2 + relativeVelocity.y ** 2 + relativeVelocity.z ** 2;
  const timeToClosestApproach = speedSquared > 1e-6
    ? clamp(-(relativePosition.x * relativeVelocity.x + relativePosition.y * relativeVelocity.y + relativePosition.z * relativeVelocity.z) / speedSquared, 0, PLAYER_AVOIDANCE.predictionHorizon)
    : 0;
  const closestOffset = {
    x: relativePosition.x + relativeVelocity.x * timeToClosestApproach,
    y: relativePosition.y + relativeVelocity.y * timeToClosestApproach,
    z: relativePosition.z + relativeVelocity.z * timeToClosestApproach
  };
  const closestDistance = length(closestOffset);
  const currentDistance = length(relativePosition);
  const safeDistance = Math.max(0, Number.isFinite(npc.collisionRadius) ? npc.collisionRadius : 24) +
    (Number.isFinite(playerRadius) ? Math.max(0, playerRadius) : 28) + PLAYER_AVOIDANCE.separationMargin;
  const previous = npc.playerAvoidance;

  if (previous?.active && currentDistance > safeDistance * PLAYER_AVOIDANCE.recoveryMultiplier &&
      (timeToClosestApproach <= 0.02 || closestDistance > safeDistance * PLAYER_AVOIDANCE.recoveryMultiplier)) {
    return { active: false, direction: null, timeToClosestApproach, closestDistance, safeDistance };
  }

  const predictedThreat = timeToClosestApproach > 0.02 &&
    timeToClosestApproach <= PLAYER_AVOIDANCE.predictionHorizon && closestDistance < safeDistance;
  if (!previous?.active && currentDistance >= safeDistance && !predictedThreat) {
    return { active: false, direction: null, timeToClosestApproach, closestDistance, safeDistance };
  }

  if (previous?.active && finiteVector(previous.direction)) {
    return { active: true, direction: previous.direction, timeToClosestApproach, closestDistance, safeDistance };
  }

  // Move away from the predicted player position, with a deterministic lateral
  // component so head-on encounters do not merely turn into reverse-flight.
  let lateral = {
    x: relativeVelocity.y,
    y: -relativeVelocity.x,
    z: 0
  };
  if (length(lateral) < 1e-5) {
    lateral = { x: 0, y: relativeVelocity.z, z: -relativeVelocity.y };
  }
  if (length(lateral) < 1e-5) lateral = { x: 0, y: 1, z: 0 };
  lateral = normalise(lateral);
  const side = stableAvoidanceSide(npc.id);
  const away = {
    x: -closestOffset.x + lateral.x * safeDistance * PLAYER_AVOIDANCE.lateralBias * side,
    y: -closestOffset.y + lateral.y * safeDistance * PLAYER_AVOIDANCE.lateralBias * side,
    z: -closestOffset.z + lateral.z * safeDistance * PLAYER_AVOIDANCE.lateralBias * side
  };
  return { active: true, direction: normalise(away), timeToClosestApproach, closestDistance, safeDistance };
}

export function createNpc(options = {}) {
  const source = options && typeof options === "object" ? options : {};
  const { id, role = "cargo", position, velocity, shield = 100, hull = 100, mining = false, maxSpeed, turnRate } = source;
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(id)) throw new TypeError("NPC ID is invalid");
  if (!NPC_ROLES.includes(role)) throw new RangeError("NPC role is invalid");
  const vector = value => value && [value.x, value.y, value.z].every(Number.isFinite)
    ? { x: value.x, y: value.y, z: value.z } : { x: 0, y: 0, z: 0 };
  return {
    id, kind: "npc", role, mining: Boolean(mining),
    position: vector(position), velocity: vector(velocity),
    collisionRadius: Number.isFinite(source.collisionRadius) ? clamp(source.collisionRadius, 8, 80) : 24,
    defence: createShipDefence({ shield, hull }),
    weapon: createWeaponState({
      damage: role === "police" ? 6 : role === "pirate" ? 8 : 0,
      shotsPerSecond: role === "police" ? 0.8 : 1,
      heatPerShot: 15, coolingPerSecond: 12, maxHeat: 100, rearmHeat: 55, range: 900
    }),
    maxSpeed: Number.isFinite(maxSpeed) ? Math.max(25, Math.min(160, maxSpeed)) : (role === "pirate" ? 52 : role === "police" ? 45 : mining ? 28 : 34),
    turnRate: Number.isFinite(turnRate) ? Math.max(0.1, Math.min(3, turnRate)) : (role === "pirate" ? 0.85 : role === "police" ? 0.7 : mining ? 0.42 : 0.5),
    state: "CRUISE", targetId: null, fleeTimer: 0, playerAvoidance: { active: false, direction: null },
    detection: "unknown", playerDetection: "unknown", asteroidScannerRange: mining ? 5200 : 0, asteroidContacts: [], criminality: 0
  };
}

export function stepNpc(npc, dt, options = {}) {
  const source = options && typeof options === "object" ? options : {};
  const { playerPosition, nearby = [] } = source;
  const playerVelocity = finiteVector(source.playerVelocity) ? source.playerVelocity : { x: 0, y: 0, z: 0 };
  const playerRadius = Number.isFinite(source.playerRadius) ? Math.max(0, source.playerRadius) : PLAYER_COLLISION_RADIUS;
  let playerCriminality = source.playerCriminality;
  if (!npc || !npc.defence || npc.defence.destroyed || !npc.weapon ||
      !finiteVector(npc.position) || !finiteVector(npc.velocity) || !finiteVector(playerPosition) ||
      !Array.isArray(nearby) || !Number.isFinite(dt) || dt <= 0 || dt > 0.1 ||
      !Number.isFinite(npc.defence.hull) || !Number.isFinite(npc.defence.shield) ||
      !Number.isFinite(npc.maxSpeed) || !Number.isFinite(npc.turnRate)) return [];
  const events = [];
  playerCriminality = Number.isFinite(playerCriminality) ? Math.max(0, Math.min(100, playerCriminality)) : 0;
  npc.maxSpeed = Math.max(25, Math.min(160, npc.maxSpeed));
  npc.turnRate = Math.max(0.1, Math.min(3, npc.turnRate));
  const playerDistance = separation(playerPosition, npc.position);
  const cargo = nearby.filter(actor => actor && actor.kind === "npc" && actor.role === "cargo" && actor.id !== npc.id &&
    actor.defence && !actor.defence.destroyed && finiteVector(actor.position));
  const pirates = nearby.filter(actor => actor && actor.kind === "npc" && actor.role === "pirate" && actor.id !== npc.id &&
    actor.defence && !actor.defence.destroyed && finiteVector(actor.position));
  const nearest = actors => actors.map(actor => ({ actor, distance: separation(actor.position, npc.position) }))
    .sort((a, b) => a.distance - b.distance)[0] ?? null;
  const nearestCargo = nearest(cargo);
  const nearestPirate = nearest(pirates);

  let targetPosition = null;
  if ((npc.defence.hull < npc.defence.maxHull * 0.3 || (npc.defence.shield < npc.defence.maxShield * 0.15 && npc.defence.hull < npc.defence.maxHull * 0.5)) && npc.role !== "police") {
    npc.state = "FLEE";
    npc.targetId = null;
    npc.fleeTimer = Math.min(8, npc.fleeTimer + dt);
    targetPosition = npc.role === "cargo" && nearestPirate ? nearestPirate.actor.position : playerPosition;
  } else if (npc.role === "cargo" && nearestPirate && nearestPirate.distance < 1100) {
    npc.state = "FLEE";
    npc.targetId = nearestPirate.actor.id;
    targetPosition = nearestPirate.actor.position;
  } else if (npc.role === "pirate" && nearestCargo) {
    npc.state = nearestCargo.distance < 900 ? "ATTACK" : "PURSUE";
    npc.targetId = nearestCargo.actor.id;
    targetPosition = nearestCargo.actor.position;
  } else if (npc.role === "pirate" && playerDistance < 1200) {
    npc.state = playerDistance < 900 ? "ATTACK" : "PURSUE";
    npc.targetId = "player";
    targetPosition = playerPosition;
  } else if (npc.role === "police" && playerCriminality >= 30 && playerDistance < 3200 && npc.detection !== "unknown") {
    npc.state = playerDistance < 900 ? "ATTACK" : "PURSUE";
    npc.targetId = "player";
    targetPosition = playerPosition;
  } else if (npc.role === "police" && nearestPirate && nearestPirate.distance < 2200) {
    npc.state = nearestPirate.distance < 900 ? "ATTACK" : "PURSUE";
    npc.targetId = nearestPirate.actor.id;
    targetPosition = nearestPirate.actor.position;
  } else {
    npc.state = "CRUISE";
    npc.targetId = null;
  }

  let desired = { x: npc.velocity.x, y: npc.velocity.y, z: npc.velocity.z };
  if (targetPosition) {
    const toward = normalise({ x: targetPosition.x - npc.position.x, y: targetPosition.y - npc.position.y, z: targetPosition.z - npc.position.z });
    desired = npc.state === "FLEE" ? { x: -toward.x, y: -toward.y, z: -toward.z } : toward;
  } else if (length(desired) < 0.01) {
    desired = normalise({ x: 0.25, y: 0.03, z: -1 });
  }

  const avoidance = calculatePlayerAvoidance(npc, playerPosition, playerVelocity, playerRadius);
  npc.playerAvoidance = { active: avoidance.active, direction: avoidance.active ? avoidance.direction : null };
  if (avoidance.active) desired = avoidance.direction;

  const speed = npc.maxSpeed;
  const turn = Math.min(1, dt * npc.turnRate);
  npc.velocity.x += (desired.x * speed - npc.velocity.x) * turn;
  npc.velocity.y += (desired.y * speed - npc.velocity.y) * turn;
  npc.velocity.z += (desired.z * speed - npc.velocity.z) * turn;
  npc.position.x += npc.velocity.x * dt;
  npc.position.y += npc.velocity.y * dt;
  npc.position.z += npc.velocity.z * dt;

  const weaponShot = stepWeapon(npc.weapon, dt, npc.state === "ATTACK" && Boolean(targetPosition));
  if (weaponShot.fired && weaponShot.damage > 0) {
    events.push({ type: "attack", attackerId: npc.id, targetId: npc.targetId, damage: weaponShot.damage });
  }
  return events;
}
