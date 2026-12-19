import "./flight.css";\nimport "./test-tools/tuning.css";
import { startFlight } from "./flight-app.js";
import { createChaseCamera } from "./test-tools/chase-camera.js";

const testTuning = { equipped: false, failureProbability: 2, flight: null };
const tuning = document.createElement("section");
tuning.className = "test-tuning-menu";
tuning.setAttribute("aria-label", "Test tuning");
const title = document.createElement("strong");
title.textContent = "TEST TUNING";
const equipmentLabel = document.createElement("label");
const equipment = document.createElement("input");
equipment.type = "checkbox";
equipmentLabel.append(equipment, document.createTextNode(" Docking computer installed"));
const probabilityLabel = document.createElement("label");
probabilityLabel.textContent = "Docking computer failure probability";
const probability = document.createElement("input");
probability.type = "range";
probability.min = "0";
probability.max = "100";
probability.step = "1";
probability.value = String(testTuning.failureProbability);
const probabilityValue = document.createElement("output");
probabilityValue.textContent = "2%";
probabilityLabel.append(probability, probabilityValue);
const note = document.createElement("small");
note.textContent = "Equipment and tuning are test-session only. Changes apply to the next attempt.";
tuning.append(title, equipmentLabel, probabilityLabel, note);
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

window.startStarfarerFlight = options => {
  const flight = startFlight({
    ...options,
    testMode: true,
    dockingComputerEquipped: testTuning.equipped,
    dockingComputerFailureProbability: testTuning.failureProbability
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
