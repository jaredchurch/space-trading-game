const SCANNER_RANGE = 4200;
const HORIZONTAL_HALF_FOV = 36;
const VERTICAL_HALF_FOV = 36;

const VIEW_DIRECTIONS = Object.freeze({
  forward: Object.freeze({ x: 0, y: 0, z: -1 }),
  backward: Object.freeze({ x: 0, y: 0, z: 1 }),
  left: Object.freeze({ x: -1, y: 0, z: 0 }),
  right: Object.freeze({ x: 1, y: 0, z: 0 })
});

const finiteVector = value => value && Number.isFinite(value.x) &&
  Number.isFinite(value.y) && Number.isFinite(value.z);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function projectScannerContact(relativePosition, options = {}) {
  if (!finiteVector(relativePosition)) return null;
  const source = options && typeof options === "object" ? options : {};
  const range = Number.isFinite(source.range) && source.range > 0 && source.range <= 20000
    ? source.range : SCANNER_RANGE;
  const scopeRadius = Number.isFinite(source.scopeRadius) ? clamp(source.scopeRadius, 1, 49) : 44;
  const altitudeScale = Number.isFinite(source.altitudeScale) ? clamp(source.altitudeScale, 0, 40) : 16;
  const distance = Math.hypot(relativePosition.x, relativePosition.y, relativePosition.z);
  if (!Number.isFinite(distance)) return null;
  const altitudeRatio = clamp(relativePosition.y / range, -1, 1);
  return {
    left: 50 + clamp(relativePosition.x / range, -1, 1) * scopeRadius,
    top: 50 + clamp(relativePosition.z / range, -1, 1) * scopeRadius,
    altitudeOffset: altitudeRatio * altitudeScale,
    altitude: altitudeRatio > 0.012 ? "above" : altitudeRatio < -0.012 ? "below" : "level",
    distance
  };
}

export function scannerViewAngle(cameraView = "forward") {
  const direction = VIEW_DIRECTIONS[cameraView] ?? VIEW_DIRECTIONS.forward;
  return Math.atan2(direction.x, -direction.z) * 180 / Math.PI;
}

export function isInsideScannerViewVolume(relativePosition, cameraView = "forward", options = {}) {
  if (!finiteVector(relativePosition)) return false;
  const source = options && typeof options === "object" ? options : {};
  const direction = VIEW_DIRECTIONS[cameraView] ?? VIEW_DIRECTIONS.forward;
  const forwardDistance = relativePosition.x * direction.x +
    relativePosition.y * direction.y + relativePosition.z * direction.z;
  if (forwardDistance <= 0) return false;
  const right = { x: -direction.z, y: 0, z: direction.x };
  const lateralDistance = relativePosition.x * right.x + relativePosition.z * right.z;
  const horizontalHalfFov = Number.isFinite(source.horizontalHalfFov)
    ? clamp(source.horizontalHalfFov, 1, 80) : HORIZONTAL_HALF_FOV;
  const verticalHalfFov = Number.isFinite(source.verticalHalfFov)
    ? clamp(source.verticalHalfFov, 1, 80) : VERTICAL_HALF_FOV;
  return Math.abs(lateralDistance) <= forwardDistance * Math.tan(horizontalHalfFov * Math.PI / 180) &&
    Math.abs(relativePosition.y) <= forwardDistance * Math.tan(verticalHalfFov * Math.PI / 180);
}

export const SCANNER_CONFIG = Object.freeze({
  range: SCANNER_RANGE,
  retentionRange: 4800,
  horizontalHalfFov: HORIZONTAL_HALF_FOV,
  verticalHalfFov: VERTICAL_HALF_FOV
});
