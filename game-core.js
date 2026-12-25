export const CAPACITY = 10;
export const DOCKING_COMPUTER_PRICE = 250;
export const COMMODITIES = {
  food: { name: "Food supplies", icon: "🌾" },
  machinery: { name: "Machinery", icon: "⚙️" }
};
export const SYSTEMS = {
  Greenhaven: {
    name: "Greenhaven",
    description: "A calm agricultural world. Its farms feed nearby colonies, while modest industry keeps machinery in demand.",
    economy: "Agricultural",
    government: "Stable civilian",
    security: "Moderate",
    piracy: "Low–moderate",
    technology: "Low–moderate",
    prices: { food: 8, machinery: 32 },
    destinationSummary: "Industrial · Higher technology"
  },
  Ironfall: {
    name: "Ironfall",
    description: "An industrial system built around heavy manufacturing. Food is imported, while machinery is plentiful.",
    economy: "Industrial",
    government: "Corporate administration",
    security: "Moderate",
    piracy: "Moderate",
    technology: "Higher",
    prices: { food: 18, machinery: 20 },
    destinationSummary: "Agricultural · Stable civilian"
  }
};

const nowLabel = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const entry = message => ({ time: nowLabel(), message });
const totalCargo = cargo => Object.values(cargo).reduce((sum, amount) => sum + amount, 0);
const validCommodity = commodity => Object.hasOwn(COMMODITIES, commodity);

/**
 * Checkpoint helpers expect a state returned by createInitialState/loadGame.
 * Snapshot fields are allowlisted and checkpoint history is revalidated here.
 */
function checkpointSnapshot(state) {
  const cargo = state?.cargo && typeof state.cargo === "object" ? state.cargo : {};
  const log = Array.isArray(state?.log)
    ? state.log.slice(0, 30).filter(item => item && typeof item.time === "string" && typeof item.message === "string")
      .map(item => ({ time: item.time.slice(0, 32), message: item.message.slice(0, 300) }))
    : [];
  return {
    location: Object.hasOwn(SYSTEMS, state?.location) ? state.location : "Greenhaven",
    credits: Number.isSafeInteger(state?.credits) && state.credits >= 0 ? state.credits : 0,
    cargo: {
      food: Number.isSafeInteger(cargo.food) && cargo.food >= 0 ? cargo.food : 0,
      machinery: Number.isSafeInteger(cargo.machinery) && cargo.machinery >= 0 ? cargo.machinery : 0
    },
    shipShields: Number.isFinite(state?.shipShields) ? Math.max(0, Math.min(100, state.shipShields)) : 100,
    shipHull: Number.isFinite(state?.shipHull) ? Math.max(0, Math.min(100, state.shipHull)) : 100,
    capacity: CAPACITY,
    plannedDestinationSystemId: Object.hasOwn(SYSTEMS, state?.plannedDestinationSystemId) ? state.plannedDestinationSystemId : null,
    trips: Number.isSafeInteger(state?.trips) && state.trips >= 0 ? state.trips : 0,
    log,
    dockingComputerInstalled: state?.dockingComputerInstalled === true,
    criminality: Number.isFinite(state?.criminality) ? Math.max(0, Math.min(100, state.criminality)) : 0,
    checkpointedAt: typeof state?.checkpointedAt === "string" && Number.isFinite(Date.parse(state.checkpointedAt))
      ? state.checkpointedAt : new Date().toISOString()
  };
}

function validCheckpoint(item) {
  return item && typeof item === "object" && !Array.isArray(item) &&
    Object.hasOwn(SYSTEMS, item.location) &&
    Number.isSafeInteger(item.credits) && item.credits >= 0 &&
    item.cargo && typeof item.cargo === "object" && !Array.isArray(item.cargo) &&
    Number.isSafeInteger(item.cargo.food) && item.cargo.food >= 0 &&
    Number.isSafeInteger(item.cargo.machinery) && item.cargo.machinery >= 0 &&
    item.cargo.food + item.cargo.machinery <= CAPACITY &&
    Number.isSafeInteger(item.trips) && item.trips >= 0 &&
    (item.criminality === undefined || (Number.isFinite(item.criminality) && item.criminality >= 0 && item.criminality <= 100)) &&
    (item.shipShields === undefined || (Number.isFinite(item.shipShields) && item.shipShields >= 0 && item.shipShields <= 100)) &&
    (item.shipHull === undefined || (Number.isFinite(item.shipHull) && item.shipHull >= 0 && item.shipHull <= 100)) &&
    (item.plannedDestinationSystemId === undefined || item.plannedDestinationSystemId === null || Object.hasOwn(SYSTEMS, item.plannedDestinationSystemId)) &&
    (item.checkpointedAt === undefined || item.checkpointedAt === null ||
      (typeof item.checkpointedAt === "string" && Number.isFinite(Date.parse(item.checkpointedAt)))) &&
    Array.isArray(item.log) && item.log.length <= 30 &&
    item.log.every(entry => entry && typeof entry.time === "string" && typeof entry.message === "string");
}

