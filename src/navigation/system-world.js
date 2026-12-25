import * as THREE from "three";

// Static system registry: scanner results are derived from registered world
// objects, never from renderer visibility or camera draw distance.

// Each star system has its own visible primary star and matching illumination.
export const SYSTEM_ENVIRONMENTS = Object.freeze({
  Greenhaven: Object.freeze({
    sun: Object.freeze({ position: Object.freeze({ x: 9200, y: 4700, z: -13800 }), radius: 1050, colour: 0xffd9a3, lightIntensity: 3600 }),
    starfieldColour: 0xd8e9ff
  }),
  Ironfall: Object.freeze({
    sun: Object.freeze({ position: Object.freeze({ x: -11200, y: 3600, z: -9800 }), radius: 880, colour: 0xbddcff, lightIntensity: 3300 }),
    starfieldColour: 0xd5e2ff
  })
});

export const SYSTEM_PLANETS = Object.freeze({
  Greenhaven: Object.freeze({
    id: "greenhaven-planet",
    name: "Greenhaven Planet",
    position: Object.freeze({ x: 2200, y: -650, z: -7600 }),
    radius: 720
  }),
  Ironfall: Object.freeze({
    id: "ironfall-planet",
    name: "Ironfall Planet",
    position: Object.freeze({ x: 2200, y: -650, z: -7600 }),
    radius: 720
  })
});

export const SYSTEM_OBJECTS = Object.freeze([
  Object.freeze({
    id: "greenhaven-station",
    name: "Greenhaven Station",
    systemId: "Greenhaven",
    type: "station",
    position: Object.freeze({ x: 0, y: 0, z: -2800 }),
    arrivalBounds: Object.freeze({ minDistance: 1800, maxDistance: 3400 })
  }),
  Object.freeze({
    id: "ironfall-station",
    name: "Ironfall Station",
    systemId: "Ironfall",
    type: "station",
    position: Object.freeze({ x: 0, y: 0, z: -2800 }),
    arrivalBounds: Object.freeze({ minDistance: 1800, maxDistance: 3400 })
  })
]);

export function getStationNavigation(shipPosition, shipOrientation, stationPosition) {
  const relative = stationPosition.clone().sub(shipPosition);
  const distance = relative.length();
  const local = relative.applyQuaternion(shipOrientation.clone().invert());
  const horizontal = Math.hypot(local.x, local.z);
  const bearingDegrees = distance > 0
    ? Math.round(THREE.MathUtils.radToDeg(Math.atan2(local.x, -local.z)))
    : 0;
  const radar = horizontal > 0
    ? { x: local.x / horizontal, y: -local.z / horizontal }
    : { x: 0, y: -1 };

  return {
    detected: true,
    distance: Math.round(distance),
    bearingDegrees,
    radarX: THREE.MathUtils.clamp(radar.x, -1, 1),
    radarY: THREE.MathUtils.clamp(radar.y, -1, 1),
    vertical: Math.round(local.y)
  };
}

const ARRIVAL_EXCLUSIONS = Object.freeze([
  Object.freeze({ position: Object.freeze({ x: 2200, y: -650, z: -7600 }), radius: 900 }),
  Object.freeze({ position: Object.freeze({ x: 3300, y: 150, z: -6900 }), radius: 260 })
]);

const ARRIVAL_OFFSETS = Object.freeze([
  Object.freeze({ x: 0, y: 0, z: 2800 }),
  Object.freeze({ x: 500, y: 0, z: 2800 }),
  Object.freeze({ x: -500, y: 0, z: 2800 }),
  Object.freeze({ x: 0, y: 500, z: 2800 }),
  Object.freeze({ x: 0, y: -500, z: 2800 }),
  Object.freeze({ x: 0, y: 0, z: 3200 })
]);

export function isSafeArrivalPosition(point, station, exclusions = ARRIVAL_EXCLUSIONS) {
  const local = {
    x: point.x - station.position.x,
    y: point.y - station.position.y,
    z: point.z - station.position.z
  };
  const distance = Math.hypot(local.x, local.y, local.z);
  if (distance < station.arrivalBounds.minDistance || distance > station.arrivalBounds.maxDistance) return false;
  // Keep the arrival clear of the station and the first 700 units of its
  // forward docking corridor.
  const corridorZ = Math.max(220, Math.min(920, local.z));
  if (Math.hypot(local.x, local.y - 70, local.z - corridorZ) < 180) return false;
  return exclusions.every(hazard =>
    Math.hypot(point.x - hazard.position.x, point.y - hazard.position.y, point.z - hazard.position.z) > hazard.radius
  );
}

export function selectSafeArrivalPosition(systemId, {
  offsets = ARRIVAL_OFFSETS,
  exclusions = ARRIVAL_EXCLUSIONS
} = {}) {
  const station = SYSTEM_OBJECTS.find(object => object.systemId === systemId);
  if (!station) return null;
  // Candidate offsets are defined relative to the station, keeping arrivals
  // within the configured station-relative distance band.
  const selected = offsets.map(offset => ({
    x: station.position.x + offset.x,
    y: station.position.y + offset.y,
    z: station.position.z + offset.z
  })).find(point => isSafeArrivalPosition(point, station, exclusions));
  return selected ? Object.freeze({ ...selected }) : null;
}

/**
 * Keep the ship outside the primary star's photosphere. The pilot can approach
 * to a short stand-off distance, but cannot fly through the rendered star.
 * Any velocity directed into the surface is removed while tangential movement
 * remains available for manoeuvring around it.
 */
export function constrainToSunSurface(position, velocity, sun, clearance = 80) {
  const centre = new THREE.Vector3(sun.position.x, sun.position.y, sun.position.z);
  const minimumDistance = sun.radius + clearance;
  const offset = position.clone().sub(centre);
  const distance = offset.length();
  if (distance >= minimumDistance) return false;

  const normal = distance > 0.0001 ? offset.multiplyScalar(1 / distance) : new THREE.Vector3(0, 1, 0);
  position.copy(centre).addScaledVector(normal, minimumDistance);
  const inwardVelocity = velocity.dot(normal);
  if (inwardVelocity < 0) velocity.addScaledVector(normal, -inwardVelocity);
  return true;
}


// NPC trade traffic uses a small local station network in each system. The
// existing primary station remains the player's docking/service destination;
// secondary trade stations are rendered as distant NPC destinations only.
export const SYSTEM_TRADE_STATIONS = Object.freeze({
  Greenhaven: Object.freeze([
    Object.freeze({ id: "greenhaven-station", name: "Greenhaven Station", primary: true, position: Object.freeze({ x: 0, y: 0, z: -2800 }), dockPosition: Object.freeze({ x: 0, y: 70, z: -2580 }), dockRadius: 110 }),
    Object.freeze({ id: "greenhaven-exchange", name: "Greenhaven Exchange", primary: false, position: Object.freeze({ x: -5200, y: 1100, z: -4600 }), dockPosition: Object.freeze({ x: -5200, y: 1100, z: -4735 }), dockRadius: 110 })
  ]),
  Ironfall: Object.freeze([
    Object.freeze({ id: "ironfall-station", name: "Ironfall Station", primary: true, position: Object.freeze({ x: 0, y: 0, z: -2800 }), dockRadius: 110 }),
    Object.freeze({ id: "ironfall-terminal", name: "Ironfall Trade Terminal", primary: false, position: Object.freeze({ x: 5000, y: 1000, z: -5200 }), dockPosition: Object.freeze({ x: 5000, y: 1000, z: -5335 }), dockRadius: 110 })
  ])
});
