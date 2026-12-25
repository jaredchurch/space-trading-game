import { createFlightState, getSignedForwardSpeed, stepFlight, toggleFlightAssist } from "./simulation/flight-model.js";
import { createFixedStepLoop } from "./simulation/fixed-step-loop.js";
import { createFlightInput } from "./input/flight-input.js";
import { createFlightScene } from "./rendering/flight-scene.js";
import { getStationNavigation, SYSTEM_ENVIRONMENTS, SYSTEM_PLANETS, SYSTEM_TRADE_STATIONS, constrainToSunSurface } from "./navigation/system-world.js";
import { createSolarHeatState, updateSolarHeat } from "./simulation/solar-heat.js";
import { DOCKING_PORT, createDockingState, getDockingGuidance, getDockingLimits, setDockingTolerance, updateDocking, validateFlightState } from "./simulation/docking-model.js";
import { createDockingComputerState, engageDockingComputer, disengageDockingComputer, setDockingComputerEquipment, setDockingComputerFailureProbability, updateDockingComputer } from "./simulation/docking-computer.js";
import * as THREE from "three";
import { COMBAT_DEFAULTS, createCombatTuning } from "./simulation/combat-config.js";
import { createShipDefence, applyShipDamage, rechargeShields } from "./simulation/ship-defence.js";
import { createWeaponState, stepWeapon } from "./simulation/weapon-model.js";
import { createCriminality, decayCriminality } from "./simulation/criminality-model.js";
import { createLocalWorld, stepLocalWorld } from "./simulation/local-world.js";
import { SYSTEM_TRAFFIC_PROFILES } from "./simulation/traffic-profile.js";
import { getSweptSphereCollision, collisionImpactDamage } from "./simulation/collision-model.js";
import { getPlanetProximity, intersectsPlanetSweep } from "./simulation/planet-hazard.js";
import { findForwardTarget } from "./simulation/combat-targeting.js";
import { projectScannerContact, scannerViewAngle, isInsideScannerViewVolume, SCANNER_CONFIG } from "./simulation/scanner-model.js";
import { resolvePlayerShot, applyNpcAttack } from "./gameplay/combat-service.js";
import { createCombatWorldView } from "./rendering/combat-world-view.js";
import { createCombatHud } from "./rendering/combat-hud.js";

function distanceToSegment(point, start, end) {
  const segment = end.clone().sub(start);
  const lengthSq = segment.lengthSq();
  if (lengthSq <= 0) return point.distanceTo(start);
  const t = THREE.MathUtils.clamp(point.clone().sub(start).dot(segment) / lengthSq, 0, 1);
  return point.distanceTo(start.clone().addScaledVector(segment, t));
}

