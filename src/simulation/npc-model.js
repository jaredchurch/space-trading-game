import { createShipDefence } from "./ship-defence.js";
import { createWeaponState, stepWeapon } from "./weapon-model.js";

export const NPC_ROLES = Object.freeze(["cargo", "police", "pirate"]);

const finiteVector = vector => vector && Number.isFinite(vector.x) && Number.isFinite(vector.y) && Number.isFinite(vector.z);
const length = vector => Math.hypot(vector.x, vector.y, vector.z);
const normalise = vector => { const size = length(vector) || 1; return { x: vector.x / size, y: vector.y / size, z: vector.z / size }; };
const separation = (a, b) => length({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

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
    defence: createShipDefence({ shield, hull }),
    weapon: createWeaponState({
      damage: role === "police" ? 6 : role === "pirate" ? 8 : 0,
      shotsPerSecond: role === "police" ? 0.8 : 1,
      heatPerShot: 15, coolingPerSecond: 12, maxHeat: 100, rearmHeat: 55, range: 900
    }),
    maxSpeed: Number.isFinite(maxSpeed) ? Math.max(25, Math.min(160, maxSpeed)) : (role === "pirate" ? 85 : role === "police" ? 78 : mining ? 55 : 62),
    turnRate: Number.isFinite(turnRate) ? Math.max(0.1, Math.min(3, turnRate)) : (role === "pirate" ? 1.1 : role === "police" ? 0.95 : 0.8),
    state: "CRUISE", targetId: null, fleeTimer: 0,
    detection: "unknown", playerDetection: "unknown", asteroidScannerRange: mining ? 5200 : 0, asteroidContacts: [], criminality: 0
  };
}

export function stepNpc(npc, dt, options = {}) {
  const source = options && typeof options === "object" ? options : {};
  const { playerPosition, nearby = [] } = source;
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
