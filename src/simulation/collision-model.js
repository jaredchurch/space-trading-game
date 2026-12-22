const finiteVector = value => value && Number.isFinite(value.x) &&
  Number.isFinite(value.y) && Number.isFinite(value.z);

export function getSweptSphereCollision(start, end, body, shipRadius = 12) {
  if (!finiteVector(start) || !finiteVector(end) || !finiteVector(body?.position) ||
      !Number.isFinite(body.radius) || body.radius <= 0 ||
      !Number.isFinite(shipRadius) || shipRadius < 0 || shipRadius > 1000) return null;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dz = end.z - start.z;
  const lengthSquared = dx * dx + dy * dy + dz * dz;
  const t = lengthSquared > 0
    ? Math.max(0, Math.min(1, ((body.position.x - start.x) * dx +
      (body.position.y - start.y) * dy + (body.position.z - start.z) * dz) / lengthSquared))
    : 0;
  const point = { x: start.x + dx * t, y: start.y + dy * t, z: start.z + dz * t };
  const separation = Math.hypot(
    body.position.x - point.x, body.position.y - point.y, body.position.z - point.z
  );
  const combinedRadius = body.radius + shipRadius;
  if (!Number.isFinite(separation) || separation > combinedRadius) return null;
  return { fraction: t, separation, penetration: combinedRadius - separation, point };
}

export function collisionImpactDamage(relativeSpeed, options = {}) {
  if (!Number.isFinite(relativeSpeed) || relativeSpeed < 0) return 0;
  const source = options && typeof options === "object" ? options : {};
  const threshold = Number.isFinite(source.threshold) ? Math.max(0, Math.min(1000, source.threshold)) : 8;
  const scale = Number.isFinite(source.scale) ? Math.max(0, Math.min(10, source.scale)) : 0.8;
  const maximum = Number.isFinite(source.maximum) ? Math.max(0, Math.min(10000, source.maximum)) : 60;
  return relativeSpeed <= threshold ? 0 : Math.min(maximum, (relativeSpeed - threshold) * scale);
}
