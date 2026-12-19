import * as THREE from "three";

// Static system registry: scanner results are derived from registered world
// objects, never from renderer visibility or camera draw distance.
export const SYSTEM_OBJECTS = Object.freeze([
  Object.freeze({
    id: "greenhaven-station",
    name: "Greenhaven Station",
    systemId: "Greenhaven",
    type: "station",
    position: Object.freeze({ x: 0, y: 0, z: -2800 })
  }),
  Object.freeze({
    id: "ironfall-station",
    name: "Ironfall Station",
    systemId: "Ironfall",
    type: "station",
    position: Object.freeze({ x: 0, y: 0, z: -2800 })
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
