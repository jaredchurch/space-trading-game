import * as THREE from "three";

export const DOCKING_PORT = Object.freeze({
  localPosition: Object.freeze({ x: 250, y: 0, z: 0 }),
  width: 40,
  height: 30,
  shipHalfWidth: 11.5,
  shipHalfHeight: 3,
  maxAngularErrorDegrees: 6,
  maxLateralSpeed: 4,
  maxApproachSpeed: 20,
  stationAngularSpeed: 0.025,
  safeRecoveryDistance: 140
});

const PORT_LOCAL_ORIENTATION = new THREE.Quaternion()
  .setFromEuler(new THREE.Euler(0, -Math.PI / 2, 0, "YXZ"));
const UP = new THREE.Vector3(0, 0, 1);

export function createDockingState() {
  return { status: "approach", previousPlaneDistance: null, message: "LOCATE THE RECTANGULAR DOCKING PORT" };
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
  const outward = new THREE.Vector3(1, 0, 0).applyQuaternion(station.quaternion).normalize();
  const angularVelocity = new THREE.Vector3(0, 0, DOCKING_PORT.stationAngularSpeed);
  const portVelocity = angularVelocity.clone().cross(position.clone().sub(station.position));
  return { position, orientation, outward, portVelocity, angularVelocity };
}

export function getDockingGuidance(shipState, station) {
  const frame = getPortFrame(station);
  const relativePosition = shipState.position.clone().sub(frame.position);
  const localPosition = relativePosition.clone().applyQuaternion(station.quaternion.clone().invert());
  const relativeVelocity = shipState.velocity.clone().sub(frame.portVelocity);
  const localVelocity = relativeVelocity.clone().applyQuaternion(station.quaternion.clone().invert());
  const delta = frame.orientation.clone().invert().multiply(shipState.orientation).normalize();
  const angles = new THREE.Euler().setFromQuaternion(delta, "YXZ");
  const degrees = value => THREE.MathUtils.radToDeg(value);
  const inwardSpeed = -relativeVelocity.dot(frame.outward);
  return {
    distance: Math.max(0, Math.round(localPosition.x - DOCKING_PORT.localPosition.x)),
    lateral: localPosition.y,
    vertical: localPosition.z,
    roll: degrees(angles.z),
    pitch: degrees(angles.x),
    yaw: degrees(angles.y),
    angularError: degrees(2 * Math.acos(THREE.MathUtils.clamp(Math.abs(delta.w), 0, 1))),
    approachSpeed: inwardSpeed,
    lateralSpeed: Math.hypot(localVelocity.y, localVelocity.z),
    portPosition: frame.position,
    portVelocity: frame.portVelocity,
    outward: frame.outward
  };
}

export function updateDocking(docking, shipState, station) {
  if (docking.status === "docked") return docking;
  const guidance = getDockingGuidance(shipState, station);
  const planeDistance = -guidance.distance;
  if (docking.previousPlaneDistance === null) {
    docking.previousPlaneDistance = planeDistance;
    return docking;
  }

  const crossed = docking.previousPlaneDistance > 0 && planeDistance <= 0;
  docking.previousPlaneDistance = planeDistance;
  if (!crossed) {
    docking.message = guidance.distance < 180
      ? "ALIGN WITH PORT · REDUCE SPEED"
      : "APPROACH GREENHAVEN STATION";
    return docking;
  }

  const fits = Math.abs(guidance.lateral) <=
      (DOCKING_PORT.width / 2 - DOCKING_PORT.shipHalfWidth) &&
    Math.abs(guidance.vertical) <=
      (DOCKING_PORT.height / 2 - DOCKING_PORT.shipHalfHeight);
  const aligned = guidance.angularError <= DOCKING_PORT.maxAngularErrorDegrees;
  const speedSafe = guidance.approachSpeed > 0 &&
    guidance.approachSpeed <= DOCKING_PORT.maxApproachSpeed &&
    guidance.lateralSpeed <= DOCKING_PORT.maxLateralSpeed;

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
