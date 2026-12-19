import { createFlightState, stepFlight, toggleFlightAssist } from "./simulation/flight-model.js";
import { createFixedStepLoop } from "./simulation/fixed-step-loop.js";
import { createFlightInput } from "./input/flight-input.js";
import { createFlightScene } from "./rendering/flight-scene.js";
import { getStationNavigation } from "./navigation/system-world.js";
import { DOCKING_PORT, createDockingState, getDockingGuidance, updateDocking, validateFlightState } from "./simulation/docking-model.js";
import { createDockingComputerState, engageDockingComputer, disengageDockingComputer, setDockingComputerEquipment, setDockingComputerFailureProbability, updateDockingComputer } from "./simulation/docking-computer.js";

function makeElement(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createNavigationOverlay(host, systemId = "Greenhaven", plannedDestinationId = null) {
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
  const contactName = makeElement("strong", "", `${systemId.toUpperCase()} STATION`);
  contactName.id = "scanner-contact-name";
  const bearing = makeElement("span", "", "BEARING 0° · RANGE 2,800 u");
  bearing.id = "scanner-bearing";
  scanner.append(title, radar, contactName, bearing);

  const planned = makeElement("div", "flight-destination", `PLANNED JUMP: ${plannedDestinationId ? plannedDestinationId.toUpperCase() : "NONE"}`);
  const direction = makeElement("div", "station-direction");
  direction.setAttribute("aria-label", "Station direction and distance");
  const arrow = makeElement("span", "station-arrow", "▲");
  const details = makeElement("span", "");
  details.append(
    makeElement("strong", "", `${systemId.toUpperCase()} STATION`),
    makeElement("small", "", "2,800 u")
  );
  direction.append(arrow, details);
  const docking = makeElement("section", "docking-panel");
  docking.setAttribute("aria-label", "Docking alignment guidance");
  docking.innerHTML = `<strong>DOCKING GUIDANCE</strong><span id="dock-distance">PORT RANGE 2,580 u</span><span id="dock-roll">ROLL 0°</span><span id="dock-pitch">PITCH 0°</span><span id="dock-yaw">YAW 0°</span><span id="dock-position">OFFSET X 0 · Y 0</span><span id="dock-corridor">CORRIDOR CHECK</span><span id="dock-speed">APPROACH 0 u/s · DRIFT 0</span><span id="computer-phase">COMPUTER STANDBY</span><span id="computer-reliability">RELIABILITY 98%</span><span id="dock-status">LOCATE THE RECTANGULAR PORT</span>`;
  const reticle = makeElement("div", "flight-hud-reticle", "＋");
  reticle.setAttribute("aria-hidden", "true");
  const controls = makeElement("div", "flight-hud-controls",
    "W/S THRUST · SHIFT BOOST · ↑/↓ PITCH · ←/→ ROLL · A/D YAW · X ASSIST · J HYPERSPACE JUMP · C DOCKING COMPUTER · SPACE UNDOCK");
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
  overlay.append(scanner, direction, planned, docking, reticle, controls, fullscreen);
  host.append(overlay);

  const distance = details.querySelector("small");
  distance.id = "station-distance";
  return {
    update(navigation, guidance, dockingState, dockingComputer) {
      contact.style.left = `${50 + navigation.radarX * 37}%`;
      // Radar top is forward (-Z); a target ahead belongs at the top.
      contact.style.top = `${50 - navigation.radarY * 37}%`;
      bearing.textContent =
        `BEARING ${navigation.bearingDegrees}° · RANGE ${navigation.distance.toLocaleString()} u`;
      distance.textContent = `${navigation.distance.toLocaleString()} u`;
      arrow.style.transform = `rotate(${navigation.bearingDegrees}deg)`;
      direction.dataset.bearing = String(navigation.bearingDegrees);
      overlay.querySelector("#dock-distance").textContent = `PORT RANGE ${guidance.distance.toLocaleString()} u`;
      overlay.querySelector("#dock-roll").textContent = `ROLL ${guidance.roll.toFixed(1)}°`;
      overlay.querySelector("#dock-pitch").textContent = `PITCH ${guidance.pitch.toFixed(1)}°`;
      overlay.querySelector("#dock-yaw").textContent = `YAW ${guidance.yaw.toFixed(1)}°`;
      overlay.querySelector("#dock-speed").textContent = `APPROACH ${guidance.approachSpeed.toFixed(1)} u/s · DRIFT ${guidance.lateralSpeed.toFixed(1)}`;
      overlay.querySelector("#dock-position").textContent = `OFFSET X ${guidance.lateral.toFixed(1)} · Y ${guidance.vertical.toFixed(1)}`;
      const corridorSafe = Math.abs(guidance.lateral) <= DOCKING_PORT.width / 2 - DOCKING_PORT.shipHalfWidth && Math.abs(guidance.vertical) <= DOCKING_PORT.height / 2 - DOCKING_PORT.shipHalfHeight;
      overlay.querySelector("#dock-corridor").textContent = corridorSafe ? "CORRIDOR SAFE" : "CORRECT POSITION";
      overlay.querySelector("#computer-phase").textContent = `COMPUTER ${dockingComputer.phase}`;
      overlay.querySelector("#computer-reliability").textContent = `RELIABILITY ${100 - dockingComputer.failureProbability}%`;
      overlay.querySelector("#dock-status").textContent = dockingState.message;
      overlay.dataset.docked = String(dockingState.status === "docked");
    },
    setPlannedDestination(name) {
      planned.textContent = `PLANNED JUMP: ${name ? name.toUpperCase() : "NONE"}`;
    },
    setSystemName(name) {
      contactName.textContent = `${name.toUpperCase()} STATION`;
      direction.querySelector("strong").textContent = `${name.toUpperCase()} STATION`;
    },
    dispose() { document.removeEventListener("fullscreenchange", updateFullscreenLabel); overlay.remove(); }
  };
}

export function startFlight({ systemId = "Greenhaven", plannedDestinationId = null, dockingComputerEquipped = false, dockingComputerFailureProbability = 2, onFlightReady = () => {}, onDocked = () => {}, onJump = () => null } = {}) {
  const host = document.querySelector("#flight-view");
  if (!host) return null;
  const status = document.querySelector("#flight-speed");
  const assistButton = document.querySelector("#flight-assist");
  const state = createFlightState();
  const input = createFlightInput(window);
  const view = createFlightScene(host, systemId);
  view.ship.visible = false;
  const launchFrame = getDockingGuidance(state, view.station);
  state.position.copy(launchFrame.portPosition).addScaledVector(launchFrame.outward, DOCKING_PORT.safeRecoveryDistance);
  state.orientation.copy(launchFrame.portOrientation);
  state.velocity.copy(launchFrame.portVelocity);
  onFlightReady(state);
  const navigationHud = createNavigationOverlay(host, systemId, plannedDestinationId);
  const dockingState = createDockingState();
  const dockingComputer = createDockingComputerState({ equipped: dockingComputerEquipped, failureProbability: dockingComputerFailureProbability });

  dockingState.previousPlaneDistance = DOCKING_PORT.safeRecoveryDistance;
  dockingState.previousShipPosition = state.position.clone();
  let lastDockingStatus = null;
  let frameHook = null;
  let dockNotified = false;

  const update = dt => {
    let computerInput = null;
    if (dockingComputer.engaged) computerInput = updateDockingComputer(dockingComputer, state, view.station, dockingState);
    if (dockingState.status !== "docked" && !computerInput?.fault) stepFlight(state, computerInput || input.read(), dt);
    if (computerInput?.fault) dockingState.message = dockingComputer.faultMessage;
    view.station.rotation.z += dt * DOCKING_PORT.stationAngularSpeed;
    if (!validateFlightState(state)) {
      state.position.set(0, 0, 0);
      state.velocity.set(0, 0, 0);
      state.orientation.identity();
      state.angularVelocity.set(0, 0, 0);
      dockingState.message = "FLIGHT STATE INVALID · SAFE RESET";
      dockingState.previousPlaneDistance = null;
      dockingState.previousShipPosition = null;
    }
    if (!computerInput?.fault) updateDocking(dockingState, state, view.station);
    if (lastDockingStatus !== dockingState.status) {
      lastDockingStatus = dockingState.status;
      window.dispatchEvent(new CustomEvent("starfarer:docking-state", { detail: { status: dockingState.status } }));
      if (dockingState.status === "docked" && !dockNotified) {
        dockNotified = true;
        onDocked();
        return;
      }
    }
    view.ship.position.copy(state.position);
    view.ship.quaternion.copy(state.orientation);
    view.camera.position.copy(state.position);
    view.camera.quaternion.copy(state.orientation);
    const navigation = getStationNavigation(state.position, state.orientation, view.station.position);
    const guidance = getDockingGuidance(state, view.station);
    navigationHud.update(navigation, guidance, dockingState, dockingComputer);
    computerButton.hidden = !dockingComputer.equipped;
    computerButton.textContent = dockingComputer.engaged ? "DISENGAGE DOCKING COMPUTER" : "ENGAGE DOCKING COMPUTER";
    computerButton.disabled = !dockingComputer.engaged && (guidance.distance > 600 || guidance.planeDistance <= 0 || dockingState.status === "docked");
    computerButton.dataset.phase = dockingComputer.phase;
    computerButton.title = dockingComputer.faultMessage || `Reliability ${100 - dockingComputer.failureProbability}% · ${dockingComputer.phase}`;
    frameHook?.(state);
  };
  const render = () => {
    view.render();
    status.textContent = `VELOCITY  ${state.velocity.length().toFixed(1)} u/s`;
  };
  const computerButton = makeElement("button", "flight-computer-button", "ENGAGE DOCKING COMPUTER");
  computerButton.type = "button";
  computerButton.hidden = !dockingComputer.equipped;
  computerButton.addEventListener("click", () => {
    if (dockingComputer.engaged) disengageDockingComputer(dockingComputer);
    else { const result = engageDockingComputer(dockingComputer, state, view.station, dockingState); if (!result.ok) computerButton.title = result.error; }
  });
  host.append(computerButton);
  const loop = createFixedStepLoop({ update, render });

  const toggleAssist = () => {
    const enabled = toggleFlightAssist(state);
    assistButton.textContent = `FLIGHT ASSIST: ${enabled ? "ON" : "OFF"}`;
    assistButton.setAttribute("aria-pressed", String(enabled));
  };
  assistButton.addEventListener("click", toggleAssist);
  const resetForArrival = arrivalPosition => {
    state.position.set(arrivalPosition.x, arrivalPosition.y, arrivalPosition.z);
    state.velocity.set(0, 0, 0);
    state.orientation.identity();
    state.angularVelocity.set(0, 0, 0);
    dockingState.status = "approach";
    dockingState.message = "ARRIVED IN OPEN SPACE · LOCATE THE STATION";
    dockingState.previousPlaneDistance = null;
    dockingState.previousShipPosition = null;
    dockNotified = false;
    lastDockingStatus = null;
  };
  const notifyDockingError = message => { computerButton.title = message; computerButton.dataset.error = "true"; };
  const onKeyDown = event => {
    if (event.code === "Space" && !event.repeat && dockingState.status === "docked") {
      event.preventDefault();
      const frame = getDockingGuidance(state, view.station);
      state.position.copy(frame.portPosition).addScaledVector(frame.outward, DOCKING_PORT.safeRecoveryDistance);
      state.velocity.copy(frame.portVelocity);
      state.angularVelocity.set(0, 0, 0);
      dockingState.status = "approach";
      dockingState.message = "UNDOCKED · CLEAR THE STATION";
      dockingState.previousPlaneDistance = DOCKING_PORT.safeRecoveryDistance;
      dockingState.previousShipPosition = state.position.clone();
    }
    if (event.code === "KeyC" && !event.repeat && dockingComputer.equipped) {
      event.preventDefault();
      if (dockingComputer.engaged) disengageDockingComputer(dockingComputer);
      else { const result = engageDockingComputer(dockingComputer, state, view.station, dockingState); if (!result.ok) notifyDockingError(result.error); }
    }
    if (event.code === "KeyX" && !event.repeat) {
      event.preventDefault();
      toggleAssist();
    }
    if (event.code === "KeyJ" && !event.repeat) {
      event.preventDefault();
      const jump = onJump();
      if (jump?.ok && jump.arrivalPosition) {
        view.setSystem(jump.systemId);
        navigationHud.setSystemName(jump.systemId);
        navigationHud.setPlannedDestination(null);
        resetForArrival(jump.arrivalPosition);
      }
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
    dockingState,
    dockingComputer,
    setDockingComputerEquipment(value) { setDockingComputerEquipment(dockingComputer, value); },
    setDockingComputerFailureProbability(value) { setDockingComputerFailureProbability(dockingComputer, value); },
    view,
    setCamera(camera) { view.setActiveCamera(camera); },
    setFrameHook(callback) { frameHook = callback; },
    resetForArrival,
    dispose() {
      loop.stop();
      input.dispose();
      assistButton.removeEventListener("click", toggleAssist);
      navigationHud.dispose();
      computerButton.removeEventListener("click", () => {});
      computerButton.remove();
      computerButton.onclick = null;
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("visibilitychange", onVisibility);
      view.dispose();
    }
  };
}
