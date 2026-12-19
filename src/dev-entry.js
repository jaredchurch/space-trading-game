import "./flight.css";
import "./test-tools/tuning.css";
import { startFlight } from "./flight-app.js";
import { createChaseCamera } from "./test-tools/chase-camera.js";

const testTuning = { equipped: false, failureProbability: 2, dockingTolerancePercent: 125, flight: null };
const buildLabel = import.meta.env.VITE_TEST_BUILD_LABEL;
if (buildLabel) {
  const banner = document.createElement("div");
  banner.className = "test-build-label";
  banner.textContent = buildLabel;
  document.body.append(banner);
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
const equipmentLabel = document.createElement("label");
const equipment = document.createElement("input");
equipment.type = "checkbox";
equipmentLabel.append(equipment, document.createTextNode(" Docking computer installed"));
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
const note = document.createElement("small");
note.textContent = "Test-session only. Failure rate applies to the next computer attempt; docking tolerance applies to the next port crossing.";
controls.append(equipmentLabel, probabilityLabel, toleranceLabel, note);
tuning.append(toggle, controls);
document.body.append(tuning);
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
  host.append(button);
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
