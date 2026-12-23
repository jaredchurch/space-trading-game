import * as THREE from "three";
import { DOCKING_PORT, getDockingGuidance } from "./docking-model.js";
import { FLIGHT_LIMITS, FLIGHT_STEP } from "./flight-model.js";

export const DOCKING_COMPUTER_CONFIG = Object.freeze({
  engagementDistance: 600,
  minimumEngagementDistance: 60,
  retentionDistance: 750,
  maximumApproachSpeed: 32,
  maximumEngagementSpeed: 50,
  alignmentToleranceDegrees: 2.5,
  alignmentReleaseDegrees: 5,
  maximumAngularRate: 0.12,
  approachSpeed: 8,
  entryDistance: 35,
  stagingDeceleration: 34,
  maximumLateralDrift: 2,
  attitudeGain: 2.5,
  attitudeDamping: 1.5,
  positionGain: 0.025,
  velocityDamping: 0.3,
  defaultFailureProbability: 2
});

export function validateFailureProbability(value) {
  if (!Number.isInteger(value) || value < 0 || value > 100) {
    throw new RangeError("Docking computer failure probability must be an integer from 0 to 100");
  }
  return value;
}

export function createDockingComputerState({ equipped = false, failureProbability = DOCKING_COMPUTER_CONFIG.defaultFailureProbability } = {}) {
  return {
    equipped: Boolean(equipped),
    engaged: false,
    phase: "STANDBY",
    failureProbability: validateFailureProbability(failureProbability),
    attemptFailurePhase: null,
    attemptProbability: null,
    faultMessage: null,
    previousApproachOrientation: null
  };
}

export function setDockingComputerEquipment(state, equipped) {
  state.equipped = Boolean(equipped);
  if (!state.equipped) disengageDockingComputer(state);
  return state;
}

export function setDockingComputerFailureProbability(state, probability) {
  state.failureProbability = validateFailureProbability(probability);
  return state.failureProbability;
}

export function engageDockingComputer(state, shipState, station, dockingState, random = Math.random) {
  if (!state.equipped) return { ok: false, error: "Docking computer upgrade not installed." };
  if (state.engaged) return { ok: false, error: "Docking computer is already engaged." };
  if (dockingState.status === "docked") return { ok: false, error: "Undock before engaging the docking computer." };
  const guidance = getDockingGuidance(shipState, station);
  const range = Math.hypot(guidance.lateral, guidance.vertical, guidance.planeDistance);
  if (guidance.planeDistance <= 0 || range > DOCKING_COMPUTER_CONFIG.engagementDistance) {
    return { ok: false, error: `Move within ${DOCKING_COMPUTER_CONFIG.engagementDistance} units of the docking port first.` };
  }
  if (range <= DOCKING_COMPUTER_CONFIG.minimumEngagementDistance) {
    state.faultMessage = "DOCKING COMPUTER WARNING · TOO CLOSE TO PORT · MOVE BACK BEFORE ENGAGING";
    return { ok: false, error: "Too close to the docking port for safe computer engagement. Move back before engaging." };
  }
  if (guidance.approachSpeed > DOCKING_COMPUTER_CONFIG.maximumEngagementSpeed + 1e-6) {
    state.faultMessage = `DOCKING COMPUTER WARNING · APPROACH SPEED TOO HIGH (${guidance.approachSpeed.toFixed(1)} u/s) · REDUCE SPEED TO ${DOCKING_COMPUTER_CONFIG.maximumEngagementSpeed} u/s OR LESS`;
    return { ok: false, error: `Approach speed too high (${guidance.approachSpeed.toFixed(1)} u/s). Reduce speed to ${DOCKING_COMPUTER_CONFIG.maximumEngagementSpeed} u/s or less before engaging.` };
  }
  if (guidance.lateralSpeed > DOCKING_PORT.maxLateralSpeed) {
    state.faultMessage = `DOCKING COMPUTER WARNING · LATERAL DRIFT TOO HIGH (${guidance.lateralSpeed.toFixed(1)} u/s) · STABILISE BEFORE ENGAGING`;
    return { ok: false, error: `Lateral drift too high (${guidance.lateralSpeed.toFixed(1)} u/s). Stabilise the ship before engaging.` };
  }
  state.failureProbability = validateFailureProbability(state.failureProbability);
  state.engaged = true;
  state.phase = "ENGAGING";
  state.previousApproachOrientation = guidance.approachOrientation.clone();
  state.faultMessage = null;
  state.attemptProbability = state.failureProbability;
  // Exactly one probability roll per attempt. The independent phase roll only
  // chooses when a preselected failure is surfaced.
  const failureRoll = random();
  state.attemptFailurePhase = failureRoll * 100 < state.attemptProbability
    ? ["ALIGNING", "APPROACHING", "ENTERING"][Math.min(2, Math.floor(random() * 3))]
    : null;
  return { ok: true };
}

export function disengageDockingComputer(state) {
  state.engaged = false;
  state.phase = state.faultMessage ? "FAULT" : "STANDBY";
  state.attemptFailurePhase = null;
  state.attemptProbability = null;
  state.previousApproachOrientation = null;
  return state;
}