function createHitSound() {
  let context = null;
  return {
    activate() {
      try {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return;
        if (!context) context = new AudioContextClass();
        if (context.state === "suspended") context.resume().catch(() => {});
      } catch { /* Sound is optional; gameplay must never depend on audio support. */ }
    },
    hit() {
      if (!context || context.state !== "running") return;
      try {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const now = context.currentTime;
        oscillator.type = "triangle";
        oscillator.frequency.setValueAtTime(760, now);
        oscillator.frequency.exponentialRampToValueAtTime(430, now + 0.11);
        gain.gain.setValueAtTime(0.12, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(now);
        oscillator.stop(now + 0.14);
      } catch { /* Ignore transient audio-device failures. */ }
    },
    dispose() {
      if (context && context.state !== "closed") context.close().catch(() => {});
      context = null;
    }
  };
}

function makeElement(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createNavigationOverlay(host, systemId = "Greenhaven", plannedDestinationId = null, onCameraSelect = () => {}, onFireChange = () => {}) {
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
  const viewVolume = makeElement("i", "radar-view-volume");
  radar.append(viewVolume);
  const objectMarkers = new Map();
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
  const alignment = makeElement("div", "dock-alignment-visual");
  alignment.setAttribute("aria-label", "Visual docking alignment");
  const scope = makeElement("div", "dock-alignment-scope");
  scope.setAttribute("aria-hidden", "true");
  scope.append(makeElement("i", "dock-alignment-axis-x"), makeElement("i", "dock-alignment-axis-y"));
  const targetMarker = makeElement("i", "dock-alignment-target");
  const shipMarker = makeElement("i", "dock-alignment-ship");
  scope.append(targetMarker, shipMarker);
  const corrections = makeElement("div", "dock-corrections");
  const positionCue = makeElement("span", "dock-correction", "POSITION · HOLD");
  const attitudeCue = makeElement("span", "dock-correction", "ATTITUDE · HOLD");
  const speedCue = makeElement("span", "dock-correction", "SPEED · HOLD");
  const driftCue = makeElement("span", "dock-correction", "DRIFT · SAFE");
  corrections.append(positionCue, attitudeCue, speedCue, driftCue);
  alignment.append(scope, corrections);
  docking.append(alignment);
  const bottomHud = makeElement("div", "flight-bottom-hud");
  bottomHud.setAttribute("aria-label", "Flight status and ship systems");
  let activeDockingComputer = null;
  const computerWarning = makeElement("button", "docking-computer-warning", "");
  computerWarning.type = "button";
  computerWarning.hidden = true;
  computerWarning.setAttribute("aria-label", "Docking computer warning; activate to acknowledge");
  computerWarning.addEventListener("click", () => {
    if (!activeDockingComputer?.faultMessage) return;
    activeDockingComputer.faultMessage = null;
    if (activeDockingComputer.phase === "FAULT" || activeDockingComputer.phase === "ABORTED") {
      activeDockingComputer.phase = "STANDBY";
    }
    computerWarning.hidden = true;
  });
  const speedReadout = makeElement("div", "flight-speed-readout");
  speedReadout.setAttribute("role", "img");
  speedReadout.setAttribute("aria-label", "Forward velocity 0.0 units per second");
  const speedTitle = makeElement("strong", "velocity-chart-title", "VELOCITY");
  const speedTrack = makeElement("div", "velocity-chart-track");
  const speedNegative = makeElement("span", "velocity-chart-negative");
  const speedPositive = makeElement("span", "velocity-chart-positive");
  const speedZero = makeElement("i", "velocity-chart-zero");
  const speedFill = makeElement("i", "velocity-chart-fill");
  speedTrack.append(speedNegative, speedPositive, speedZero, speedFill);
  const speedScale = makeElement("div", "velocity-chart-scale");
  speedScale.append(makeElement("span", "", "−180"), makeElement("span", "", "0"), makeElement("span", "", "+180 u/s"));
  speedReadout.append(speedTitle, speedTrack, speedScale);
  bottomHud.append(scanner, speedReadout);
  const reticle = makeElement("div", "flight-hud-reticle", "＋");
  reticle.setAttribute("aria-hidden", "true");
  reticle.dataset.targeting = "none";
  const controls = document.querySelector(".flight-controls");
  const controlActions = controls?.querySelector(":scope > div");
  const fullscreen = makeElement("button", "flight-fullscreen-button", "⛶ FULL SCREEN");
  fullscreen.type = "button";
  fullscreen.setAttribute("aria-label", "Enter full-screen flight view");
  fullscreen.setAttribute("aria-pressed", "false");
  fullscreen.disabled = !host.requestFullscreen || !document.exitFullscreen;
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
    fullscreen.setAttribute("aria-pressed", String(active));
  };
  document.addEventListener("fullscreenchange", updateFullscreenLabel);
  const cameraControls = makeElement("div", "flight-camera-controls");
  cameraControls.setAttribute("role", "group");
  cameraControls.setAttribute("aria-label", "Flight camera view");
  const cameraOptions = [
    ["forward", "1 FWD", "Forward view"],
    ["backward", "2 BACK", "Backward view"],
    ["left", "3 LEFT", "Left view"],
    ["right", "4 RIGHT", "Right view"]
  ];
  const cameraButtons = new Map();
  for (const [mode, label, accessibleName] of cameraOptions) {
    const button = makeElement("button", "flight-camera-select", label);
    button.type = "button";
    button.dataset.view = mode;
    button.setAttribute("aria-label", accessibleName);
    button.setAttribute("aria-pressed", String(mode === "forward"));
    button.addEventListener("click", () => {
      onCameraSelect(mode);
      for (const [key, item] of cameraButtons) item.setAttribute("aria-pressed", String(key === mode));
    });
    cameraButtons.set(mode, button);
    cameraControls.append(button);
  }
  const fireButton = makeElement("button", "flight-fire-button", "FIRE · HOLD");
  fireButton.type = "button";
  fireButton.setAttribute("aria-label", "Hold to fire weapons");
  fireButton.setAttribute("aria-pressed", "false");
  const setFiring = active => {
    onFireChange(active);
    fireButton.setAttribute("aria-pressed", String(active));
    fireButton.textContent = active ? "FIRING · RELEASE" : "FIRE · HOLD";
  };
  const onFirePointerDown = event => {
    if (event.button !== 0) return;
    event.preventDefault();
    setFiring(true);
    try { fireButton.setPointerCapture?.(event.pointerId); } catch { /* Pointer capture is optional; firing has already started. */ }
  };
  const onFirePointerEnd = () => setFiring(false);
  fireButton.addEventListener("pointerdown", onFirePointerDown);
  window.addEventListener("pointerup", onFirePointerEnd);
  window.addEventListener("pointercancel", onFirePointerEnd);
  fireButton.addEventListener("pointerup", onFirePointerEnd);
  fireButton.addEventListener("pointercancel", onFirePointerEnd);
  fireButton.addEventListener("lostpointercapture", onFirePointerEnd);
  fireButton.addEventListener("contextmenu", event => event.preventDefault());
  controlActions?.append(cameraControls, fireButton, fullscreen);
  overlay.append(direction, planned, docking, bottomHud, computerWarning, reticle, controls);
  host.append(overlay);

  const distance = details.querySelector("small");
  distance.id = "station-distance";
  return {
    update(navigation, guidance, dockingState, dockingComputer, objects = [], playerPosition = null, playerOrientation = null, speed = 0, cameraView = "forward", cameraFov = 72, cameraAspect = 1.6) {
      activeDockingComputer = dockingComputer;
      computerWarning.hidden = !dockingComputer.faultMessage;
      computerWarning.textContent = dockingComputer.faultMessage
        ? `${dockingComputer.faultMessage} · CLICK TO ACKNOWLEDGE`
        : "";
      const inverseOrientation = playerOrientation ? playerOrientation.clone().invert() : null;
      const verticalHalfFov = THREE.MathUtils.clamp(cameraFov / 2, 1, 80);
      const safeAspect = THREE.MathUtils.clamp(cameraAspect, 0.5, 3);
      const horizontalHalfFov = THREE.MathUtils.radToDeg(Math.atan(
        Math.tan(THREE.MathUtils.degToRad(verticalHalfFov)) * safeAspect
      ));
      const frustumHalfWidth = THREE.MathUtils.clamp(
        50 * Math.tan(THREE.MathUtils.degToRad(horizontalHalfFov)), 8, 48
      );
      viewVolume.style.transform = `translate(-50%,-50%) rotate(${scannerViewAngle(cameraView)}deg)`;
      viewVolume.style.clipPath = `polygon(46% 50%,54% 50%,${50 + frustumHalfWidth}% 0,${50 - frustumHalfWidth}% 0)`;
      viewVolume.dataset.view = cameraView;
      const activeObjectIds = new Set();
      for (const object of objects) {
        if (!object?.id || !object.position || !playerPosition || !inverseOrientation) continue;
        const relative = new THREE.Vector3(
          object.position.x - playerPosition.x,
          object.position.y - playerPosition.y,
          object.position.z - playerPosition.z
        );
        const range = relative.length();
        const kind = object.scannerKind ?? object.kind ?? object.type ?? "object";
        const existingMarker = objectMarkers.get(object.id);
        const isPrimaryStation = kind === "station" && object.primary === true;
        const retentionRange = existingMarker ? SCANNER_CONFIG.retentionRange : SCANNER_CONFIG.range;
        // Keep the player's primary station plotted at the scanner edge at any distance.
        if (range > retentionRange && !isPrimaryStation) continue;
        relative.applyQuaternion(inverseOrientation);
        const projection = projectScannerContact(relative);
        if (!projection) continue;
        let marker = existingMarker;
        if (!marker) {
          marker = makeElement("span", "radar-contact-wrap");
          marker.append(makeElement("i", "radar-contact-stem"), makeElement("i", "radar-contact-dot"));
          radar.append(marker);
          objectMarkers.set(object.id, marker);
        }
        marker.className = `radar-contact-wrap radar-contact-${kind}${kind === "npc" ? " radar-npc-contact" : ""}${isPrimaryStation ? " radar-primary-station" : ""}`;
        marker.dataset.kind = kind;
        marker.dataset.primary = String(isPrimaryStation);
        marker.dataset.role = object.role ?? "";
        marker.dataset.altitude = projection.altitude;
        marker.style.left = `${projection.left}%`;
        marker.style.top = `${projection.top}%`;
        const stem = marker.firstElementChild;
        const dot = marker.lastElementChild;
        stem.style.top = `${Math.min(0, -projection.altitudeOffset)}px`;
        stem.style.height = `${Math.abs(projection.altitudeOffset)}px`;
        dot.style.top = `${-projection.altitudeOffset}px`;
        const inView = isInsideScannerViewVolume(relative, cameraView, { horizontalHalfFov, verticalHalfFov });
        marker.dataset.inView = String(inView);
        marker.dataset.state = object.disabled ? "disabled" : String(object.state ?? "contact").toLowerCase();
        const label = object.name ?? (kind === "npc" ? `${object.role ?? "SHIP"} SHIP`
          : kind === "asteroid" ? "ASTEROID"
          : kind === "station" ? "STATION"
          : kind === "planet" ? "PLANET"
          : kind === "star" ? "STAR" : "OBJECT");
        const altitudeLabel = projection.altitude === "level" ? "LEVEL" : projection.altitude.toUpperCase();
        const contactStatus = object.disabled ? " · DISABLED" : object.state === "LOOT" ? " · LOOTING" : "";
        marker.title = `${label.toUpperCase()}${contactStatus} · ${Math.round(range)} u · ${altitudeLabel}${inView ? " · IN VIEW" : ""}`;
        activeObjectIds.add(object.id);
      }
      for (const [id, marker] of objectMarkers) {
        if (!activeObjectIds.has(id)) { marker.remove(); objectMarkers.delete(id); }
      }
      bearing.textContent =
        `BEARING ${navigation.bearingDegrees}° · RANGE ${navigation.distance.toLocaleString()} u`;
      const safeSpeed = Number.isFinite(speed) ? Math.max(-180, Math.min(180, speed)) : 0;
      const speedPercent = Math.abs(safeSpeed) / 180 * 50;
      speedFill.style.width = String(speedPercent) + "%";
      speedFill.style.left = safeSpeed >= 0 ? "50%" : "calc(50% - " + speedPercent + "%)";
      speedFill.dataset.direction = safeSpeed > 0.1 ? "forward" : safeSpeed < -0.1 ? "reverse" : "stationary";
      speedReadout.setAttribute("aria-label", "Forward velocity " + (Number.isFinite(speed) ? speed.toFixed(1) : "0.0") + " units per second");
      distance.textContent = `${navigation.distance.toLocaleString()} u`;
      arrow.style.transform = `rotate(${navigation.bearingDegrees}deg)`;
      direction.dataset.bearing = String(navigation.bearingDegrees);
      // Use true 3D port range: guidance.distance clamps behind-port values to zero.
      const dockingRange = Math.hypot(guidance.lateral, guidance.vertical, guidance.planeDistance);
      docking.hidden = dockingRange > 600 || guidance.planeDistance <= 0;
      overlay.querySelector("#dock-distance").textContent = `PORT RANGE ${guidance.distance.toLocaleString()} u`;
      overlay.querySelector("#dock-roll").textContent = `ROLL ${guidance.roll.toFixed(1)}°`;
      overlay.querySelector("#dock-pitch").textContent = `PITCH ${guidance.pitch.toFixed(1)}°`;
      overlay.querySelector("#dock-yaw").textContent = `YAW ${guidance.yaw.toFixed(1)}°`;
      overlay.querySelector("#dock-speed").textContent = `APPROACH ${guidance.approachSpeed.toFixed(1)} u/s · DRIFT ${guidance.lateralSpeed.toFixed(1)}`;
      overlay.querySelector("#dock-position").textContent = `OFFSET X ${guidance.lateral.toFixed(1)} · Y ${guidance.vertical.toFixed(1)}`;
      const limits = getDockingLimits(dockingState);
      const corridorSafe = Math.abs(guidance.lateral) <= limits.lateral && Math.abs(guidance.vertical) <= limits.vertical;
      overlay.querySelector("#dock-corridor").textContent = corridorSafe ? "CORRIDOR SAFE" : "CORRECT POSITION";
      const clamp = value => Math.max(-1, Math.min(1, value));
      shipMarker.style.left = `${50 + clamp(guidance.lateral / limits.lateral) * 42}%`;
      shipMarker.style.top = `${50 - clamp(guidance.vertical / limits.vertical) * 42}%`;
      alignment.dataset.state = corridorSafe ? "safe" : "adjust";
      const positionCorrections = [];
      if (Math.abs(guidance.lateral) > 1.5) positionCorrections.push(guidance.lateral > 0 ? "← MOVE LEFT" : "MOVE RIGHT →");
      if (Math.abs(guidance.vertical) > 1.5) positionCorrections.push(guidance.vertical > 0 ? "↓ MOVE DOWN" : "MOVE UP ↑");
      positionCue.textContent = positionCorrections.join(" · ") || "POSITION · CENTRED";
      const attitudeCorrections = [];
      if (Math.abs(guidance.yaw) > 2.5) attitudeCorrections.push(guidance.yaw > 0 ? "YAW LEFT" : "YAW RIGHT");
      if (Math.abs(guidance.pitch) > 2.5) attitudeCorrections.push(guidance.pitch > 0 ? "PITCH DOWN" : "PITCH UP");
      if (Math.abs(guidance.roll) > 2.5) attitudeCorrections.push(guidance.roll > 0 ? "ROLL LEFT" : "ROLL RIGHT");
      attitudeCue.textContent = attitudeCorrections.join(" · ") || "ATTITUDE · ALIGNED";
      speedCue.textContent = guidance.approachSpeed > limits.approachSpeed
        ? "REDUCE APPROACH SPEED"
        : guidance.approachSpeed <= 0 ? "INCREASE APPROACH SPEED" : "SPEED · SAFE";
      driftCue.textContent = guidance.lateralSpeed > limits.lateralSpeed
        ? "COUNTER LATERAL DRIFT" : "DRIFT · SAFE";
      overlay.querySelector("#computer-phase").textContent = `COMPUTER ${dockingComputer.phase}`;
      overlay.querySelector("#computer-reliability").textContent = `RELIABILITY ${100 - dockingComputer.failureProbability}%`;
      overlay.querySelector("#dock-status").textContent = dockingComputer.faultMessage || dockingState.message;
      overlay.dataset.docked = String(dockingState.status === "docked");
    },
    addControl(control) { controlActions?.append(control); },
    setTargeting(target, autoAimValid = false) {
      const actor = target?.actor;
      const role = actor?.kind === "asteroid" ? "ASTEROID"
        : actor?.kind === "station" ? "STATION"
        : actor?.kind === "planet" ? "PLANET"
        : actor?.kind === "star" ? "STAR"
        : actor?.role?.toUpperCase() ?? "CONTACT";
      reticle.dataset.targeting = autoAimValid ? "locked" : target ? "acquired" : "none";
      reticle.dataset.label = autoAimValid ? `AUTO-AIM · ${role}` : target ? `TARGET · ${role}` : "";
      reticle.title = autoAimValid ? `Target acquired · auto-aim valid · ${Math.round(target.distance)} u` : target ? `Target acquired · ${Math.round(target.distance)} u` : "No target acquired";
    },
    setCameraView(mode) {
      for (const [key, button] of cameraButtons) button.setAttribute("aria-pressed", String(key === mode));
    },
    setPlannedDestination(name) {
      planned.textContent = `PLANNED JUMP: ${name ? name.toUpperCase() : "NONE"}`;
    },
    setSystemName(name) {
      contactName.textContent = `${name.toUpperCase()} STATION`;
      direction.querySelector("strong").textContent = `${name.toUpperCase()} STATION`;
    },
    dispose() {
      if (document.fullscreenElement === host && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
      document.removeEventListener("fullscreenchange", updateFullscreenLabel);
      setFiring(false);
      for (const marker of objectMarkers.values()) marker.remove();
      objectMarkers.clear();
      fireButton.removeEventListener("pointerdown", onFirePointerDown);
      window.removeEventListener("pointerup", onFirePointerEnd);
      window.removeEventListener("pointercancel", onFirePointerEnd);
      fireButton.removeEventListener("pointerup", onFirePointerEnd);
      fireButton.removeEventListener("pointercancel", onFirePointerEnd);
      fireButton.removeEventListener("lostpointercapture", onFirePointerEnd);
      fullscreen.remove();
      overlay.remove();
      if (controls) document.querySelector("#flight-panel")?.append(controls);
    }
  };
}

export function startFlight({ systemId = "Greenhaven", plannedDestinationId = null, dockingComputerEquipped = false, dockingComputerFailureProbability = 2, dockingTolerancePercent = 125, testMode = false, combatTuning: tuningInput = {}, criminalityValue = 0, shipShields = 100, shipHull = 100, onFlightReady = () => {}, onDocked = () => {}, onJump = () => null, onDestroyed = () => {} } = {}) {
  const host = document.querySelector("#flight-view");
  if (!host) return null;
  const status = document.querySelector("#flight-speed");
  const assistButton = document.querySelector("#flight-assist");
  const state = createFlightState();
  const input = createFlightInput(window);
  const view = createFlightScene(host, systemId);
  view.ship.visible = false;
  const cameraViewRotations = Object.freeze({
    forward: new THREE.Quaternion(),
    backward: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI),
    left: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2),
    right: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2)
  });
  const cameraKeys = Object.freeze({ Digit1: "forward", Digit2: "backward", Digit3: "left", Digit4: "right" });
  let cameraView = "forward";
  let combatTuning = createCombatTuning(testMode ? tuningInput : {});
  const playerDefence = createShipDefence({
    shield: testMode ? COMBAT_DEFAULTS.maxShield * combatTuning.playerStartShield / 100 : shipShields,
    hull: testMode ? COMBAT_DEFAULTS.maxHull * combatTuning.playerStartHull / 100 : shipHull
  });
  if (playerDefence.shield < playerDefence.maxShield) playerDefence.lastDamageAt = 0;
  const weapon = createWeaponState({
    ...COMBAT_DEFAULTS.weapon,
    shotsPerSecond: combatTuning.weapon.shotsPerSecond,
    coolingPerSecond: combatTuning.weapon.coolingPerSecond
  });
  const criminality = createCriminality(criminalityValue);
  const solarHeat = createSolarHeatState();
  let planet = SYSTEM_PLANETS[systemId] ?? SYSTEM_PLANETS.Greenhaven;
  let tradeStations = SYSTEM_TRADE_STATIONS[systemId] ?? SYSTEM_TRADE_STATIONS.Greenhaven;
  const hitSound = createHitSound();
  const world = createLocalWorld(testMode ? (systemId === "Ironfall" ? 1338 : 1337) : null);
  const combatView = createCombatWorldView(view.scene);
  const playerActor = { id: "player", kind: "player", position: state.position, defence: playerDefence, criminality: criminality.value };
  const collisionCooldowns = new Map();
  let destructionNotified = false;
  const launchFrame = getDockingGuidance(state, view.station);
  state.position.copy(launchFrame.portPosition).addScaledVector(launchFrame.outward, DOCKING_PORT.safeRecoveryDistance);
  const awayFromStation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
  state.orientation.copy(launchFrame.portOrientation).multiply(awayFromStation);
  state.velocity.copy(launchFrame.portVelocity);
  onFlightReady(state);
  const navigationHud = createNavigationOverlay(
    host, systemId, plannedDestinationId,
    mode => { cameraView = mode; },
    active => { input.setFire(active); if (active) hitSound.activate(); }
  );
  // Build ship systems after the bottom HUD exists so the panel is mounted inside it.
  const combatHud = createCombatHud(host);
  const dockingState = createDockingState({ tolerancePercent: dockingTolerancePercent });
  const dockingComputer = createDockingComputerState({ equipped: dockingComputerEquipped, failureProbability: dockingComputerFailureProbability });

  dockingState.previousPlaneDistance = DOCKING_PORT.safeRecoveryDistance;
  dockingState.previousShipPosition = state.position.clone();
  let lastDockingStatus = null;
  let frameHook = null;
  let dockNotified = false;

  const update = dt => {
    let computerInput = null;
    if (dockingComputer.engaged) computerInput = updateDockingComputer(dockingComputer, state, view.station, dockingState);
    const controls = computerInput || input.read();
    const previousPosition = state.position.clone();
    let sunSurfaceImpactSpeed = 0;
    if (dockingState.status !== "docked" && !computerInput?.fault) {
      stepFlight(state, controls, dt);
      // Keep the rendered ship outside the star's photosphere, but still register
      // a physical impact so the surface cannot act as a harmless trampoline.
      const incomingSpeed = state.velocity.length();
      if (constrainToSunSurface(state.position, state.velocity, SYSTEM_ENVIRONMENTS[systemId].sun)) {
        sunSurfaceImpactSpeed = incomingSpeed;
      }
    }
    // Thermal simulation continues while docked or paused by a docking-computer
    // fault, so residual heat always dissipates once the ship is safely distant.
    const sun = SYSTEM_ENVIRONMENTS[systemId].sun;
    const sunCentre = new THREE.Vector3(sun.position.x, sun.position.y, sun.position.z);
    updateSolarHeat(solarHeat, state.position.distanceTo(sunCentre), sun.radius, dt);
    if (computerInput?.fault) dockingState.message = dockingComputer.faultMessage;
    if (computerInput?.abort) {
      // Stop in place without moving the ship or resetting its position.
      state.velocity.set(0, 0, 0);
      state.angularVelocity.set(0, 0, 0);
    }

    const now = world.elapsed + dt;
    if (sunSurfaceImpactSpeed > 0) {
      const sunDamage = collisionImpactDamage(sunSurfaceImpactSpeed);
      if (sunDamage > 0) {
        applyShipDamage(playerDefence, sunDamage, now);
        combatView.explosion(state.position, 0xffd58a);
      }
    }
    const planetProximity = getPlanetProximity(state.position, state.velocity, planet);
    if (!playerDefence.destroyed && intersectsPlanetSweep(previousPosition, state.position, planet)) {
      applyShipDamage(playerDefence, playerDefence.maxShield + playerDefence.maxHull, now);
      combatView.explosion(state.position, 0xff5d55);
    }
    if (solarHeat.temperature >= 100 && !playerDefence.destroyed) {
      applyShipDamage(playerDefence, playerDefence.maxShield + playerDefence.maxHull, now);
    }
    decayCriminality(criminality, dt, undefined, now);
    playerActor.criminality = criminality.value;
    rechargeShields(playerDefence, dt, now);
    const stationPosition = view.station.position;
    const tradeRouteEnd = new THREE.Vector3(tradeStations[1].position.x, tradeStations[1].position.y, tradeStations[1].position.z);
    const asteroidFieldCentre = new THREE.Vector3(4400, 0, -5200);
    const npcEvents = stepLocalWorld(world, playerActor, dt, combatTuning, now, {
      stationPosition,
      tradeRouteEnd,
      stations: tradeStations,
      nearTradeRoute: distanceToSegment(state.position, stationPosition, tradeRouteEnd) < 1400,
      nearAsteroidField: state.position.distanceTo(asteroidFieldCentre) < 3200,
      trafficProfile: SYSTEM_TRAFFIC_PROFILES[systemId] ?? SYSTEM_TRAFFIC_PROFILES.Greenhaven,
      playerForward: new THREE.Vector3(0, 0, -1).applyQuaternion(state.orientation)
    });
    for (const event of npcEvents) {
      if (event.type !== "attack") continue;
      const target = event.targetId === "player" ? playerActor : world.npcs.find(actor => actor.id === event.targetId);
      const attacker = world.npcs.find(actor => actor.id === event.attackerId);
      if (!target || !attacker) continue;
      combatView.beam(attacker.position, target.position, attacker.role === "police" ? 0x7db7ff : 0xff8874);
      const outcome = applyNpcAttack(target, event.damage, now, attacker);
      if (outcome.destroyed) combatView.explosion(target.position, target.kind === "player" ? 0xff5d55 : 0xffa16b);
    }

    const collisionBodies = [
      ...world.asteroids,
      ...world.npcs.map(npc => ({ ...npc, radius: npc.collisionRadius ?? 24 })),
      ...tradeStations.map(station => ({
        ...station, kind: "station", radius: 190, velocity: { x: 0, y: 0, z: 0 }
      }))
    ];
    const activeCollisionIds = new Set(collisionBodies.map(body => body.id));
    for (const id of collisionCooldowns.keys()) {
      if (!activeCollisionIds.has(id)) collisionCooldowns.delete(id);
    }
    for (const body of collisionBodies) {
      const impact = getSweptSphereCollision(previousPosition, state.position, body, 12, dt);
      if (!impact) continue;
      const lastImpact = collisionCooldowns.get(body.id) ?? -Infinity;
      if (now - lastImpact < 1.5) continue;
      const bodyVelocity = body.velocity && Number.isFinite(body.velocity.x) &&
        Number.isFinite(body.velocity.y) && Number.isFinite(body.velocity.z)
        ? new THREE.Vector3(body.velocity.x, body.velocity.y, body.velocity.z)
        : new THREE.Vector3();
      const relativeSpeed = state.velocity.clone().sub(bodyVelocity).length();
      const damage = collisionImpactDamage(relativeSpeed);
      if (damage > 0) {
        applyShipDamage(playerDefence, damage, now);
        if (body.defence && body.kind !== "station") applyShipDamage(body.defence, damage, now);
        const colour = body.kind === "asteroid" ? 0xffc978
          : body.kind === "npc" ? 0xff9c72 : 0xff8068;
        combatView.explosion(impact.point, colour);
      }
      collisionCooldowns.set(body.id, now);
    }

    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(state.orientation).normalize();
    // Weapons follow the selected camera, so a backward/side view fires in that direction
    // without changing the freighter's actual orientation or flight controls.
    const aimForward = new THREE.Vector3(0, 0, -1)
      .applyQuaternion(cameraViewRotations[cameraView])
      .applyQuaternion(state.orientation)
      .normalize();
    const shot = stepWeapon(weapon, dt, Boolean(controls.fire));
    if (shot.fired) {
      const origin = { x: state.position.x, y: state.position.y, z: state.position.z };
      const actors = [...world.npcs, ...world.asteroids];
      const outcome = resolvePlayerShot({
        player: playerActor, weapon, actors, forward: aimForward,
        criminality, tuning: combatTuning, now
      });
      const direction = outcome.direction;
      const hit = Boolean(outcome.target && outcome.hit?.applied > 0);
      const end = hit
        ? outcome.target.position
        : { x: origin.x + direction.x * weapon.range, y: origin.y + direction.y * weapon.range, z: origin.z + direction.z * weapon.range };
      combatView.beam(origin, end, hit ? (outcome.target?.role === "pirate" ? 0xff8874 : 0x8ce8ff) : 0x8796a5);
      combatHud.tracer(hit ? (outcome.target?.role === "pirate" ? "#ff8874" : "#8ce8ff") : "#8796a5");
      combatHud.shotResult(hit);
      if (hit) hitSound.hit();
      if (outcome.hit?.destroyed) combatView.explosion(outcome.target.position, outcome.target.kind === "asteroid" ? 0xffc978 : 0xff9c72);
    }

    const visibleActors = [...world.npcs, ...world.asteroids];
    const targetableObjects = [
      ...visibleActors,
      ...tradeStations.map(station => ({ ...station, kind: "station", radius: 190 })),
      { ...planet, kind: "planet" },
      { id: `${systemId}-primary-star`, name: "Primary Star", kind: "star",
        position: SYSTEM_ENVIRONMENTS[systemId].sun.position, radius: SYSTEM_ENVIRONMENTS[systemId].sun.radius }
    ];
    const acquiredTarget = findForwardTarget(state.position, aimForward, targetableObjects, {
      range: combatTuning.weapon.targetRange,
      toleranceDegrees: combatTuning.weapon.orientationTolerance
    });
    combatView.sync(world);
    combatView.stepEffects(dt);
    navigationHud.setTargeting(acquiredTarget, Boolean(acquiredTarget));
    combatHud.update(playerDefence, weapon, criminality, visibleActors, acquiredTarget, Boolean(controls.fire), solarHeat.temperature, planetProximity);
    if (playerDefence.destroyed && !destructionNotified) {
      destructionNotified = true;
      loop.stop();
      onDestroyed({ systemId, criminality: criminality.value });
      return;
    }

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
    view.camera.quaternion.copy(state.orientation).multiply(cameraViewRotations[cameraView]);
    view.updateTravel(state.position, state.velocity, dt);
    const navigation = getStationNavigation(state.position, state.orientation, view.station.position);
    const guidance = getDockingGuidance(state, view.station);
    navigationHud.update(navigation, guidance, dockingState, dockingComputer, targetableObjects, state.position, state.orientation, getSignedForwardSpeed(state), cameraView, view.camera.fov, view.camera.aspect);
    computerButton.hidden = !dockingComputer.equipped;
    computerButton.textContent = dockingComputer.engaged ? "DISENGAGE DOCKING COMPUTER" : "ENGAGE DOCKING COMPUTER";
    computerButton.disabled = !dockingComputer.engaged && (Math.hypot(guidance.lateral, guidance.vertical, guidance.planeDistance) > 600 || guidance.planeDistance <= 0 || dockingState.status === "docked");
    computerButton.dataset.phase = dockingComputer.phase;
    computerButton.title = dockingComputer.faultMessage || `Reliability ${100 - dockingComputer.failureProbability}% · ${dockingComputer.phase}`;
    frameHook?.(state);
  };
  const render = () => {
    view.render();
    status.textContent = `VELOCITY  ${getSignedForwardSpeed(state).toFixed(1)} u/s`;
  };
  const computerButton = makeElement("button", "flight-computer-button", "ENGAGE DOCKING COMPUTER");
  computerButton.type = "button";
  computerButton.hidden = !dockingComputer.equipped;
  computerButton.addEventListener("click", () => {
    if (dockingComputer.engaged) disengageDockingComputer(dockingComputer);
    else { const result = engageDockingComputer(dockingComputer, state, view.station, dockingState); if (!result.ok) computerButton.title = result.error; }
  });
  navigationHud.addControl(computerButton);
  const loop = createFixedStepLoop({ update, render });

  const toggleAssist = () => {
    const enabled = toggleFlightAssist(state);
    assistButton.textContent = `FLIGHT ASSIST: ${enabled ? "ON" : "OFF"}`;
    assistButton.setAttribute("aria-pressed", String(enabled));
  };
  assistButton.addEventListener("click", toggleAssist);
  const resetForArrival = arrivalPosition => {
    world.npcs.length = 0;
    world.asteroids.length = 0;
    collisionCooldowns.clear();
    combatView.sync(world);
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
    if ((event.code === "KeyF" || event.code === "Space") && !event.repeat && dockingState.status !== "docked") hitSound.activate();
    if (event.code === "Space" && dockingState.status === "docked") {
      event.preventDefault();
      input.clear();
      const frame = getDockingGuidance(state, view.station);
      state.position.copy(frame.portPosition).addScaledVector(frame.outward, DOCKING_PORT.safeRecoveryDistance);
      state.orientation.copy(frame.portOrientation).multiply(awayFromStation);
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
    if (cameraKeys[event.code]) {
      event.preventDefault();
      cameraView = cameraKeys[event.code];
      navigationHud.setCameraView(cameraView);
    }
    if (event.code === "KeyX" && !event.repeat) {
      event.preventDefault();
      toggleAssist();
    }
    if (event.code === "KeyJ" && !event.repeat) {
      event.preventDefault();
      const jump = onJump();
      if (jump?.ok && jump.arrivalPosition) {
        systemId = jump.systemId;
        view.setSystem(jump.systemId);
        planet = SYSTEM_PLANETS[jump.systemId] ?? SYSTEM_PLANETS.Greenhaven;
        tradeStations = SYSTEM_TRADE_STATIONS[jump.systemId] ?? SYSTEM_TRADE_STATIONS.Greenhaven;
        world.stations = tradeStations;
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
    setDockingTolerance(value) { return setDockingTolerance(dockingState, value); },
    setCombatTuning(value) {
      if (!testMode) return combatTuning;
      combatTuning = createCombatTuning(value);
      // Starting defence values are applied only when a new flight session is created.
      // Changing them mid-flight must not refill shields, repair hull or destroy the active ship.
      weapon.shotsPerSecond = combatTuning.weapon.shotsPerSecond;
      weapon.coolingPerSecond = combatTuning.weapon.coolingPerSecond;
      return combatTuning;
    },
    combat: { defence: playerDefence, weapon, criminality, world },
    view,
    setCamera(camera) { view.setActiveCamera(camera); },
    setFrameHook(callback) { frameHook = callback; },
    resetForArrival,
    dispose() {
      loop.stop();
      input.dispose();
      assistButton.removeEventListener("click", toggleAssist);
      navigationHud.dispose();
      hitSound.dispose();
      combatHud.dispose();
      combatView.dispose();
      computerButton.removeEventListener("click", () => {});
      computerButton.remove();
      computerButton.onclick = null;
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("visibilitychange", onVisibility);
      view.dispose();
    }
  };
}
