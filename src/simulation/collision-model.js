const finiteVector = value => value && Number.isFinite(value.x) &&
  Number.isFinite(value.y) && Number.isFinite(value.z);

export function getSweptSphereCollision(start, end, body, shipRadius = 12, dt = 0) {
  if (!finiteVector(start) || !finiteVector(end) || !finiteVector(body?.position) ||
      !Number.isFinite(body.radius) || body.radius <= 0 ||
      !Number.isFinite(shipRadius) || shipRadius < 0 || shipRadius > 1000 ||
      !Number.isFinite(dt) || dt < 0 || dt > 1) return null;
  const velocity = finiteVector(body.velocity) ? body.velocity : { x: 0, y: 0, z: 0 };
  const bodyStart = {
    x: body.position.x - velocity.x * dt,
    y: body.position.y - velocity.y * dt,
    z: body.position.z - velocity.z * dt
  };
  // Work in the moving body's frame so a fast asteroid or ship cannot pass
  // through the player's swept path between fixed simulation steps.
  const relativeStart = { x: start.x - bodyStart.x, y: start.y - bodyStart.y, z: start.z - bodyStart.z };
  const relativeEnd = { x: end.x - body.position.x, y: end.y - body.position.y, z: end.z - body.position.z };
  const dx = relativeEnd.x - relativeStart.x;
  const dy = relativeEnd.y - relativeStart.y;
  const dz = relativeEnd.z - relativeStart.z;
  const lengthSquared = dx * dx + dy * dy + dz * dz;
  const t = lengthSquared > 0
    ? Math.max(0, Math.min(1, -(relativeStart.x * dx + relativeStart.y * dy + relativeStart.z * dz) / lengthSquared))
    : 0;
  const separation = Math.hypot(relativeStart.x + dx * t, relativeStart.y + dy * t, relativeStart.z + dz * t);
  const point = { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t, z: start.z + (end.z - start.z) * t };
  const combinedRadius = body.radius + shipRadius;
  if (!Number.isFinite(separation) || separation > combinedRadius) return null;
  return { fraction: t, separation, penetration: combinedRadius - separation, point };
}

export function collisionImpactDamage(relativeSpeed, options = {}) {
  if (!Number.isFinite(relativeSpeed) || relativeSpeed < 0) return 0;
  const source = options && typeof options === "object" ? options : {};
  const threshold = Number.isFinite(source.threshold) ? Math.max(0, Math.min(1000, source.threshold)) : 0;
  const scale = Number.isFinite(source.scale) ? Math.max(0, Math.min(10, source.scale)) : 0.8;
  const maximum = Number.isFinite(source.maximum) ? Math.max(0, Math.min(10000, source.maximum)) : 60;
  return relativeSpeed <= threshold ? 0 : Math.min(maximum, (relativeSpeed - threshold) * scale);
}