function failAttempt(state, phase) {
  state.engaged = false;
  state.phase = "FAULT";
  state.faultMessage = `DOCKING COMPUTER FAULT DURING ${phase} · MANUAL CONTROL RESTORED`;
  state.attemptFailurePhase = null;
  state.previousApproachOrientation = null;
  return { pitch: 0, yaw: 0, roll: 0, thrust: 0, strafe: 0, lift: 0, boost: false, fault: true };
}

const clamp = (value, minimum = -1, maximum = 1) => Math.max(minimum, Math.min(maximum, value));

function getTargetAngularVelocity(previousOrientation, currentOrientation, dt = FLIGHT_STEP) {
  if (!previousOrientation || !Number.isFinite(dt) || dt <= 0) return new THREE.Vector3();

  // The approach target is a moving frame: its orientation changes with both
  // station rotation and the ship's changing line of sight to the staging point.
  // Differentiate the complete target quaternion in world space so the
  // controller follows that actual frame rather than station spin alone.
  const delta = currentOrientation.clone()
    .multiply(previousOrientation.clone().invert())
    .normalize();
  if (delta.w < 0) delta.set(-delta.x, -delta.y, -delta.z, -delta.w);

  const vector = new THREE.Vector3(delta.x, delta.y, delta.z);
  const sinHalfAngle = vector.length();
  if (sinHalfAngle < 1e-10) return new THREE.Vector3();
  const angle = 2 * Math.atan2(sinHalfAngle, THREE.MathUtils.clamp(delta.w, -1, 1));
  return vector.multiplyScalar(angle / (sinHalfAngle * dt));
}

/**
 * Return attitude correction as a local angular-rate command. The quaternion
 * is formed in ship-local coordinates, matching stepFlight's local rotation
 * convention; this avoids Euler-angle coupling and wraparound at large errors.
 */
function getAttitudeControls(shipState, approachOrientation, targetAngularVelocity = new THREE.Vector3()) {
  const correction = shipState.orientation.clone().invert().multiply(approachOrientation).normalize();
  // q and -q represent the same rotation. Select the shortest rotation.
  if (correction.w < 0) correction.set(-correction.x, -correction.y, -correction.z, -correction.w);
  const vector = new THREE.Vector3(correction.x, correction.y, correction.z);
  const sinHalfAngle = vector.length();
  const angularVelocity = shipState.angularVelocity ?? new THREE.Vector3();
  const errorRate = sinHalfAngle < 1e-8
    ? new THREE.Vector3()
    : vector.multiplyScalar(
      2 * Math.atan2(sinHalfAngle, THREE.MathUtils.clamp(correction.w, -1, 1)) / sinHalfAngle
    );
  // Track the moving target frame instead of damping toward a zero-rate
  // reference. Convert its world-space angular velocity into ship-local axes.
  const targetRateLocal = targetAngularVelocity.clone()
    .applyQuaternion(shipState.orientation.clone().invert());
  const relativeAngularVelocity = targetRateLocal.clone().sub(angularVelocity);
  // Feed the target rate forward, then damp only the rate error. The flight
  // model treats this command as a desired body rate, not angular acceleration.
  const desiredRate = errorRate.multiplyScalar(DOCKING_COMPUTER_CONFIG.attitudeGain)
    .add(targetRateLocal)
    .addScaledVector(relativeAngularVelocity, DOCKING_COMPUTER_CONFIG.attitudeDamping);
  const maximumRate = FLIGHT_LIMITS.rotation;
  return {
    pitch: clamp(desiredRate.x / maximumRate),
    yaw: clamp(desiredRate.y / maximumRate),
    roll: clamp(desiredRate.z / maximumRate)
  };
}

/**
 * Guidance offsets and velocities are expressed in the docking-port frame,
 * whereas stepFlight applies strafe/lift in the ship body frame. Convert the
 * requested correction before issuing those controls.
 */
function getPositionControls(shipState, guidance) {
  const portCorrection = new THREE.Vector3(
    -guidance.lateral * DOCKING_COMPUTER_CONFIG.positionGain -
      guidance.lateralVelocity * DOCKING_COMPUTER_CONFIG.velocityDamping,
    -guidance.vertical * DOCKING_COMPUTER_CONFIG.positionGain -
      guidance.verticalVelocity * DOCKING_COMPUTER_CONFIG.velocityDamping,
    0
  );
  const portToShip = shipState.orientation.clone().invert().multiply(guidance.portOrientation);
  const localCorrection = portCorrection.applyQuaternion(portToShip);
  return { strafe: clamp(localCorrection.x), lift: clamp(localCorrection.y) };
}

