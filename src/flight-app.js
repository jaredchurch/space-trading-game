import * as THREE from "three";
import { createFlightState, stepFlight, toggleFlightAssist } from "./simulation/flight-model.js";
import { createFixedStepLoop } from "./simulation/fixed-step-loop.js";
import { createFlightInput } from "./input/flight-input.js";
import { createFlightScene } from "./rendering/flight-scene.js";
import { getStationNavigation } from "./navigation/system-world.js";

function createNavigationOverlay(host) {
  const overlay = document.createElement("div");
  overlay.className = "flight-hud";
  overlay.innerHTML = `
    <section class="scanner-panel" aria-label="System scanner">
      <div class="scanner-title">SYSTEM SCANNER <span>● ACTIVE</span></div>
      <div class="radar-scope" aria-hidden="true">
        <i class="radar-axis radar-axis-x"></i><i class="radar-axis radar-axis-y"></i>
        <i class="radar-ring radar-ring-inner"></i><i class="radar-ring radar-ring-outer"></i>
        <i class="radar-player"></i><i class="radar-contact" id="scanner-contact"></i>
      </div>
      <strong id="scanner-contact-name">GREENHAVEN STATION</strong>
      <span id="scanner-bearing">BEARING 0° · RANGE 2,800 u</span>
    </section>
    <div class="station-direction" id="station-direction">
      <span class="station-arrow" id="station-arrow">▲</span>
      <span><strong>GREENHAVEN STATION</strong><small id="station-distance">2,800 u</small></span>
    </div>
    <div class="flight-hud-reticle" aria-hidden="true">＋</div>
  `;
  host.append(overlay);
  return {
    update(navigation) {
      const contact = overlay.querySelector("#scanner-contact");
      contact.style.left = `${50 + navigation.radarX * 37}%`;
      contact.style.top = `${50 + navigation.radarY * 37}%`;
      overlay.querySelector("#scanner-bearing").textContent =
        `BEARING ${navigation.bearingDegrees}° · RANGE ${navigation.distance.toLocaleString()} u`;
      overlay.querySelector("#station-distance").textContent = `${navigation.distance.toLocaleString()} u`;
      overlay.querySelector("#station-arrow").style.transform = `rotate(${navigation.bearingDegrees}deg)`;
      overlay.querySelector("#station-direction").dataset.bearing = String(navigation.bearingDegrees);
    },
    dispose() { overlay.remove(); }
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
