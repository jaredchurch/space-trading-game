export const PLANET_HAZARD_CONFIG = Object.freeze({
  warningClearance: 1800,
  shipCollisionRadius: 12
});

function isFinitePoint(point) {
  return point && Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z);
}

function planetCentre(planet) {
  return planet?.position;
}

export function getPlanetProximity(position, velocity, planet) {
  const centre = planetCentre(planet);
  if (!isFinitePoint(position) || !isFinitePoint(velocity) || !isFinitePoint(centre) ||
      !Number.isFinite(planet.radius) || planet.radius <= 0) {
    return {
      distance: Infinity,
      clearance: Infinity,
      warning: false,
      collisionCourse: false,
      impactEta: null
    };
  }

  const ox = position.x - centre.x;
  const oy = position.y - centre.y;
  const oz = position.z - centre.z;
  const distance = Math.hypot(ox, oy, oz);
  const clearance = distance - planet.radius;
  const collisionRadius = planet.radius + PLANET_HAZARD_CONFIG.shipCollisionRadius;
  const a = velocity.x ** 2 + velocity.y ** 2 + velocity.z ** 2;
  const c = ox ** 2 + oy ** 2 + oz ** 2 - collisionRadius ** 2;
  let impactEta = null;

  if (c <= 0) {
    impactEta = 0;
  } else if (a > 0.01) {
    const b = 2 * (ox * velocity.x + oy * velocity.y + oz * velocity.z);
    const discriminant = b ** 2 - 4 * a * c;
    if (discriminant >= 0) {
      const eta = (-b - Math.sqrt(discriminant)) / (2 * a);
      if (eta >= 0) impactEta = eta;
    }
  }

  return {
    distance,
    clearance,
    warning: clearance <= PLANET_HAZARD_CONFIG.warningClearance,
    collisionCourse: impactEta !== null,
    impactEta
  };
}

export function intersectsPlanetSweep(start, end, planet, shipRadius = PLANET_HAZARD_CONFIG.shipCollisionRadius) {
  const centre = planetCentre(planet);
  if (!isFinitePoint(start) || !isFinitePoint(end) || !isFinitePoint(centre) ||
      !Number.isFinite(planet?.radius) || planet.radius <= 0 ||
      !Number.isFinite(shipRadius) || shipRadius < 0) return false;

  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dz = end.z - start.z;
  const lengthSquared = dx ** 2 + dy ** 2 + dz ** 2;
  const t = lengthSquared > 0
    ? Math.max(0, Math.min(1, ((centre.x - start.x) * dx + (centre.y - start.y) * dy + (centre.z - start.z) * dz) / lengthSquared))
    : 0;
  const closestX = start.x + dx * t;
  const closestY = start.y + dy * t;
  const closestZ = start.z + dz * t;
  const distanceSquared = (centre.x - closestX) ** 2 + (centre.y - closestY) ** 2 + (centre.z - closestZ) ** 2;
  const collisionRadius = planet.radius + shipRadius;
  return distanceSquared <= collisionRadius ** 2;
}