export function addStationCheckpoint(state, location = state?.location) {
  if (!state || typeof state !== "object" || Array.isArray(state) || !Object.hasOwn(SYSTEMS, location)) return state;
  const base = { ...state, location };
  const history = Array.isArray(state.stationCheckpoints)
    ? state.stationCheckpoints.filter(validCheckpoint).slice(-3).map(checkpointSnapshot) : [];
  const snapshot = checkpointSnapshot(base);
  if (history.length && history[history.length - 1].location === location) history[history.length - 1] = snapshot;
  else history.push(snapshot);
  return { ...base, stationCheckpoints: history.slice(-3) };
}

export function listStationSavePoints(state) {
  if (!state || typeof state !== "object" || Array.isArray(state)) return [];
  return (Array.isArray(state.stationCheckpoints) ? state.stationCheckpoints : [])
    .filter(validCheckpoint).slice(-3).reverse()
    .map(item => ({ ...item, cargo: { ...item.cargo }, log: item.log.map(entry => ({ ...entry })) }));
}

export function restoreStationSavePoint(state, index = 0) {
  if (!state || typeof state !== "object" || Array.isArray(state)) return state;
  const points = listStationSavePoints(state);
  if (!Number.isInteger(index) || index < 0 || index >= points.length) return state;
  const checkpoint = points[index];
  return {
    ...state, ...checkpoint,
    cargo: { ...checkpoint.cargo },
    log: checkpoint.log.map(item => ({ time: item.time, message: item.message })),
    stationCheckpoints: [...points].reverse()
  };
}

export function restoreLastStationCheckpoint(state) {
  return restoreStationSavePoint(state, 0);
}

export function createInitialState() {
  const initial = {
    credits: 500,
    location: "Greenhaven",
    plannedDestinationSystemId: null,
    cargo: { food: 0, machinery: 0 },
    shipShields: 100,
    shipHull: 100,
    capacity: CAPACITY,
    trips: 0,
    log: [entry("Welcome aboard. Your freighter is docked at Greenhaven. Find a trade route and make your first credits.")],
    dockingComputerInstalled: false,
    criminality: 0,
    stationCheckpoints: [],
    savedAt: null
  };
  initial.stationCheckpoints = [checkpointSnapshot(initial)];
  return initial;
}

function result(state, error = null) {
  return { state, error };
}

export function buyCommodity(state, commodity, quantity = 1) {
  if (!validCommodity(commodity)) return result(state, "That commodity is not available.");
  if (!Number.isInteger(quantity) || quantity < 1) return result(state, "Choose a valid quantity.");
  const price = SYSTEMS[state.location].prices[commodity];
  if (totalCargo(state.cargo) + quantity > state.capacity) return result(state, "Not enough free cargo space.");
  const cost = price * quantity;
  if (cost > state.credits) return result(state, "You do not have enough credits for that purchase.");
  const next = {
    ...state,
    credits: state.credits - cost,
    cargo: { ...state.cargo, [commodity]: state.cargo[commodity] + quantity },
    log: [entry(`Bought ${quantity} ${COMMODITIES[commodity].name.toLowerCase()} for ₡${cost.toLocaleString()}.`), ...state.log].slice(0, 30)
  };
  return result(next);
}

export function installDockingComputer(state) {
  if (state.dockingComputerInstalled === true) return result(state, "Docking computer is already installed.");
  if (state.credits < DOCKING_COMPUTER_PRICE) return result(state, "You do not have enough credits for the docking computer.");
  return result({
    ...state,
    credits: state.credits - DOCKING_COMPUTER_PRICE,
    dockingComputerInstalled: true,
    log: [entry(`Installed docking computer upgrade for ₡${DOCKING_COMPUTER_PRICE}.`), ...state.log].slice(0, 30)
  });
}

export function sellCommodity(state, commodity, quantity = 1) {
  if (!validCommodity(commodity)) return result(state, "That commodity is not available.");
  if (!Number.isInteger(quantity) || quantity < 1) return result(state, "Choose a valid quantity.");
  if (quantity > state.cargo[commodity]) return result(state, "You do not have that much cargo to sell.");
  const revenue = SYSTEMS[state.location].prices[commodity] * quantity;
  const next = {
    ...state,
    credits: state.credits + revenue,
    cargo: { ...state.cargo, [commodity]: state.cargo[commodity] - quantity },
    log: [entry(`Sold ${quantity} ${COMMODITIES[commodity].name.toLowerCase()} for ₡${revenue.toLocaleString()}.`), ...state.log].slice(0, 30)
  };
  return result(next);
}

