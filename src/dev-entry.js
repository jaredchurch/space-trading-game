import "./flight.css";
import "./test-tools/tuning.css";
import { startFlight } from "./flight-app.js";
import { createChaseCamera } from "./test-tools/chase-camera.js";
import { createCombatTuning } from "./simulation/combat-config.js";

const testTuning = {
  equipped: false,
  failureProbability: 2,
  dockingTolerancePercent: 125,
  combat: createCombatTuning(),
  flight: null
};
const buildLabel = import.meta.env.VITE_TEST_BUILD_LABEL;
const appRoot = document.querySelector("#app-root");
if (buildLabel) {
  const banner = document.createElement("div");
  banner.className = "test-build-label";
  banner.textContent = buildLabel;
  appRoot?.append(banner);
}
const tuning = document.createElement("section");
tuning.className = "test-tuning-menu";
tuning.setAttribute("aria-label", "Test tuning");
const toggle = document.createElement("button");
toggle.className = "test-tuning-toggle";
toggle.type = "button";
toggle.textContent = "TEST TUNING ▸";
toggle.setAttribute("aria-expanded", "false");
const controls = document.createElement("div");
controls.className = "test-tuning-controls";
controls.hidden = true;
toggle.addEventListener("click", () => {
  const expanded = toggle.getAttribute("aria-expanded") !== "true";
  toggle.setAttribute("aria-expanded", String(expanded));
  controls.hidden = !expanded;
  toggle.textContent = expanded ? "TEST TUNING ▾" : "TEST TUNING ▸";
});

function addCheckbox(labelText, initial, onChange) {
  const label = document.createElement("label");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = initial;
  input.addEventListener("change", () => onChange(input.checked));
  label.append(input, document.createTextNode(` ${labelText}`));
  controls.append(label);
  return input;
}

function addSlider(labelText, min, max, step, initial, onChange, format = value => String(value)) {
  const label = document.createElement("label");
  label.append(document.createTextNode(labelText));
  const input = document.createElement("input");
  input.type = "range";
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(initial);
  const output = document.createElement("output");
  output.textContent = format(initial);
  input.addEventListener("input", () => {
    output.textContent = format(Number(input.value));
    onChange(Number(input.value));
  });
  label.append(input, output);
  controls.append(label);
  return input;
}

function updateCombat(patch) {
  testTuning.combat = createCombatTuning({ ...testTuning.combat, ...patch });
  testTuning.flight?.setCombatTuning(testTuning.combat);
}

const equipmentLabel = document.createElement("label");
const equipment = document.createElement("input");
equipment.type = "checkbox";
equipmentLabel.append(equipment, document.createTextNode(" Docking computer installed"));
controls.append(equipmentLabel);
const probabilityLabel = document.createElement("label");
probabilityLabel.append(document.createTextNode("Docking computer failure probability"));
const probability = document.createElement("input");
probability.type = "range";
probability.min = "0";
probability.max = "100";
probability.step = "1";
probability.value = String(testTuning.failureProbability);
const probabilityValue = document.createElement("output");
probabilityValue.textContent = "2%";
probabilityLabel.append(probability, probabilityValue);
controls.append(probabilityLabel);
const toleranceLabel = document.createElement("label");
toleranceLabel.append(document.createTextNode("Manual docking tolerance"));
const tolerance = document.createElement("input");
tolerance.type = "range";
tolerance.min = "100";
tolerance.max = "150";
tolerance.step = "1";
tolerance.value = String(testTuning.dockingTolerancePercent);
const toleranceValue = document.createElement("output");
toleranceValue.textContent = "125%";
toleranceLabel.append(tolerance, toleranceValue);
controls.append(toleranceLabel);

