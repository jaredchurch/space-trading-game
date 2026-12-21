import { SYSTEMS, COMMODITIES, createInitialState, buyCommodity, sellCommodity, cargoUsed, saveGame, loadGame, installDockingComputer, DOCKING_COMPUTER_PRICE, addStationCheckpoint, restoreLastStationCheckpoint,
  listStationSavePoints, restoreStationSavePoint } from "./game-core.js";
import { createGameSession, planDestination, launch, completeDocking, attachShipState, canUseStationServices, restoreStationCheckpoint } from "./src/app/game-session.js";
import { prepareHyperspaceJump } from "./src/navigation/hyperspace-jump.js";

const $ = id => document.getElementById(id);
const appRoot = $("app-root");
const fullscreenToggle = $("fullscreen-toggle");

function updateFullscreenControl() {
  const active = document.fullscreenElement === appRoot;
  fullscreenToggle.textContent = active ? "× EXIT FULL SCREEN" : "⛶ FULL SCREEN";
  fullscreenToggle.setAttribute("aria-label", active ? "Exit full-screen mode" : "Enter full-screen mode");
}
fullscreenToggle?.addEventListener("click", async () => {
  try {
    if (document.fullscreenElement === appRoot) await document.exitFullscreen();
    else if (!document.fullscreenElement && appRoot?.requestFullscreen) await appRoot.requestFullscreen();
  } catch {
    fullscreenToggle.title = "Full-screen mode is unavailable in this browser";
  }
});
document.addEventListener("fullscreenchange", updateFullscreenControl);
const escapeHTML = value => String(value).replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);
const isTestMode = window.location.pathname.split("/").includes("test");
const saveKey = isTestMode ? "starfarer-test-save-v1" : "starfarer-save-v1";
const storage = {
  getItem: key => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value)
};
let state = loadGame(storage, saveKey);
let session = restoreStationCheckpoint(state);
let flight = null;
let toastTimer;

function notify(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("show"), 2400);
}

function persist() {
  if (!canUseStationServices(session)) return;
  try {
    state = { ...state, plannedDestinationSystemId: session.plannedDestinationSystemId };
    state = addStationCheckpoint(state, session.currentSystemId);
    saveGame(state, storage, saveKey);
    $("save-status").textContent = "AUTO-SAVE ON";
  } catch {
    $("save-status").textContent = "SAVE UNAVAILABLE";
  }
}

function renderSavePoints() {
  const list = $("save-points-list");
  const points = listStationSavePoints(state);
  if (!points.length) {
    list.innerHTML = "<li class=\\"save-point-empty\\">No station save points are available yet.</li>";
    return;
  }
  list.innerHTML = points.map((point, index) => {
    const timestamp = point.checkpointedAt && Number.isFinite(Date.parse(point.checkpointedAt))
      ? new Date(point.checkpointedAt).toLocaleString() : "Date unavailable";
    const cargo = Object.entries(point.cargo).filter(([, amount]) => amount > 0)
      .map(([name, amount]) => `${name} ${amount}`).join(" · ") || "Empty cargo hold";
    return `<li class="save-point-item">
      <div class="save-point-details">
        <strong>${escapeHTML(point.location)}</strong>
        <span>${escapeHTML(timestamp)}</span>
        <small>₡${point.credits.toLocaleString()} · ${point.trips} trips · ${escapeHTML(cargo)}</small>
      </div>
      <button class="button button-secondary" type="button" data-restore-save-point="${index}">RESTORE</button>
    </li>`;
  }).join("");
}

function tradeCard(commodity) {
  const details = COMMODITIES[commodity];
  const price = SYSTEMS[state.location].prices[commodity];
  const quantity = state.cargo[commodity];
  const free = state.capacity - cargoUsed(state);
  const affordable = Math.floor(state.credits / price);
  const maxBuy = Math.max(0, Math.min(free, affordable));
  const buyQty = Math.min(5, maxBuy);
  const sellQty = Math.min(5, quantity);
  const services = canUseStationServices(session);
  return `<article class="market-item">
    <div><div class="commodity-name"><span class="commodity-icon">${details.icon}</span>${details.name}</div><div class="commodity-price">₡${price.toLocaleString()} <span class="muted">/ unit</span></div></div>
    <div class="commodity-actions">
      <button class="button button-secondary" aria-label="Buy ${buyQty} ${details.name}" data-action="buy" data-commodity="${commodity}" data-quantity="${buyQty}" ${buyQty < 1 || !services ? "disabled" : ""}>Buy ${buyQty || "—"}</button>
      <button class="button button-secondary" aria-label="Sell ${sellQty} ${details.name}" data-action="sell" data-commodity="${commodity}" data-quantity="${sellQty}" ${sellQty < 1 || !services ? "disabled" : ""}>Sell ${sellQty || "—"}</button>
    </div>
  </article>`;
}

