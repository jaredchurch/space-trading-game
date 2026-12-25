function finiteVector(vector) {
  return vector && Number.isFinite(vector.x) && Number.isFinite(vector.y) && Number.isFinite(vector.z);
}

function normalise(vector) {
  const length = Math.hypot(vector.x, vector.y, vector.z);
  return length > 1e-9 ? { x: vector.x / length, y: vector.y / length, z: vector.z / length } : null;
}

export function findForwardTarget(origin, forward, actors, options = {}) {
  const source = options && typeof options === "object" ? options : {};
  const range = source.range ?? 1200;
  const toleranceDegrees = source.toleranceDegrees ?? 3;
  if (!finiteVector(origin) || !finiteVector(forward) || !Array.isArray(actors) ||
      !Number.isFinite(range) || range <= 0 || range > 10000 || !Number.isFinite(toleranceDegrees) ||
      toleranceDegrees < 0 || toleranceDegrees > 45) return null;
  const direction = normalise(forward);
  if (!direction) return null;
  const minimumDot = Math.cos(toleranceDegrees * Math.PI / 180);
  let best = null;
  for (const actor of actors) {
    if (!actor || actor.defence?.destroyed || !finiteVector(actor.position)) continue;
    const dx = actor.position.x - origin.x;
    const dy = actor.position.y - origin.y;
    const dz = actor.position.z - origin.z;
    const distance = Math.hypot(dx, dy, dz);
    if (!Number.isFinite(distance) || distance <= 0 || distance > range) continue;
    const dot = (dx * direction.x + dy * direction.y + dz * direction.z) / distance;
    if (dot < minimumDot) continue;
    if (!best || distance < best.distance) best = { actor, distance, dot };
  }
  return best;
}

export function assistedDirection(origin, forward, target, strength = 0.18) {
  if (!finiteVector(forward)) return { x: 0, y: 0, z: -1 };
  const base = normalise(forward);
  if (!base || !finiteVector(origin) || !target?.actor || !finiteVector(target.actor.position) || !Number.isFinite(strength)) return base ?? { x: 0, y: 0, z: -1 };
  const safeStrength = Math.max(0, Math.min(1, strength));
  const aim = normalise({
    x: target.actor.position.x - origin.x,
    y: target.actor.position.y - origin.y,
    z: target.actor.position.z - origin.z
  });
  if (!aim) return base;
  return normalise({
    x: base.x + (aim.x - base.x) * safeStrength,
    y: base.y + (aim.y - base.y) * safeStrength,
    z: base.z + (aim.z - base.z) * safeStrength
  }) ?? base;
}

export function findRayHit(origin, direction, actors, options = {}) {
  const source = options && typeof options === "object" ? options : {};
  const range = source.range ?? 1800;
  if (!finiteVector(origin) || !finiteVector(direction) || !Array.isArray(actors) || !Number.isFinite(range) || range <= 0 || range > 10000) return null;
  const ray = normalise(direction);
  if (!ray) return null;
  let best = null;
  for (const actor of actors) {
    if (!actor || actor.defence?.destroyed || !finiteVector(actor.position)) continue;
    const offset = {
      x: actor.position.x - origin.x,
      y: actor.position.y - origin.y,
      z: actor.position.z - origin.z
    };
    const along = offset.x * ray.x + offset.y * ray.y + offset.z * ray.z;
    if (along <= 0 || along > range) continue;
    const perpendicularSquared = Math.max(0,
      offset.x * offset.x + offset.y * offset.y + offset.z * offset.z - along * along);
    const radius = Number.isFinite(actor.radius) ? Math.max(1, Math.min(1000, actor.radius)) : 18;
    if (perpendicularSquared > radius * radius) continue;
    if (!best || along < best.distance) best = { actor, distance: along };
  }
  return best;
}
