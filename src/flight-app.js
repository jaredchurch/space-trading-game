import * as THREE from "three";
import { createFlightState, stepFlight, toggleFlightAssist } from "./simulation/flight-model.js";
import { createFixedStepLoop } from "./simulation/fixed-step-loop.js";
import { createFlightInput } from "./input/flight-input.js";
import { createFlightScene } from "./rendering/flight-scene.js";
import { getStationNavigation } from "./navigation/system-world.js";

function makeElement(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createNavigationOverlay(host) {
  const overlay = makeElement("div", "flight-hud");
  const scanner = makeElement("section", "scanner-panel");
  scanner.setAttribute("aria-label", "System scanner");
  const title = makeElement("div", "scanner-title");
  title.append(makeElement("span", "", "SYSTEM SCANNER"));
  title.append(makeElement("span", "", "● ACTIVE"));
  const radar = makeElement("div", "radar-scope");
  radar.setAttribute("aria-hidden", "true");
  radar.append(
    makeElement("i", "radar-axis radar-axis-x"),
    makeElement("i", "radar-axis radar-axis-y"),
    makeElement("i", "radar-ring radar-ring-inner"),
    makeElement("i", "radar-ring radar-ring-outer"),
    makeElement("i", "radar-player")
  );
  const contact = makeElement("i", "radar-contact");
  contact.id = "scanner-contact";
  radar.append(contact);
  const contactName = makeElement("strong", "", "GREENHAVEN STATION");
  contactName.id = "scanner-contact-name";
  const bearing = makeElement("span", "", "BEARING 0° · RANGE 2,800 u");
  bearing.id = "scanner-bearing";
  scanner.append(title, radar, contactName, bearing);

  const direction = makeElement("div", "station-direction");
  direction.setAttribute("aria-label", "Station direction and distance");
  const arrow = makeElement("span", "station-arrow", "▲");
  const details = makeElement("span", "");
  details.append(
    makeElement("strong", "", "GREENHAVEN STATION"),
    makeElement("small", "", "2,800 u")
  );
  direction.append(arrow, details);
  const reticle = makeElement("div", "flight-hud-reticle", "＋");
  reticle.setAttribute("aria-hidden", "true");
  const controls = makeElement("div", "flight-hud-controls",
    "W/S THRUST · SHIFT BOOST · ↑/↓ PITCH · ←/→ ROLL · A/D YAW · X ASSIST");
  const fullscreen = makeElement("button", "flight-fullscreen-button", "⛶ FULL SCREEN");
  fullscreen.type = "button";
  fullscreen.setAttribute("aria-label", "Enter full-screen flight view");
  fullscreen.addEventListener("click", async () => {
    try {
      if (document.fullscreenElement === host) await document.exitFullscreen();
      else if (!document.fullscreenElement && host.requestFullscreen) await host.requestFullscreen();
    } catch {
      fullscreen.title = "Full-screen mode is unavailable in this browser";
    }
  });
  const updateFullscreenLabel = () => {
    const active = document.fullscreenElement === host;
    fullscreen.textContent = active ? "× EXIT FULL SCREEN" : "⛶ FULL SCREEN";
    fullscreen.setAttribute("aria-label", active ? "Exit full-screen flight view" : "Enter full-screen flight view");
  };
  document.addEventListener("fullscreenchange", updateFullscreenLabel);
  overlay.append(scanner, direction, reticle, controls, fullscreen);
  host.append(overlay);

  const distance = details.querySelector("small");
  distance.id = "station-distance";
  return {
    update(navigation) {
      contact.style.left = `${50 + navigation.radarX * 37}%`;
      // Radar top is forward (-Z); a target ahead belongs at the top.
      contact.style.top = `${50 - navigation.radarY * 37}%`;
      bearing.textContent =
        `BEARING ${navigation.bearingDegrees}° · RANGE ${navigation.distance.toLocaleString()} u`;
      distance.textContent = `${navigation.distance.toLocaleString()} u`;
      arrow.style.transform = `rotate(${navigation.bearingDegrees}deg)`;
      direction.dataset.bearing = String(navigation.bearingDegrees);
    },
    dispose() { document.removeEventListener("fullscreenchange", updateFullscreenLabel); overlay.remove(); }
  };
}

export function startFlight() {
  const host = document.querySelector("#flight-view");
  if (!host) return null;
  const status = document.querySelector("#flight-speed");
  const assistButton = document.querySelector("#flight-assist");
  const state = createFlightState();
  const input = createFlightInput(window);
  const view = createFlightScene(host);
  view.ship.visible = false;
  const navigationHud = createNavigationOverlay(host);
  let frameHook = null;

  const update = dt => {
    stepFlight(state, input.read(), dt);
    view.ship.position.copy(state.position);
    view.ship.quaternion.copy(state.orientation);
    view.camera.position.copy(state.position);
    view.camera.quaternion.copy(state.orientation);
    const navigation = getStationNavigation(state.position, state.orientation, view.station.position);
    navigationHud.update(navigation);
    frameHook?.(state);
  };
  const render = () => {
    view.render();
    status.textContent = `VELOCITY  ${state.velocity.length().toFixed(1)} u/s`;
  };
  const loop = createFixedStepLoop({ update, render });

  const toggleAssist = () => {
    const enabled = toggleFlightAssist(state);
    assistButton.textContent = `FLIGHT ASSIST: ${enabled ? "ON" : "OFF"}`;
    assistButton.setAttribute("aria-pressed", String(enabled));
  };
  assistButton.addEventListener("click", toggleAssist);
  const onKeyDown = event => {
    if (event.code === "KeyX" && !event.repeat) {
      event.preventDefault();
      toggleAssist();
    }
    if (event.code === "Escape" && document.pointerLockElement) document.exitPointerLock();
  };
  window.addEventListener("keydown", onKeyDown);
  view.renderer.domElement.addEventListener("click", () => view.renderer.domElement.requestPointerLock?.());

  const onVisibility = () => {
    if (document.hidden) {
      input.clear();
      loop.suspend();
    }
  };
  document.addEventListener("visibilitychange", onVisibility);
  loop.start();

  return {
    state,
    view,
    setCamera(camera) { view.setActiveCamera(camera); },
    setFrameHook(callback) { frameHook = callback; },
    dispose() {
      loop.stop();
      input.dispose();
      navigationHud.dispose();
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("visibilitychange", onVisibility);
      view.dispose();
    }
  };
}
