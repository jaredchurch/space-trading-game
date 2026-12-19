import * as THREE from "three";

export const FLIGHT_STEP = 1 / 60;
export const FLIGHT_LIMITS = Object.freeze({
  thrust: 34,
  reverseThrust: 18,
  rotation: 1.35,
  linearDamping: 0.08,
  angularDamping: 0.12,
  assistStrength: 3.2,
  maxSpeed: 180
});

export function createFlightState() {
  return {
    position: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    orientation: new THREE.Quaternion(),
    angularVelocity: new THREE.Vector3(),
    assist: true
  };
}

const clampLength = (vector, maximum) => {
  if (vector.lengthSq() > maximum * maximum) vector.setLength(maximum);
  return vector;
};

export function stepFlight(state, input, dt = FLIGHT_STEP, limits = FLIGHT_LIMITS) {
  if (!Number.isFinite(dt) || dt <= 0 || dt > 0.1) throw new RangeError("Flight step must be between 0 and 0.1 seconds");
  const localThrust = new THREE.Vector3(input.thrust ?? 0, 0, 0);
  const localRotation = new THREE.Vector3(input.pitch ?? 0, input.yaw ?? 0, input.roll ?? 0);

  // Apply local thrust along the ship's forward axis. Releasing the key does not
  // remove velocity: only gentle environmental drag acts on the ship.
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(state.orientation);
  const boost = input.boost ? 1.5 : 1;
  const thrustPower = (localThrust.x >= 0 ? limits.thrust : limits.reverseThrust) * boost;
  state.velocity.addScaledVector(forward, localThrust.x * thrustPower * dt);
  state.velocity.multiplyScalar(Math.exp(-limits.linearDamping * dt));
  clampLength(state.velocity, limits.maxSpeed);

  const desiredAngular = localRotation.multiplyScalar(limits.rotation);
  if (state.assist) {
    state.angularVelocity.lerp(desiredAngular, Math.min(1, limits.assistStrength * dt));
  } else {
    state.angularVelocity.lerp(desiredAngular, Math.min(1, 5 * dt));
  }
  state.angularVelocity.multiplyScalar(Math.exp(-limits.angularDamping * dt));

  const rotation = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(
      state.angularVelocity.x * dt,
      state.angularVelocity.y * dt,
      state.angularVelocity.z * dt,
      "YXZ"
    )
  );
  state.orientation.multiply(rotation).normalize();
  state.position.addScaledVector(state.velocity, dt);
  return state;
}

export function toggleFlightAssist(state) {
  state.assist = !state.assist;
  if (state.assist) state.angularVelocity.multiplyScalar(0.25);
  return state.assist;
}