function render() {
  const system = SYSTEMS[state.location];
  const destination = session.plannedDestinationSystemId || (state.location === "Greenhaven" ? "Ironfall" : "Greenhaven");
  const target = SYSTEMS[destination];
  const stationMode = canUseStationServices(session);
  $("flight-panel").hidden = stationMode;
  $("game-grid").hidden = !stationMode;
  $("intro").hidden = !stationMode;
  $("command-strip").hidden = !stationMode;
  $("bottom-bar").hidden = !stationMode;
  $("current-location").textContent = state.location;
  $("credits").textContent = `₡${state.credits.toLocaleString()}`;
  $("cargo-used").textContent = `${cargoUsed(state)} / ${state.capacity} units`;
  $("trips").textContent = state.trips;
  $("system-name").textContent = system.name;
  $("system-description").textContent = system.description;
  $("system-facts").innerHTML = [
    ["ECONOMY", system.economy], ["GOVERNMENT", system.government],
    ["SECURITY", system.security], ["PIRACY", system.piracy],
    ["TECH LEVEL", system.technology]
  ].map(([label, value]) => `<div class="fact"><span>${label}</span><strong>${value}</strong></div>`).join("");
  $("destination-name").textContent = destination;
  $("destination-summary").textContent = target.destinationSummary;
  $("travel-button").textContent = "LAUNCH";
  const upgrade = $("docking-computer-upgrade");
  if (upgrade) {
    upgrade.hidden = isTestMode;
    upgrade.textContent = state.dockingComputerInstalled ? "DOCKING COMPUTER INSTALLED" : `INSTALL DOCKING COMPUTER · ₡${DOCKING_COMPUTER_PRICE}`;
    upgrade.disabled = state.dockingComputerInstalled || !stationMode || state.credits < DOCKING_COMPUTER_PRICE;
  }
  $("flight-status").textContent = stationMode ? "DOCKED" : "IN FLIGHT";
  $("travel-button").disabled = !stationMode;
  $("new-game").disabled = !stationMode;
  $("market-list").innerHTML = Object.keys(COMMODITIES).map(tradeCard).join("");
  $("cargo-capacity-label").textContent = `${cargoUsed(state)} / ${state.capacity} UNITS`;
  $("cargo-list").innerHTML = Object.keys(COMMODITIES).filter(key => state.cargo[key] > 0).map(key =>
    `<div class="cargo-row"><span>${COMMODITIES[key].name}</span><span>${state.cargo[key]} units</span></div>`
  ).join("") || '<p class="empty-cargo">Your hold is empty. Time to find a profitable cargo.</p>';
  $("cargo-meter-fill").className = `fill-${cargoUsed(state)}`;
  $("activity-log").innerHTML = state.log.map(item =>
    `<li><span class="log-time">${escapeHTML(item.time)}</span>${escapeHTML(item.message)}</li>`
  ).join("");
  persist();
  renderSavePoints();
}

function applyTrade(operation, commodity, quantity) {
  if (!canUseStationServices(session)) return;
  const outcome = operation === "buy"
    ? buyCommodity(state, commodity, quantity)
    : sellCommodity(state, commodity, quantity);
  if (outcome.error) notify(outcome.error);
  else {
    state = outcome.state;
    notify(operation === "buy" ? "Cargo purchased." : "Cargo sold.");
    render();
  }
}

$("market-list").addEventListener("click", event => {
  const button = event.target.closest("button[data-action]");
  if (!button || !canUseStationServices(session)) return;
  applyTrade(button.dataset.action, button.dataset.commodity, Number(button.dataset.quantity));
});