const combatHeading = document.createElement("strong");
combatHeading.className = "test-tuning-section";
combatHeading.textContent = "COMBAT & WORLD";
controls.append(combatHeading);
addSlider("NPC traffic density", 0, 100, 1, testTuning.combat.npcDensity, value => updateCombat({ npcDensity: value }), value => `${value}%`);
addSlider("Asteroid density", 0, 100, 1, testTuning.combat.asteroidDensity, value => updateCombat({ asteroidDensity: value }), value => `${value}%`);
addCheckbox("Spawn cargo ships", testTuning.combat.spawn.cargo, value => updateCombat({ spawn: { ...testTuning.combat.spawn, cargo: value } }));
addCheckbox("Spawn police ships", testTuning.combat.spawn.police, value => updateCombat({ spawn: { ...testTuning.combat.spawn, police: value } }));
addCheckbox("Spawn pirate ships", testTuning.combat.spawn.pirate, value => updateCombat({ spawn: { ...testTuning.combat.spawn, pirate: value } }));
addSlider("Player starting shields", 0, 100, 1, testTuning.combat.playerStartShield, value => updateCombat({ playerStartShield: value }), value => `${value}%`);
addSlider("Player starting hull", 0, 100, 1, testTuning.combat.playerStartHull, value => updateCombat({ playerStartHull: value }), value => `${value}%`);
addSlider("NPC starting shields (new ships)", 0, 100, 1, testTuning.combat.npcStartShield, value => updateCombat({ npcStartShield: value }), value => `${value}%`);
addSlider("NPC starting hull (new ships)", 0, 100, 1, testTuning.combat.npcStartHull, value => updateCombat({ npcStartHull: value }), value => `${value}%`);
addSlider("Weapon fire rate", 1, 12, 0.5, testTuning.combat.weapon.shotsPerSecond, value => updateCombat({ weapon: { ...testTuning.combat.weapon, shotsPerSecond: value } }), value => `${value.toFixed(1)} / sec`);
addSlider("Weapon cooling speed", 1, 60, 1, testTuning.combat.weapon.coolingPerSecond, value => updateCombat({ weapon: { ...testTuning.combat.weapon, coolingPerSecond: value } }), value => `${value} / sec`);
addSlider("Target acquisition range", 100, 3000, 50, testTuning.combat.weapon.targetRange, value => updateCombat({ weapon: { ...testTuning.combat.weapon, targetRange: value } }), value => `${value} u`);
addSlider("Target orientation tolerance", 0.1, 12, 0.1, testTuning.combat.weapon.orientationTolerance, value => updateCombat({ weapon: { ...testTuning.combat.weapon, orientationTolerance: value } }), value => `${value.toFixed(1)}°`);
addSlider("Auto-aim strength", 0, 1, 0.05, testTuning.combat.weapon.autoAimStrength, value => updateCombat({ weapon: { ...testTuning.combat.weapon, autoAimStrength: value } }), value => `${Math.round(value * 100)}%`);
const note = document.createElement("small");
note.textContent = "Session only. Player starting shield/hull apply to the next flight session; NPC starting strength applies to new ships. Weapon and targeting settings apply immediately.";
controls.append(note);
tuning.append(toggle, controls);
appRoot?.append(tuning);

equipment.addEventListener("change", () => {
  testTuning.equipped = equipment.checked;
  testTuning.flight?.setDockingComputerEquipment(testTuning.equipped);
});
probability.addEventListener("input", () => {
  testTuning.failureProbability = Number(probability.value);
  probabilityValue.textContent = `${probability.value}%`;
  testTuning.flight?.setDockingComputerFailureProbability(testTuning.failureProbability);
});
tolerance.addEventListener("input", () => {
  testTuning.dockingTolerancePercent = Number(tolerance.value);
  toleranceValue.textContent = `${tolerance.value}%`;
  testTuning.flight?.setDockingTolerance(testTuning.dockingTolerancePercent);
});

window.startStarfarerFlight = options => {
  const flight = startFlight({
    ...options,
    testMode: true,
    combatTuning: testTuning.combat,
    dockingComputerEquipped: testTuning.equipped,
    dockingComputerFailureProbability: testTuning.failureProbability,
    dockingTolerancePercent: testTuning.dockingTolerancePercent
  });
  if (!flight) return flight;
  testTuning.flight = flight;
  const chaseRig = createChaseCamera(flight.view.scene, flight.view.camera);
  const host = flight.view.renderer.domElement.parentElement;
  const button = document.createElement("button");
  button.id = "flight-camera";
  button.className = "flight-test-only flight-camera-overlay";
  button.type = "button";
  button.textContent = "CHASE VIEW";
  button.setAttribute("aria-label", "Toggle test-only chase camera");
  let enabled = false;
  const onCameraClick = () => {
    enabled = !enabled;
    chaseRig.setEnabled(enabled);
    flight.view.ship.visible = enabled;
    flight.setCamera(enabled ? chaseRig.camera : flight.view.camera);
    button.textContent = enabled ? "FIRST-PERSON VIEW" : "CHASE VIEW";
  };
  button.addEventListener("click", onCameraClick);
  (document.querySelector(".flight-controls > div") ?? host).append(button);
  flight.setFrameHook(state => {
    if (enabled) chaseRig.update(state.position, state.orientation);
  });
  const disposeFlight = flight.dispose.bind(flight);
  flight.dispose = () => {
    button.removeEventListener("click", onCameraClick);
    button.remove();
    flight.setFrameHook(null);
    if (testTuning.flight === flight) testTuning.flight = null;
    disposeFlight();
  };
  return flight;
};
