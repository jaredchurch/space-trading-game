import * as THREE from "three";

export const DEFAULT_DOCKING_TOLERANCE_PERCENT = 125;
export const MIN_DOCKING_TOLERANCE_PERCENT = 100;
export const MAX_DOCKING_TOLERANCE_PERCENT = 150;

export function validateDockingTolerancePercent(value) {
  if (!Number.isInteger(value) || value < MIN_DOCKING_TOLERANCE_PERCENT || value > MAX_DOCKING_TOLERANCE_PERCENT) {
    throw new RangeError("Docking tolerance must be an integer from 100 to 150 percent");
  }
  return value;
}

export const DOCKING_PORT = Object.freeze({
  localPosition: Object.freeze({ x: 0, y: 70, z: 220 }),
  width: 54,
  height: 44,
  shipHalfWidth: 11.5,
  shipHalfHeight: 3,
  maxAngularErrorDegrees: 6,
  maxLateralSpeed: 4,
  maxApproachSpeed: 20,
  stationAngularSpeed: 0.005,
  safeRecoveryDistance: 140,
  approachCorridorHalfWidth: 120,
  approachCorridorHalfHeight: 120,
  stagingDistance: 120,
  stagingCaptureRadius: 10
});

const PORT_LOCAL_ORIENTATION = new THREE.Quaternion()
  .setFromEuler(new THREE.Euler(0, 0, Math.PI / 4, "XYZ"));


export function createDockingState({ tolerancePercent = DEFAULT_DOCKING_TOLERANCE_PERCENT } = {}) {
  return {
    status: "approach",
    previousPlaneDistance: null,
    previousShipPosition: null,
    tolerancePercent: validateDockingTolerancePercent(tolerancePercent),
    message: "LOCATE THE RECTANGULAR DOCKING PORT"
  };
}

export function setDockingTolerance(docking, tolerancePercent) {
  docking.tolerancePercent = validateDockingTolerancePercent(tolerancePercent);
  return docking.tolerancePercent;
}

export function getDockingLimits(docking) {
  const multiplier = validateDockingTolerancePercent(docking.tolerancePercent) / 100;
  const extraPositionMargin = (multiplier - 1) * 5;
  return {
    lateral: DOCKING_PORT.width / 2 - DOCKING_PORT.shipHalfWidth + extraPositionMargin,
    vertical: DOCKING_PORT.height / 2 - DOCKING_PORT.shipHalfHeight + extraPositionMargin,
    angularErrorDegrees: DOCKING_PORT.maxAngularErrorDegrees * multiplier,
    approachSpeed: DOCKING_PORT.maxApproachSpeed * multiplier,
    lateralSpeed: DOCKING_PORT.maxLateralSpeed * multiplier
  };
}

function getPortFrame(station) {
  station.updateMatrixWorld(true);
  const position = new THREE.Vector3(
    DOCKING_PORT.localPosition.x,
    DOCKING_PORT.localPosition.y,
    DOCKING_PORT.localPosition.z
  );
  station.localToWorld(position);
  const orientation = station.quaternion.clone().multiply(PORT_LOCAL_ORIENTATION).normalize();
  const outward = new THREE.Vector3(0, 0, 1).applyQuaternion(station.quaternion).normalize();
  const angularVelocity = new THREE.Vector3(0, 0, DOCKING_PORT.stationAngularSpeed);
  const portVelocity = angularVelocity.clone().cross(position.clone().sub(station.position));
  return { position, orientation, outward, portVelocity, angularVelocity };
}

/**
 * Aim the ship's nose along the line of sight to the centre of the aperture.
 * The port frame supplies roll reference, but unlike a plane-normal target,
 * this orientation changes with lateral/vertical displacement so the ship
 * actually flies toward the rectangular opening.
 */
function getPortCentreApproachOrientation(shipPosition, frame) {
  const forward = frame.position.clone().sub(shipPosition);
  if (forward.lengthSq() < 1e-10) return frame.orientation.clone();
  forward.normalize();

  const referenceUp = new THREE.Vector3(0, 1, 0).applyQuaternion(frame.orientation);
  const projectedUp = referenceUp.addScaledVector(forward, -referenceUp.dot(forward));
  if (projectedUp.lengthSq() < 1e-10) {
    projectedUp.set(1, 0, 0).applyQuaternion(frame.orientation);
    projectedUp.addScaledVector(forward, -projectedUp.dot(forward));
  }
  projectedUp.normalize();

  const right = forward.clone().cross(projectedUp).normalize();
  const up = right.clone().cross(forward).normalize();
  const basis = new THREE.Matrix4().makeBasis(right, up, forward.clone().negate());
  return new THREE.Quaternion().setFromRotationMatrix(basis).normalize();
}

