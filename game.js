import { SYSTEMS, COMMODITIES, createInitialState, buyCommodity, sellCommodity, travelTo, cargoUsed, saveGame, loadGame } from "./game-core.js";

const $ = id => document.getElementById(id);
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
let travelling = false;
let docked = false;
let toastTimer;

function notify(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("show"), 2400);
}

function persist() {
  try {
    saveGame(state, storage, saveKey);
    $("save-status").textContent = "AUTO-SAVE ON";
  } catch {
    $("save-status").textContent = "SAVE UNAVAILABLE";
  }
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
  return `<article class="market-item">
    <div><div class="commodity-name"><span class="commodity-icon">${details.icon}</span>${details.name}</div><div class="commodity-price">₡${price.toLocaleString()} <span class="muted">/ unit</span></div></div>
    <div class="commodity-actions">
      <button class="button button-secondary" aria-label="Buy ${buyQty} ${details.name}" data-action="buy" data-commodity="${commodity}" data-quantity="${buyQty}" ${buyQty < 1 || travelling || !docked ? "disabled" : ""}>Buy ${buyQty || "—"}</button>
      <button class="button button-secondary" aria-label="Sell ${sellQty} ${details.name}" data-action="sell" data-commodity="${commodity}" data-quantity="${sellQty}" ${sellQty < 1 || travelling || !docked ? "disabled" : ""}>Sell ${sellQty || "—"}</button>
    </div>
  </article>`;
}

function render() {
  const system = SYSTEMS[state.location];
  const destination = state.location === "Greenhaven" ? "Ironfall" : "Greenhaven";
  const target = SYSTEMS[destination];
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
  $("travel-button").innerHTML = `Launch for ${destination} <span>→</span>`;
  $("flight-status").textContent = travelling ? "IN TRANSIT" : docked ? "DOCKED" : "IN FLIGHT";
  $("travel-button").disabled = travelling || !docked;
  $("new-game").disabled = travelling;
  $("travel-progress").hidden = !travelling;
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
}

function applyTrade(operation, commodity, quantity) {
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
  if (!button || travelling || !docked) return;
  applyTrade(button.dataset.action, button.dataset.commodity, Number(button.dataset.quantity));
});

$("travel-button").addEventListener("click", () => {
  if (travelling || !docked) return;
  travelling = true;
  render();
  window.setTimeout(() => {
    const destination = state.location === "Greenhaven" ? "Ironfall" : "Greenhaven";
    const outcome = travelTo(state, destination);
    state = outcome.state;
    travelling = false;
    render();
    notify(outcome.event || `Docked at ${destination}.`);
  }, 2200);
});

$("new-game").addEventListener("click", () => {
  if (travelling) return;
  if (!window.confirm("Start a new game? Your saved progress will be replaced.")) return;
  state = createInitialState();
  try { window.localStorage.removeItem(saveKey); } catch {}
  render();
  notify("New flight started at Greenhaven.");
});

$("clear-log").addEventListener("click", () => {
  state = { ...state, log: [] };
  render();
});

window.addEventListener("starfarer:docking-state", event => {
  const nextDocked = event.detail?.status === "docked";
  if (nextDocked === docked) return;
  docked = nextDocked;
  render();
  notify(docked ? "Docking clamps engaged. Station services available." : "Undocked. Station services locked.");
});

render();
if (state.savedAt) $("save-status").textContent = "SAVED GAME RESTORED";
