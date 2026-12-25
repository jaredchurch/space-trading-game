import { createShipDefence, applyShipDamage } from "./ship-defence.js";

const finiteVector = value => value && Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z);
const bounded = (value, min, max, fallback) => Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;

export function createAsteroid(options = {}) {
  const source = options && typeof options === "object" ? options : {};
  const { id, position, velocity, radius = 18, durability = 45 } = source;
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(id)) throw new TypeError("Asteroid ID is invalid");
  const safeDurability = bounded(durability, 1, 10000, 45);
  return {
    id, kind: "asteroid",
    position: finiteVector(position) ? { x: position.x, y: position.y, z: position.z } : { x: 0, y: 0, z: 0 },
    velocity: finiteVector(velocity) ? { x: velocity.x, y: velocity.y, z: velocity.z } : { x: 0, y: 0, z: 0 },
    radius: bounded(radius, 4, 120, 18),
    defence: createShipDefence({ maxShield: 1, maxHull: safeDurability, shield: 0, hull: safeDurability })
  };
}

export function stepAsteroid(ast, dt) {
  if (!ast || ast.defence?.destroyed || !finiteVector(ast.position) || !finiteVector(ast.velocity) ||
      !Number.isFinite(dt) || dt <= 0 || dt > 0.1) return;
  ast.position.x += ast.velocity.x * dt;
  ast.position.y += ast.velocity.y * dt;
  ast.position.z += ast.velocity.z * dt;
}

export function damageAsteroid(ast, amount, now = 0) {
  return ast?.defence ? applyShipDamage(ast.defence, amount, now) : { applied: 0, destroyed: false };
}

export function asteroidImpactDamage(relativeSpeed, options = {}) {
  if (!Number.isFinite(relativeSpeed)) return 0;
  const source = options && typeof options === "object" ? options : {};
  const safeThreshold = bounded(source.threshold ?? 12, 0, 1000, 12);
  const safeScale = bounded(source.scale ?? 0.65, 0, 10, 0.65);
  const safeMaximum = bounded(source.maximum ?? 45, 0, 10000, 45);
  if (relativeSpeed <= safeThreshold) return 0;
  return Math.max(0, Math.min(safeMaximum, (relativeSpeed - safeThreshold) * safeScale));
}