export function getDockingGuidance(shipState, station) {
  const frame = getPortFrame(station);
  const relativePosition = shipState.position.clone().sub(frame.position);
  const localPosition = relativePosition.clone().applyQuaternion(frame.orientation.clone().invert());
  const relativeVelocity = shipState.velocity.clone().sub(frame.portVelocity);
  const localVelocity = relativeVelocity.clone().applyQuaternion(frame.orientation.clone().invert());
  const delta = frame.orientation.clone().invert().multiply(shipState.orientation).normalize();
  const stagingPoint = frame.position.clone().addScaledVector(frame.outward, DOCKING_PORT.stagingDistance);
  const stagingOffset = stagingPoint.clone().sub(shipState.position);
  const stagingRange = stagingOffset.length();
  const stagingComplete = stagingRange <= DOCKING_PORT.stagingCaptureRadius;
  const stagingActive = localPosition.z > DOCKING_PORT.stagingDistance &&
    stagingRange > DOCKING_PORT.stagingCaptureRadius;
  const approachOrientation = stagingActive
    ? getPortCentreApproachOrientation(shipState.position, { ...frame, position: stagingPoint })
    : frame.orientation.clone();
  const approachDelta = approachOrientation.clone().invert().multiply(shipState.orientation).normalize();
  const angles = new THREE.Euler().setFromQuaternion(delta, "YXZ");
  const degrees = value => THREE.MathUtils.radToDeg(value);
  const angularErrorDegrees = rotation => degrees(2 * Math.acos(
    THREE.MathUtils.clamp(Math.abs(rotation.w), 0, 1)
  ));
  const inwardSpeed = -relativeVelocity.dot(frame.outward);
  return {
    distance: Math.max(0, Math.round(localPosition.z)),
    planeDistance: localPosition.z,
    lateral: localPosition.x,
    vertical: localPosition.y,
    roll: degrees(angles.z),
    pitch: degrees(angles.x),
    yaw: degrees(angles.y),
    // Plane-normal alignment is retained for the final aperture acceptance test.
    angularError: angularErrorDegrees(delta),
    // The flight computer uses this dynamic centre-line target while approaching.
    approachOrientation,
    approachAngularError: angularErrorDegrees(approachDelta),
    approachDirection: frame.position.clone().sub(shipState.position).normalize(),
    stagingPoint,
    stagingRange,
    stagingActive,
    stagingComplete,
    stagingClosingSpeed: shipState.velocity.dot(new THREE.Vector3(0, 0, -1).applyQuaternion(shipState.orientation)),
    approachSpeed: inwardSpeed,
    lateralSpeed: Math.hypot(localVelocity.x, localVelocity.y),
    lateralVelocity: localVelocity.x,
    verticalVelocity: localVelocity.y,
    portPosition: frame.position,
    portOrientation: frame.orientation,
    portVelocity: frame.portVelocity,
    stationAngularVelocity: frame.angularVelocity,
    outward: frame.outward
  };
}

function sweptStationCollision(previous, current, station) {
  if (!previous) return false;
  const inverse = station.quaternion.clone().invert();
  for (let sample = 1; sample <= 8; sample += 1) {
    const world = previous.clone().lerp(current, sample / 8);
    const local = world.sub(station.position).applyQuaternion(inverse);
    const radial = Math.hypot(local.x, local.y);
    if (Math.hypot(radial - 170, local.z) < 26) return true;
    if (Math.hypot(radial - 92, local.z) < 21) return true;
    if (radial < 50 && Math.abs(local.z) < 35) return true;
    for (let spoke = 0; spoke < 8; spoke += 1) {
      const angle = spoke * Math.PI / 4;
      const along = THREE.MathUtils.clamp(
        local.x * Math.cos(angle) + local.y * Math.sin(angle), 65, 170
      );
      const nearestX = Math.cos(angle) * along;
      const nearestY = Math.sin(angle) * along;
      if (Math.hypot(local.x - nearestX, local.y - nearestY, local.z) < 18) return true;
    }
  }
  return false;
}

