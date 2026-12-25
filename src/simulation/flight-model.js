import * as THREE from "three";

export const FLIGHT_STEP = 1 / 60;
export const FLIGHT_LIMITS = Object.freeze({
  thrust: 34,
  lateralThrust: 20,
  reverseThrust: 18,
  rotation: 1.35,
  linearDamping: 0.08,
  angularDamping: 0.12,
  assistStrength: 3.2,
  maxSpeed: 180
});

export function getSignedForwardSpeed(state) {
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(state.orientation).normalize();
  return state.velocity.dot(forward);
}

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
  const localThrust = new THREE.Vector3(input.strafe ?? 0, input.lift ?? 0, 0);
  const localRotation = new THREE.Vector3(input.pitch ?? 0, input.yaw ?? 0, input.roll ?? 0);
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(state.orientation);
  const boost = input.boost ? 1.5 : 1;
  const forwardInput = input.thrust ?? 0;
  const thrustPower = (forwardInput >= 0 ? limits.thrust : limits.reverseThrust) * boost;

  // Hybrid Newtonian movement: thrust changes velocity; releasing it retains
  // forward momentum. Flight assist counters lateral and vertical slip only.
  state.velocity.addScaledVector(forward, (input.thrust ?? 0) * thrustPower * dt);
  const lateralPower = limits.lateralThrust ?? limits.thrust * 0.6;
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(state.orientation);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(state.orientation);
  state.velocity.addScaledVector(right, localThrust.x * lateralPower * dt);
  state.velocity.addScaledVector(up, localThrust.y * lateralPower * dt);
  // Inertial flight: forward speed remains constant when W/S are released.
  // No passive linear drag is applied; only flight-assist lateral stabilisation remains.
  if (state.assist) {
    const localVelocity = state.velocity.clone().applyQuaternion(state.orientation.clone().invert());
    const stabilisation = Math.exp(-limits.assistStrength * dt);
    localVelocity.x *= stabilisation;
    localVelocity.y *= stabilisation;
    state.velocity.copy(localVelocity.applyQuaternion(state.orientation));
  }
  clampLength(state.velocity, limits.maxSpeed);

  const desiredAngular = localRotation.multiplyScalar(limits.rotation);
  const response = state.assist ? limits.assistStrength : 5;
  state.angularVelocity.lerp(desiredAngular, Math.min(1, response * dt));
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