$("travel-button").addEventListener("click", event => {
  if (!canUseStationServices(session) || flight) return;
  const destination = session.plannedDestinationSystemId || (state.location === "Greenhaven" ? "Ironfall" : "Greenhaven");
  const planned = planDestination(session, destination);
  if (!planned.ok) return notify(planned.error);
  session = planned.session;
  // Save the validated route while still docked; persist() intentionally
  // refuses writes once the flight transition has begun.
  persist();
  const next = launch(session);
  if (!next.ok) return notify(next.error);
  session = next.session;
  // Request fullscreen immediately within the launch gesture, before rendering work.
  try {
    if (appRoot?.requestFullscreen && !document.fullscreenElement) appRoot.requestFullscreen().catch(() => {});
  } catch {}
  render();
  if (typeof window.startStarfarerFlight !== "function") {
    session = completeDocking(session).session;
    render();
    return notify("Flight renderer is unavailable. Station services remain available.");
  }
  try {
    flight = window.startStarfarerFlight({
    systemId: session.currentSystemId,
    plannedDestinationId: session.plannedDestinationSystemId,
    criminalityValue: state.criminality ?? 0,
    shipShields: state.shipShields ?? 100,
    shipHull: state.shipHull ?? 100,
    dockingComputerEquipped: !isTestMode && state.dockingComputerInstalled,
    onFlightReady: shipState => { session = attachShipState(session, shipState); },
    onDocked: () => {
      state = { ...state, criminality: flight?.combat?.criminality?.value ?? state.criminality ?? 0,
        shipShields: flight?.combat?.defence?.shield ?? state.shipShields ?? 100,
        shipHull: flight?.combat?.defence?.hull ?? state.shipHull ?? 100
      };
      state = addStationCheckpoint(state, session.currentSystemId);
      const result = completeDocking(session);
      if (!result.ok) return;
      session = result.session;
      const finished = flight;
      flight = null;
      finished?.dispose();
      render();
      notify("Docking clamps engaged. Station services available.");
    },
    onDestroyed: () => {
      const finished = flight;
      flight = null;
      finished?.dispose();
      state = restoreLastStationCheckpoint(loadGame(storage, saveKey));
      session = restoreStationCheckpoint(state);
      render();
      notify("Ship destroyed. Returned to the last saved station checkpoint.");
    },
    onJump: () => {
      const outcome = prepareHyperspaceJump({ session, state });
      if (!outcome.ok) {
        notify(`${outcome.error} Jump cancelled.`);
        return null;
      }
      state = outcome.state;
      session = outcome.session;
      render();
      notify(outcome.event || `Arrived in ${outcome.systemId}. Locate the station and dock manually.`);
      return { ok: true, systemId: outcome.systemId, arrivalPosition: outcome.arrivalPosition };
    }
    });
  } catch (error) {
    flight = null;
    session = completeDocking(session).session;
    render();
    notify("Flight could not start. Station services remain available.");
    console.error("Starfarer launch failed", error);
    return;
  }
  render();
  notify("Launch successful. Fly to the station and dock manually.");
});

$("save-points").addEventListener("click", () => {
  if (!canUseStationServices(session)) return;
  renderSavePoints();
  $("save-points-dialog").showModal();
});
$("save-points-close").addEventListener("click", () => $("save-points-dialog").close());
$("save-points-dialog").addEventListener("click", event => {
  if (event.target === $("save-points-dialog")) $("save-points-dialog").close();
});
$("save-points-list").addEventListener("click", event => {
  const button = event.target.closest("button[data-restore-save-point]");
  if (!button || !canUseStationServices(session)) return;
  const index = Number(button.dataset.restoreSavePoint);
  const point = listStationSavePoints(state)[index];
  if (!point || !window.confirm(`Restore the save point at ${point.location}? Progress since that checkpoint will be lost.`)) return;
  state = restoreStationSavePoint(state, index);
  session = restoreStationCheckpoint(state);
  try {
    saveGame(state, storage, saveKey);
    $("save-status").textContent = "SAVE POINT RESTORED";
  } catch {
    $("save-status").textContent = "SAVE UNAVAILABLE";
  }
  $("save-points-dialog").close();
  render();
  notify(`Save point restored at ${state.location}.`);
});

$("docking-computer-upgrade")?.addEventListener("click", () => {
  if (!canUseStationServices(session) || state.dockingComputerInstalled || state.credits < DOCKING_COMPUTER_PRICE) return;
  const outcome = installDockingComputer(state);
  if (outcome.error) return notify(outcome.error);
  state = outcome.state;
  render();
  notify("Docking computer installed. Fly close to a station before engaging it.");
});

$("new-game").addEventListener("click", () => {
  if (flight || !canUseStationServices(session)) return;
  if (!window.confirm("Start a new game? Your saved progress will be replaced.")) return;
  state = createInitialState();
  session = createGameSession();
  try { window.localStorage.removeItem(saveKey); } catch {}
  render();
  notify("New flight started at Greenhaven.");
});

$("clear-log").addEventListener("click", () => {
  if (!canUseStationServices(session)) return;
  state = { ...state, log: [] };
  render();
});

render();
if (state.savedAt) $("save-status").textContent = "SAVED GAME RESTORED";