export function updateDocking(docking, shipState, station) {
  if (docking.status === "docked") {
    const frame = getPortFrame(station);
    shipState.position.copy(frame.position);
    shipState.orientation.copy(frame.orientation);
    shipState.velocity.copy(frame.portVelocity);
    shipState.angularVelocity.set(0, 0, DOCKING_PORT.stationAngularSpeed);
    return docking;
  }
  const guidance = getDockingGuidance(shipState, station);
  const planeDistance = guidance.planeDistance;
  const previousPosition = docking.previousShipPosition;
  docking.previousShipPosition = shipState.position.clone();
  if (docking.previousPlaneDistance === null) {
    docking.previousPlaneDistance = planeDistance;
    return docking;
  }

  const crossed = docking.previousPlaneDistance > 0 && planeDistance <= 0;
  // A plane crossing is not, by itself, a docking attempt. Only evaluate the
  // aperture when the ship is inside the immediate approach corridor; this
  // prevents ordinary system navigation from being teleported back to port.
  const insideApproachCorridor =
    Math.abs(guidance.lateral) <= DOCKING_PORT.approachCorridorHalfWidth &&
    Math.abs(guidance.vertical) <= DOCKING_PORT.approachCorridorHalfHeight;
  docking.previousPlaneDistance = planeDistance;
  if (!crossed && sweptStationCollision(previousPosition, shipState.position, station)) {
    docking.message = "STATION HULL COLLISION · SAFE RECOVERY";
    shipState.position.copy(guidance.portPosition).addScaledVector(guidance.outward, DOCKING_PORT.safeRecoveryDistance);
    shipState.velocity.copy(guidance.portVelocity);
    shipState.angularVelocity.set(0, 0, 0);
    docking.previousPlaneDistance = DOCKING_PORT.safeRecoveryDistance;
    return docking;
  }
  if (!crossed || !insideApproachCorridor) {
    docking.message = guidance.distance < 180
      ? "ALIGN WITH PORT · REDUCE SPEED"
      : "APPROACH GREENHAVEN STATION · LOCATE RECTANGULAR PORT";
    return docking;
  }

  const limits = getDockingLimits(docking);
  const fits = Math.abs(guidance.lateral) <= limits.lateral &&
    Math.abs(guidance.vertical) <= limits.vertical;
  const aligned = guidance.angularError <= limits.angularErrorDegrees;
  const speedSafe = guidance.approachSpeed > 0 &&
    guidance.approachSpeed <= limits.approachSpeed &&
    guidance.lateralSpeed <= limits.lateralSpeed;

  if (fits && aligned && speedSafe) {
    docking.status = "docked";
    docking.message = "DOCKING CLAMPS ENGAGED · GREENHAVEN STATION";
    shipState.velocity.set(0, 0, 0);
    shipState.angularVelocity.set(0, 0, 0);
    return docking;
  }

  // Swept plane crossing prevents tunnelling through the aperture at high speed.
  // Failed approaches recover outside the station without touching cargo or credits.
  docking.status = "approach";
  docking.message = !fits ? "HULL STRIKE · RECOVERING TO SAFE APPROACH" :
    !aligned ? "PORT MISALIGNED · RECOVERING TO SAFE APPROACH" :
      "APPROACH TOO FAST OR DRIFTING · RECOVERING";
  const recovery = guidance.portPosition.clone()
    .addScaledVector(guidance.outward, DOCKING_PORT.safeRecoveryDistance);
  shipState.position.copy(recovery);
  shipState.velocity.copy(guidance.portVelocity);
  shipState.angularVelocity.set(0, 0, 0);
  docking.previousPlaneDistance = DOCKING_PORT.safeRecoveryDistance;
  return docking;
}

export function validateFlightState(state) {
  const values = [
    ...state.position.toArray(), ...state.velocity.toArray(),
    ...state.orientation.toArray(), ...state.angularVelocity.toArray()
  ];
  return values.every(Number.isFinite) &&
    state.position.length() < 1e7 &&
    state.velocity.length() <= 1000 &&
    state.orientation.lengthSq() > 0.99 &&
    state.orientation.lengthSq() < 1.01 &&
    state.angularVelocity.length() <= 100;
}
