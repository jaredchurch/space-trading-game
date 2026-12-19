export const CAPACITY = 10;\nexport const DOCKING_COMPUTER_PRICE = 250;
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

export function createInitialState() {
  return {
    credits: 500,
    location: "Greenhaven",
    cargo: { food: 0, machinery: 0 },
    capacity: CAPACITY,
    trips: 0,
    log: [entry("Welcome aboard. Your freighter is docked at Greenhaven. Find a trade route and make your first credits.")],
    dockingComputerInstalled: false,
    savedAt: null
  };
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

export function installDockingComputer(state) {\n  if (state.dockingComputerInstalled === true) return result(state, "Docking computer is already installed.");\n  if (state.credits < DOCKING_COMPUTER_PRICE) return result(state, "You do not have enough credits for the docking computer.");\n  return result({\n    ...state,\n    credits: state.credits - DOCKING_COMPUTER_PRICE,\n    dockingComputerInstalled: true,\n    log: [entry(`Installed docking computer upgrade for ₡${DOCKING_COMPUTER_PRICE}.`), ...state.log].slice(0, 30)\n  });\n}\n\nexport function sellCommodity(state, commodity, quantity = 1) {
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
      (parsed.savedAt === undefined || parsed.savedAt === null || (typeof parsed.savedAt === "string" && Number.isFinite(Date.parse(parsed.savedAt))));
    if (!validSave) return createInitialState();

    const safeLog = Array.isArray(parsed.log)
      ? parsed.log.filter(item => item && typeof item.time === "string" && typeof item.message === "string")
        .slice(0, 30)
        .map(item => ({ time: item.time.slice(0, 32), message: item.message.slice(0, 300) }))
      : createInitialState().log;
    return { ...createInitialState(), ...parsed, dockingComputerInstalled: parsed.dockingComputerInstalled === true, log: safeLog, capacity: CAPACITY };
  } catch {
    return createInitialState();
  }
}