export function updateDockingComputer(state, shipState, station, dockingState) {
  if (!state.engaged) return null;
  if (dockingState.status === "docked") {
    state.engaged = false;
    state.phase = "DOCKED";
    state.previousApproachOrientation = null;
    return { pitch: 0, yaw: 0, roll: 0, thrust: 0, strafe: 0, lift: 0, boost: false };
  }
  const guidance = getDockingGuidance(shipState, station);
  const range = Math.hypot(guidance.lateral, guidance.vertical, guidance.planeDistance);
  if (range > DOCKING_COMPUTER_CONFIG.retentionDistance || guidance.planeDistance <= 0) {
    state.engaged = false;
    state.phase = "ABORTED";
    state.attemptFailurePhase = null;
    state.attemptProbability = null;
    state.previousApproachOrientation = null;
    state.faultMessage = guidance.planeDistance <= 0
      ? "DOCKING COMPUTER ABORTED · PORT PLANE CROSSED · SHIP STOPPED · MANUAL CONTROL"
      : "DOCKING COMPUTER ABORTED · PORT OUT OF RANGE · SHIP STOPPED · MANUAL CONTROL";
    return { pitch: 0, yaw: 0, roll: 0, thrust: 0, strafe: 0, lift: 0, boost: false, fault: true, abort: true };
  }
  if (state.phase === "ENGAGING") state.phase = "ALIGNING";
  if (state.attemptFailurePhase === state.phase) return failAttempt(state, state.phase);

  const targetAngularVelocity = getTargetAngularVelocity(
    state.previousApproachOrientation,
    guidance.approachOrientation
  );
  state.previousApproachOrientation = guidance.approachOrientation.clone();
  const attitude = getAttitudeControls(shipState, guidance.approachOrientation, targetAngularVelocity);
  const position = !guidance.stagingActive &&
    guidance.approachAngularError <= DOCKING_COMPUTER_CONFIG.alignmentReleaseDegrees
    ? getPositionControls(shipState, guidance)
    : { strafe: 0, lift: 0 };
  const input = {
    ...attitude,
    ...position,
    thrust: 0,
    boost: false
  };

  // Hysteresis prevents small attitude fluctuations from repeatedly switching
  // between ALIGNING and APPROACHING.
  if ((state.phase === "APPROACHING" || state.phase === "ENTERING") &&
      (guidance.approachAngularError > DOCKING_COMPUTER_CONFIG.alignmentReleaseDegrees ||
       shipState.angularVelocity.length() > DOCKING_COMPUTER_CONFIG.maximumAngularRate * 2)) {
    state.phase = "ALIGNING";
  } else if (state.phase === "ENTERING" &&
      guidance.lateralSpeed > DOCKING_COMPUTER_CONFIG.maximumLateralDrift) {
    state.phase = "APPROACHING";
  }

  if (state.phase === "ALIGNING") {
    if (guidance.approachAngularError <= DOCKING_COMPUTER_CONFIG.alignmentToleranceDegrees &&
        shipState.angularVelocity.length() <= DOCKING_COMPUTER_CONFIG.maximumAngularRate) {
      state.phase = "APPROACHING";
    }
  }

  if (state.phase === "APPROACHING") {
    // Do not continue closing while the ship is badly misaligned or drifting
    // across the aperture. Stabilise first, then resume the approach.
    if (guidance.stagingActive) {
      // Fly directly to the centre-line staging point, slowing as it is reached.
      // Once captured, guidance switches to the port axis for a straight final run.
      const remaining = Math.max(0, guidance.stagingRange - 10);
      const speedRange = Math.max(1, DOCKING_COMPUTER_CONFIG.engagementDistance - DOCKING_PORT.stagingDistance);
      const distanceFactor = clamp(
        (guidance.stagingRange - DOCKING_PORT.stagingCaptureRadius) / speedRange,
        0,
        1
      );
      const cruiseSpeed = DOCKING_COMPUTER_CONFIG.approachSpeed +
        (DOCKING_COMPUTER_CONFIG.maximumApproachSpeed - DOCKING_COMPUTER_CONFIG.approachSpeed) * distanceFactor;
      const brakingSpeed = Math.sqrt(2 * DOCKING_COMPUTER_CONFIG.stagingDeceleration * remaining);
      const stagingSpeed = Math.min(cruiseSpeed, brakingSpeed);
      input.thrust = clamp((stagingSpeed - guidance.stagingClosingSpeed) / 12);
    } else if (guidance.approachAngularError <= DOCKING_COMPUTER_CONFIG.alignmentReleaseDegrees &&
        guidance.lateralSpeed <= DOCKING_COMPUTER_CONFIG.maximumLateralDrift) {
      const speedError = DOCKING_COMPUTER_CONFIG.approachSpeed - guidance.approachSpeed;
      input.thrust = clamp(speedError / 12);
    }
    if (guidance.distance <= DOCKING_COMPUTER_CONFIG.entryDistance &&
        guidance.approachAngularError <= DOCKING_COMPUTER_CONFIG.alignmentToleranceDegrees &&
        guidance.lateralSpeed <= 1.5) {
      state.phase = "ENTERING";
    }
  }

  if (state.phase === "ENTERING") {
    input.thrust = clamp(
      (DOCKING_COMPUTER_CONFIG.approachSpeed - guidance.approachSpeed) / 20,
      -0.35,
      0.35
    );
  }

  if (state.attemptFailurePhase === state.phase) return failAttempt(state, state.phase);
  return input;
}
