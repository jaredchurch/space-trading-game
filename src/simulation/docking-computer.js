import { getDockingGuidance } from "./docking-model.js";

export const DOCKING_COMPUTER_CONFIG = Object.freeze({
  engagementDistance: 600,
  alignmentToleranceDegrees: 2.5,
  approachSpeed: 8,
  entryDistance: 35,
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
    faultMessage: null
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
  if (guidance.distance > DOCKING_COMPUTER_CONFIG.engagementDistance || guidance.planeDistance <= 0) {
    return { ok: false, error: `Move within ${DOCKING_COMPUTER_CONFIG.engagementDistance} units of the docking port first.` };
  }
  state.failureProbability = validateFailureProbability(state.failureProbability);
  state.engaged = true;
  state.phase = "ENGAGING";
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
  return state;
}

function failAttempt(state, phase) {
  state.engaged = false;
  state.phase = "FAULT";
  state.faultMessage = `DOCKING COMPUTER FAULT DURING ${phase} · MANUAL CONTROL RESTORED`;
  state.attemptFailurePhase = null;
  return { pitch: 0, yaw: 0, roll: 0, thrust: 0, strafe: 0, lift: 0, boost: false, fault: true };
}

export function updateDockingComputer(state, shipState, station, dockingState) {
  if (!state.engaged) return null;
  if (dockingState.status === "docked") {
    state.engaged = false;
    state.phase = "DOCKED";
    return { pitch: 0, yaw: 0, roll: 0, thrust: 0, strafe: 0, lift: 0, boost: false };
  }
  const guidance = getDockingGuidance(shipState, station);
  if (state.phase === "ENGAGING") state.phase = "ALIGNING";
  if (state.attemptFailurePhase === state.phase) return failAttempt(state, state.phase);

  const correction = value => Math.max(-1, Math.min(1, -value / 18));
  let input = {
    pitch: correction(guidance.pitch),
    yaw: correction(guidance.yaw),
    roll: correction(guidance.roll),
    thrust: 0,
    strafe: Math.max(-1, Math.min(1, -guidance.lateral * 0.025 - guidance.lateralVelocity * 0.3)),
    lift: Math.max(-1, Math.min(1, -guidance.vertical * 0.025 - guidance.verticalVelocity * 0.3)),
    boost: false
  };

  if (state.phase === "ALIGNING") {
    if (guidance.angularError <= DOCKING_COMPUTER_CONFIG.alignmentToleranceDegrees) {
      state.phase = "APPROACHING";
    }
  }
  if (state.phase === "APPROACHING") {
    const speedError = DOCKING_COMPUTER_CONFIG.approachSpeed - guidance.approachSpeed;
    input.thrust = Math.max(-1, Math.min(1, speedError / 12));
    if (guidance.distance <= DOCKING_COMPUTER_CONFIG.entryDistance &&
        guidance.angularError <= DOCKING_COMPUTER_CONFIG.alignmentToleranceDegrees &&
        guidance.lateralSpeed <= 1.5) {
      state.phase = "ENTERING";
    }
  }
  if (state.phase === "ENTERING") {
    input.thrust = Math.max(-0.35, Math.min(0.35, (DOCKING_COMPUTER_CONFIG.approachSpeed - guidance.approachSpeed) / 20));
  }
  if (state.attemptFailurePhase === state.phase) return failAttempt(state, state.phase);
  return input;
}