export function travelTo(state, destination, { eventRoll = Math.random(), effectRoll = Math.random() } = {}) {
  if (!Object.hasOwn(SYSTEMS, destination) || destination === state.location) return result(state, "That destination is not available.");
  let next = { ...state, location: destination, trips: state.trips + 1, cargo: { ...state.cargo } };
  let event = null;
  if (eventRoll < 0.2) {
    if (effectRoll < 0.5) {
      const fee = Math.min(10, next.credits);
      next.credits -= fee;
      event = `A customs inspection delayed your arrival. Port fees: ₡${fee}.`;
    } else {
      const loaded = Object.keys(next.cargo).filter(key => next.cargo[key] > 0);
      if (loaded.length) {
        const commodity = loaded[effectRoll < 0.75 ? 0 : loaded.length - 1];
        next.cargo[commodity] -= 1;
        event = `Turbulence damaged one unit of ${COMMODITIES[commodity].name.toLowerCase()}.`;
      } else {
        const fee = Math.min(10, next.credits);
        next.credits -= fee;
        event = `Rough passage caused minor repairs costing ₡${fee}.`;
      }
    }
  }
  const message = event ? `Arrived at ${destination}. ${event}` : `Arrived safely at ${destination}. No travel incident.`;
  next.log = [entry(message), ...state.log].slice(0, 30);
  return { state: next, error: null, event };
}

export function cargoUsed(state) {
  return totalCargo(state.cargo);
}

export function saveGame(state, storage, saveKey = "starfarer-save-v1") {
  storage.setItem(saveKey, JSON.stringify({ ...state, savedAt: new Date().toISOString() }));
}

export function loadGame(storage, saveKey = "starfarer-save-v1") {
  try {
    const raw = storage.getItem(saveKey);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw);
    const validSave = parsed && typeof parsed === "object" && !Array.isArray(parsed) &&
      Object.hasOwn(SYSTEMS, parsed.location) &&
      Number.isSafeInteger(parsed.credits) && parsed.credits >= 0 &&
      parsed.cargo && typeof parsed.cargo === "object" && !Array.isArray(parsed.cargo) &&
      Number.isSafeInteger(parsed.cargo.food) && Number.isSafeInteger(parsed.cargo.machinery) &&
      parsed.cargo.food >= 0 && parsed.cargo.machinery >= 0 &&
      parsed.cargo.food + parsed.cargo.machinery <= CAPACITY &&
      Number.isSafeInteger(parsed.trips) && parsed.trips >= 0 &&
      (parsed.savedAt === undefined || parsed.savedAt === null || (typeof parsed.savedAt === "string" && Number.isFinite(Date.parse(parsed.savedAt)))) &&
      (parsed.criminality === undefined || (Number.isFinite(parsed.criminality) && parsed.criminality >= 0 && parsed.criminality <= 100)) &&
      (parsed.shipShields === undefined || (Number.isFinite(parsed.shipShields) && parsed.shipShields >= 0 && parsed.shipShields <= 100)) &&
      (parsed.shipHull === undefined || (Number.isFinite(parsed.shipHull) && parsed.shipHull >= 0 && parsed.shipHull <= 100)) &&
      (parsed.plannedDestinationSystemId === undefined || parsed.plannedDestinationSystemId === null || Object.hasOwn(SYSTEMS, parsed.plannedDestinationSystemId));
    if (!validSave) return createInitialState();

    const safeLog = Array.isArray(parsed.log)
      ? parsed.log.slice(0, 30).filter(item => item && typeof item.time === "string" && typeof item.message === "string")
        .map(item => ({ time: item.time.slice(0, 32), message: item.message.slice(0, 300) }))
      : createInitialState().log;
    const migrated = {
      ...createInitialState(),
      location: parsed.location,
      plannedDestinationSystemId: parsed.plannedDestinationSystemId ?? null,
      credits: parsed.credits,
      cargo: { food: parsed.cargo.food, machinery: parsed.cargo.machinery },
      shipShields: Number.isFinite(parsed.shipShields) ? parsed.shipShields : 100,
      shipHull: Number.isFinite(parsed.shipHull) ? parsed.shipHull : 100,
      trips: parsed.trips,
      dockingComputerInstalled: parsed.dockingComputerInstalled === true,
      criminality: Number.isFinite(parsed.criminality) ? parsed.criminality : 0,
      log: safeLog,
      capacity: CAPACITY,
      savedAt: parsed.savedAt ?? null
    };
    const checkpoints = Array.isArray(parsed.stationCheckpoints) && parsed.stationCheckpoints.length <= 3
      ? parsed.stationCheckpoints.filter(validCheckpoint).slice(-3).map(item => ({
        location: item.location,
        credits: item.credits,
        cargo: { food: item.cargo.food, machinery: item.cargo.machinery },
        shipShields: Number.isFinite(item.shipShields) ? item.shipShields : 100,
        shipHull: Number.isFinite(item.shipHull) ? item.shipHull : 100,
        capacity: CAPACITY,
        trips: item.trips,
        log: item.log.map(entry => ({ time: entry.time.slice(0, 32), message: entry.message.slice(0, 300) })),
        dockingComputerInstalled: item.dockingComputerInstalled === true,
        criminality: Number.isFinite(item.criminality) ? item.criminality : 0,
        plannedDestinationSystemId: item.plannedDestinationSystemId ?? null,
        checkpointedAt: item.checkpointedAt ?? null
      }))
      : [];
    migrated.criminality = Number.isFinite(parsed.criminality) ? parsed.criminality : 0;
    migrated.stationCheckpoints = checkpoints.length ? checkpoints : [checkpointSnapshot(migrated)];
    return migrated;
  } catch {
    return createInitialState();
  }
}
