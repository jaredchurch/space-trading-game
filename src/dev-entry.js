import "./flight.css";
import { startFlight } from "./flight-app.js";
import { createChaseCamera } from "./test-tools/chase-camera.js";

window.startStarfarerFlight = options => {
  const flight = startFlight(options);
  if (!flight) return flight;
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
    disposeFlight();
  };
  return flight;
};
