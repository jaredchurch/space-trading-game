import { createShipDefence } from "./ship-defence.js";
import { createWeaponState, stepWeapon } from "./weapon-model.js";

export const NPC_ROLES = Object.freeze(["cargo", "police", "pirate"]);
export const PLAYER_COLLISION_RADIUS = 28;

const finiteVector = vector => vector && Number.isFinite(vector.x) && Number.isFinite(vector.y) && Number.isFinite(vector.z);
const length = vector => Math.hypot(vector.x, vector.y, vector.z);
const normalise = vector => { const size = length(vector) || 1; return { x: vector.x / size, y: vector.y / size, z: vector.z / size }; };
const separation = (a, b) => length({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const PLAYER_AVOIDANCE = Object.freeze({ predictionHorizon: 8, separationMargin: 36, recoveryMultiplier: 1.45, lateralBias: 1.2 });

function stableAvoidanceSide(id) {
  let hash = 0;
  for (const character of String(id)) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return hash & 1 ? 1 : -1;
}

export function calculatePlayerAvoidance(npc, playerPosition, playerVelocity, playerRadius = PLAYER_COLLISION_RADIUS) {
  if (!npc || !finiteVector(npc.position) || !finiteVector(npc.velocity) ||
      !finiteVector(playerPosition) || !finiteVector(playerVelocity)) {
    return { active: false, direction: null, timeToClosestApproach: 0, closestDistance: Infinity, safeDistance: 0 };
  }
  const relativePosition = { x: playerPosition.x - npc.position.x, y: playerPosition.y - npc.position.y, z: playerPosition.z - npc.position.z };
  const relativeVelocity = { x: playerVelocity.x - npc.velocity.x, y: playerVelocity.y - npc.velocity.y, z: playerVelocity.z - npc.velocity.z };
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
  const predictedThreat = timeToClosestApproach > 0.02 && timeToClosestApproach <= PLAYER_AVOIDANCE.predictionHorizon && closestDistance < safeDistance;
  if (!previous?.active && currentDistance >= safeDistance && !predictedThreat) {
    return { active: false, direction: null, timeToClosestApproach, closestDistance, safeDistance };
  }
  if (previous?.active && finiteVector(previous.direction)) {
    return { active: true, direction: previous.direction, timeToClosestApproach, closestDistance, safeDistance };
  }
  let lateral = { x: relativeVelocity.y, y: -relativeVelocity.x, z: 0 };
  if (length(lateral) < 1e-5) lateral = { x: 0, y: relativeVelocity.z, z: -relativeVelocity.y };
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

function vector(value) {
  return finiteVector(value) ? { x: value.x, y: value.y, z: value.z } : { x: 0, y: 0, z: 0 };
}
function steer(npc, desired, dt, speedMultiplier = 1, turnMultiplier = 1) {
  const direction = normalise(desired);
  const turn = Math.min(1, dt * npc.turnRate * turnMultiplier);
  const targetSpeed = Math.min(160, npc.maxSpeed * speedMultiplier);
  npc.velocity.x += (direction.x * targetSpeed - npc.velocity.x) * turn;
  npc.velocity.y += (direction.y * targetSpeed - npc.velocity.y) * turn;
  npc.velocity.z += (direction.z * targetSpeed - npc.velocity.z) * turn;
  npc.position.x += npc.velocity.x * dt;
  npc.position.y += npc.velocity.y * dt;
  npc.position.z += npc.velocity.z * dt;
}

function cargoEvasionDirection(npc, attackerPosition, dt) {
  const away = moveAway(npc.position, attackerPosition);
  npc.evasionTimer = Math.max(0, (npc.evasionTimer || 0) - dt);
  if (npc.evasionTimer <= 0) {
    npc.evasionSide = npc.evasionSide === 1 ? -1 : 1;
    npc.evasionTimer = 1.15;
  }
  let lateral = { x: away.z, y: 0, z: -away.x };
  if (length(lateral) < 1e-5) lateral = { x: 0, y: away.z, z: -away.y };
  if (length(lateral) < 1e-5) lateral = { x: 1, y: 0, z: 0 };
  lateral = normalise(lateral);
  const side = npc.evasionSide || stableAvoidanceSide(npc.id);
  return normalise({
    x: away.x * 0.8 + lateral.x * side * 0.9,
    y: away.y * 0.8 + lateral.y * side * 0.9,
    z: away.z * 0.8 + lateral.z * side * 0.9
  });
}
function moveAway(from, to) {
  return normalise({ x: from.x - to.x, y: from.y - to.y, z: from.z - to.z });
}

export function createNpc(options = {}) {
  const source = options && typeof options === "object" ? options : {};
  const { id, role = "cargo", position, velocity, shield = 100, hull = 100, mining = false, maxSpeed, turnRate } = source;
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(id)) throw new TypeError("NPC ID is invalid");
  if (!NPC_ROLES.includes(role)) throw new RangeError("NPC role is invalid");
  const speedDefaults = { cargo: mining ? 28 : 34, police: 45, pirate: 52 };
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
    maxSpeed: Number.isFinite(maxSpeed) ? clamp(maxSpeed, 25, 160) : speedDefaults[role],
    turnRate: Number.isFinite(turnRate) ? clamp(turnRate, 0.1, 3) : (role === "pirate" ? 0.85 : role === "police" ? 0.7 : mining ? 0.42 : 0.5),
    state: source.state ?? (role === "police" ? "PATROL" : "CRUISE"),
    objective: source.objective ?? (role === "cargo" ? "TRADE" : role === "police" ? "PATROL" : "HUNT"),
    targetId: null, fleeTimer: 0, escapeTimer: 0, lootTimer: 0, threatTimer: 0,
    originStationId: source.originStationId ?? null,
    destinationStationId: source.destinationStationId ?? null,
    routeStart: finiteVector(source.routeStart) ? vector(source.routeStart) : null,
    routeEnd: finiteVector(source.routeEnd) ? vector(source.routeEnd) : null,
    routeProgress: 0,
    patrolWaypoints: Array.isArray(source.patrolWaypoints) ? source.patrolWaypoints.map(vector) : [],
    patrolIndex: 0, dockRadius: Number.isFinite(source.dockRadius) ? clamp(source.dockRadius, 40, 300) : 110,
    cargoUnits: role === "cargo" ? (Number.isFinite(source.cargoUnits) ? clamp(source.cargoUnits, 0, 1000) : 50) : 0,
    stolenCargo: 0, disabled: false, disabledTimer: 0, looted: false,
    playerThreatTimer: 0, lastAttackerId: null,
    evasionTimer: 0, evasionSide: stableAvoidanceSide(id) ? 1 : -1,
    playerAvoidance: { active: false, direction: null },
    detection: "unknown", playerDetection: "unknown",
    asteroidScannerRange: mining ? 5200 : 0, asteroidContacts: [], criminality: 0
  };
}

export function stepNpc(npc, dt, options = {}) {
  const source = options && typeof options === "object" ? options : {};
  const { playerPosition, nearby = [] } = source;
  const playerVelocity = finiteVector(source.playerVelocity) ? source.playerVelocity : { x: 0, y: 0, z: 0 };
  const playerRadius = Number.isFinite(source.playerRadius) ? Math.max(0, source.playerRadius) : PLAYER_COLLISION_RADIUS;
  const playerCriminality = Number.isFinite(source.playerCriminality) ? clamp(source.playerCriminality, 0, 100) : 0;
  if (!npc || !npc.defence || npc.defence.destroyed || !npc.weapon ||
      !finiteVector(npc.position) || !finiteVector(npc.velocity) || !finiteVector(playerPosition) ||
      !Array.isArray(nearby) || !Number.isFinite(dt) || dt <= 0 || dt > 0.1 ||
      !Number.isFinite(npc.defence.hull) || !Number.isFinite(npc.defence.shield) ||
      !Number.isFinite(npc.maxSpeed) || !Number.isFinite(npc.turnRate)) return [];
  const events = [];
  npc.maxSpeed = clamp(npc.maxSpeed, 25, 160);
  npc.turnRate = clamp(npc.turnRate, 0.1, 3);
  const playerDistance = separation(playerPosition, npc.position);
  const actors = nearby.filter(actor => actor && actor.kind === "npc" && actor.id !== npc.id &&
    actor.defence && !actor.defence.destroyed && finiteVector(actor.position));
  const nearest = (items, predicate = () => true) => items
    .filter(predicate)
    .map(actor => ({ actor, distance: separation(actor.position, npc.position) }))
    .sort((a, b) => a.distance - b.distance)[0] ?? null;
  const nearestCargo = nearest(actors, actor => actor.role === "cargo" && !actor.disabled);
  const nearestDisabledCargo = nearest(actors, actor => actor.role === "cargo" && actor.disabled && !actor.looted);
  const nearestPirate = nearest(actors, actor => actor.role === "pirate");
  const nearestActivePirate = nearest(actors, actor => actor.role === "pirate" &&
    ["ATTACK", "LOOT", "PURSUE"].includes(actor.state));
  const nearestRespondingPolice = nearest(actors, actor => actor.role === "police" &&
    ["ATTACK", "PURSUE"].includes(actor.state) && actor.targetId === npc.id);
  const nearestThreateningPirate = nearest(actors, actor => actor.role === "pirate" &&
    ["ATTACK", "LOOT", "PURSUE"].includes(actor.state) && actor.targetId === npc.id);
  let targetPosition = null;
  let shouldFire = false;

  if (npc.role === "cargo") {
    npc.playerThreatTimer = Math.max(0, (npc.playerThreatTimer || 0) - dt);
    npc.threatTimer = Math.max(0, (npc.threatTimer || 0) - dt);
    const recentAttacker = npc.lastAttackerId === "player"
      ? { position: playerPosition }
      : actors.find(actor => actor.id === npc.lastAttackerId) ?? null;
    if (npc.disabled || npc.defence.hull <= npc.defence.maxHull * 0.2) {
      npc.disabled = true;
      npc.disabledTimer = Math.max(0, npc.disabledTimer || 0) + dt;
      npc.state = npc.disabledTimer >= 45 ? "ABANDONED" : "DISABLED";
      npc.objective = "DISABLED";
      npc.velocity = { x: 0, y: 0, z: 0 };
      npc.targetId = null;
      if (npc.state === "ABANDONED") events.push({ type: "abandoned", actorId: npc.id });
    } else if (npc.threatTimer > 0 && recentAttacker) {
      npc.state = "FLEE";
      npc.objective = "EVADE_ATTACKER";
      npc.targetId = npc.lastAttackerId;
      targetPosition = cargoEvasionDirection(npc, recentAttacker.position, dt);
    } else if (nearestThreateningPirate && nearestThreateningPirate.distance < 1500) {
      npc.state = "FLEE";
      npc.objective = "ESCAPE";
      npc.targetId = nearestThreateningPirate.actor.id;
      targetPosition = cargoEvasionDirection(npc, nearestThreateningPirate.actor.position, dt);
    } else if (npc.playerThreatTimer > 0 && playerDistance < 1800) {
      npc.state = "FLEE";
      npc.objective = "ESCAPE_PLAYER";
      npc.targetId = "player";
      targetPosition = cargoEvasionDirection(npc, playerPosition, dt);
    } else if (finiteVector(npc.routeEnd) && separation(npc.position, npc.routeEnd) <= npc.dockRadius) {
      npc.state = "DOCKED";
      npc.objective = "COMPLETE";
      npc.velocity = { x: 0, y: 0, z: 0 };
      events.push({ type: "docked", actorId: npc.id, stationId: npc.destinationStationId });
    } else if (finiteVector(npc.routeEnd)) {
      npc.state = "CRUISE";
      npc.objective = "TRADE";
      npc.targetId = null;
      if (finiteVector(npc.routeStart)) {
        const routeLength = separation(npc.routeStart, npc.routeEnd);
        npc.routeProgress = routeLength > 0 ? clamp(1 - separation(npc.position, npc.routeEnd) / routeLength, 0, 1) : 1;
      }
      targetPosition = npc.routeEnd;
    }
  } else if (npc.role === "police") {
    if (playerCriminality >= 30 && playerDistance < 3200 && npc.detection === "identified") {
      npc.state = playerDistance <= 900 ? "ATTACK" : "PURSUE";
      npc.objective = "APPREHEND";
      npc.targetId = "player";
      targetPosition = playerPosition;
      shouldFire = playerDistance <= npc.weapon.range;
    } else if (nearestActivePirate && nearestActivePirate.distance <= 1400 &&
        ["ATTACK", "LOOT"].includes(nearestActivePirate.actor.state) &&
        nearestActivePirate.actor.targetId !== "player") {
      npc.state = nearestActivePirate.distance <= npc.weapon.range ? "ATTACK" : "PURSUE";
      npc.objective = "INTERCEPT";
      npc.targetId = nearestActivePirate.actor.id;
      targetPosition = nearestActivePirate.actor.position;
      shouldFire = nearestActivePirate.distance <= npc.weapon.range;
    } else {
      npc.state = "PATROL";
      npc.objective = "PATROL";
      npc.targetId = null;
      if (npc.patrolWaypoints.length) {
        const waypoint = npc.patrolWaypoints[npc.patrolIndex % npc.patrolWaypoints.length];
        if (separation(npc.position, waypoint) < 180) npc.patrolIndex = (npc.patrolIndex + 1) % npc.patrolWaypoints.length;
        targetPosition = npc.patrolWaypoints[npc.patrolIndex % npc.patrolWaypoints.length];
      } else if (finiteVector(npc.routeEnd)) targetPosition = npc.routeEnd;
    }
  } else if (npc.role === "pirate") {
    if (npc.state === "ESCAPE") {
      npc.escapeTimer = Math.max(0, npc.escapeTimer - dt);
      targetPosition = moveAway(npc.position, playerPosition);
      if (npc.escapeTimer <= 0) {
        npc.state = "ESCAPED";
        events.push({ type: "escaped", actorId: npc.id });
      }
    } else if (nearestRespondingPolice && nearestRespondingPolice.distance <= 1200) {
      npc.state = "ESCAPE";
      npc.objective = "ESCAPE_POLICE";
      npc.escapeTimer = Math.max(npc.escapeTimer, 20);
      npc.targetId = null;
      targetPosition = moveAway(npc.position, nearestRespondingPolice.actor.position);
    } else if (nearestDisabledCargo && nearestDisabledCargo.distance <= 180) {
      const victim = nearestDisabledCargo.actor;
      npc.state = "LOOT";
      npc.objective = "ROB";
      npc.targetId = victim.id;
      npc.velocity = { x: 0, y: 0, z: 0 };
      npc.lootTimer = Math.max(0, npc.lootTimer || 5);
      npc.lootTimer -= dt;
      if (npc.lootTimer <= 0 && !npc.looted) {
        const amount = Math.min(victim.cargoUnits, Math.max(1, Math.floor(victim.cargoUnits * 0.2)));
        victim.cargoUnits = Math.max(0, victim.cargoUnits - amount);
        npc.stolenCargo += amount;
        npc.looted = true;
        npc.state = "ESCAPE";
        npc.objective = "ESCAPE";
        npc.escapeTimer = 25;
        npc.targetId = null;
        events.push({ type: "looted", attackerId: npc.id, targetId: victim.id, amount });
      }
    } else if (nearestCargo && nearestCargo.distance <= 1800) {
      npc.targetId = nearestCargo.actor.id;
      targetPosition = nearestCargo.actor.position;
      npc.state = nearestCargo.distance <= npc.weapon.range ? "ATTACK" : "PURSUE";
      npc.objective = "HUNT_CARGO";
      shouldFire = nearestCargo.distance <= npc.weapon.range;
    } else if (playerDistance <= 1200) {
      npc.targetId = "player";
      targetPosition = playerPosition;
      npc.state = playerDistance <= npc.weapon.range ? "ATTACK" : "PURSUE";
      npc.objective = "HUNT_PLAYER";
      shouldFire = playerDistance <= npc.weapon.range;
    } else {
      npc.state = "PATROL";
      npc.objective = "HUNT";
      npc.targetId = null;
      if (npc.patrolWaypoints.length) {
        const waypoint = npc.patrolWaypoints[npc.patrolIndex % npc.patrolWaypoints.length];
        if (separation(npc.position, waypoint) < 180) npc.patrolIndex = (npc.patrolIndex + 1) % npc.patrolWaypoints.length;
        targetPosition = npc.patrolWaypoints[npc.patrolIndex % npc.patrolWaypoints.length];
      } else if (finiteVector(npc.routeEnd)) targetPosition = npc.routeEnd;
    }
    if (npc.defence.hull <= npc.defence.maxHull * 0.3 && npc.state !== "ESCAPE") {
      npc.state = "ESCAPE";
      npc.objective = "ESCAPE";
      npc.escapeTimer = 20;
      npc.targetId = null;
      targetPosition = moveAway(npc.position, playerPosition);
      shouldFire = false;
    }
  }

  if (npc.state !== "DOCKED" && npc.state !== "DISABLED" && npc.state !== "LOOT") {
    if (!targetPosition) {
      if (length(npc.velocity) < 0.01) targetPosition = { x: 0.25, y: 0.03, z: -1 };
      else targetPosition = npc.velocity;
    }
    const avoidance = calculatePlayerAvoidance(npc, playerPosition, playerVelocity, playerRadius);
    npc.playerAvoidance = { active: avoidance.active, direction: avoidance.active ? avoidance.direction : null };
    if (avoidance.active) {
      targetPosition = npc.role === "cargo" && npc.state === "FLEE"
        ? normalise({
          x: targetPosition.x + avoidance.direction.x * 0.45,
          y: targetPosition.y + avoidance.direction.y * 0.45,
          z: targetPosition.z + avoidance.direction.z * 0.45
        })
        : avoidance.direction;
    }
    steer(npc, targetPosition, dt,
      npc.role === "cargo" && npc.state === "FLEE" ? 1.55 : 1,
      npc.role === "cargo" && npc.state === "FLEE" ? 2.2 : 1);
  } else if (npc.state === "DISABLED" || npc.state === "LOOT") {
    npc.velocity = { x: 0, y: 0, z: 0 };
  }

  const weaponShot = stepWeapon(npc.weapon, dt, shouldFire && npc.state === "ATTACK");
  if (weaponShot.fired && weaponShot.damage > 0 && npc.targetId) {
    events.push({ type: "attack", attackerId: npc.id, targetId: npc.targetId, damage: weaponShot.damage });
  }
  return events;
}
