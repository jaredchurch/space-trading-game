import "./flight.css";
import { startFlight } from "./flight-app.js";
import { createChaseCamera } from "./test-tools/chase-camera.js";

window.startStarfarerFlight = options => {
  const flight = startFlight({ ...options, testMode: true, dockingComputerEquipped: false });
  if (!flight) return flight;
  const chaseRig = createChaseCamera(flight.view.scene, flight.view.camera);
  const tuning = document.createElement("section");
  tuning.className = "flight-test-only flight-tuning";
  tuning.setAttribute("aria-label", "Test tuning");
  const tuningTitle = document.createElement("strong");
  tuningTitle.textContent = "TEST TUNING";
  const equipmentLabel = document.createElement("label");
  const equipment = document.createElement("input");
  equipment.type = "checkbox";
  equipment.checked = false;
  equipmentLabel.append(equipment, document.createTextNode(" Docking computer installed"));
  const probabilityLabel = document.createElement("label");
  probabilityLabel.textContent = "Docking computer failure probability: ";
  const probability = document.createElement("input");
  probability.type = "range";
  probability.min = "0";
  probability.max = "100";
  probability.step = "1";
  probability.value = "2";
  const probabilityValue = document.createElement("output");
  probabilityValue.textContent = "2%";
  probabilityLabel.append(probability, probabilityValue);
  const tuningNote = document.createElement("small");
  tuningNote.textContent = "Changes apply to the next docking attempt only.";
  tuning.append(tuningTitle, equipmentLabel, probabilityLabel, tuningNote);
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
  host.append(button, tuning);
  equipment.addEventListener("change", () => flight.setDockingComputerEquipment(equipment.checked));
  probability.addEventListener("input", () => {
    probabilityValue.textContent = `${probability.value}%`;
    flight.setDockingComputerFailureProbability(Number(probability.value));
  });
  flight.setFrameHook(state => {
    if (enabled) chaseRig.update(state.position, state.orientation);
  });
  const disposeFlight = flight.dispose.bind(flight);
  flight.dispose = () => {
    button.removeEventListener("click", onCameraClick);
    button.remove();\n    tuning.remove();
    flight.setFrameHook(null);
    disposeFlight();
  };
  return flight;
};
