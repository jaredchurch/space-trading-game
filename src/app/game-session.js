export const MODES = Object.freeze({ STATION: "STATION", FLIGHT: "FLIGHT" });
export const DOCKING = Object.freeze({ DOCKED: "DOCKED", UNDOCKED: "UNDOCKED" });

export function createGameSession({ currentSystemId = "Greenhaven", plannedDestinationSystemId = null } = {}) {
  if (!["Greenhaven", "Ironfall"].includes(currentSystemId)) throw new RangeError("Unknown current system");
  if (plannedDestinationSystemId !== null && !["Greenhaven", "Ironfall"].includes(plannedDestinationSystemId)) {
    throw new RangeError("Unknown planned destination");
  }
  if (plannedDestinationSystemId === currentSystemId) plannedDestinationSystemId = null;
  return {
    mode: MODES.STATION,
    currentSystemId,
    plannedDestinationSystemId,
    dockingState: DOCKING.DOCKED,
    transitioning: false,
    activeShipState: null
  };
}

export function planDestination(session, id) {
  if (session.mode !== MODES.STATION || session.dockingState !== DOCKING.DOCKED) {
    return { ok: false, error: "Destination planning is available only while docked." };
  }
  if (!["Greenhaven", "Ironfall"].includes(id) || id === session.currentSystemId) {
    return { ok: false, error: "Choose a different known system." };
  }
  return { ok: true, session: { ...session, plannedDestinationSystemId: id } };
}

export function launch(session) {
  if (session.mode !== MODES.STATION || session.dockingState !== DOCKING.DOCKED || session.transitioning) {
    return { ok: false, error: "Launch is available only while docked at a station." };
  }
  return { ok: true, session: { ...session, mode: MODES.FLIGHT, dockingState: DOCKING.UNDOCKED } };
}

export function jumpToPlannedDestination(session) {
  const destination = session.plannedDestinationSystemId;
  if (session.mode !== MODES.FLIGHT || session.dockingState !== DOCKING.UNDOCKED ||
      session.transitioning || !["Greenhaven", "Ironfall"].includes(destination) || destination === session.currentSystemId) {
    return { ok: false, error: "No valid hyperspace jump is available." };
  }
  return { ok: true, destination, session: { ...session, currentSystemId: destination, mode: MODES.FLIGHT, dockingState: DOCKING.UNDOCKED } };
}

export function completeDocking(session) {
  if (session.mode !== MODES.FLIGHT || session.dockingState !== DOCKING.UNDOCKED || session.transitioning) {
    return { ok: false, error: "Docking is not available in the current session state." };
  }
  return { ok: true, session: { ...session, mode: MODES.STATION, dockingState: DOCKING.DOCKED, activeShipState: null } };
}

export function attachShipState(session, shipState) {
  if (session.mode !== MODES.FLIGHT || session.dockingState !== DOCKING.UNDOCKED || !shipState) return session;
  return { ...session, activeShipState: shipState };
}

export function canUseStationServices(session) {
  return session.mode === MODES.STATION && session.dockingState === DOCKING.DOCKED && !session.transitioning;
}

export function restoreStationCheckpoint(save) {
  const currentSystemId = ["Greenhaven", "Ironfall"].includes(save?.location) ? save.location : "Greenhaven";
  const planned = ["Greenhaven", "Ironfall"].includes(save?.plannedDestinationSystemId) &&
    save.plannedDestinationSystemId !== currentSystemId ? save.plannedDestinationSystemId : null;
  return createGameSession({ currentSystemId, plannedDestinationSystemId: planned });
}
