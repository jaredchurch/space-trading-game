import "./flight.css";
import { startFlight } from "./flight-app.js";
import { createChaseCamera } from "./test-tools/chase-camera.js";

window.startStarfarerFlight = options => {
  const flight = startFlight(options);
  if (!flight) return flight;
  const chaseRig = createChaseCamera(flight.view.scene, flight.view.camera);
  const button = document.querySelector("#flight-camera");
  let enabled = false;
  if (button) {
    button.hidden = false;
    button.addEventListener("click", () => {
      enabled = !enabled;
      chaseRig.setEnabled(enabled);
      flight.view.ship.visible = enabled;
      flight.setCamera(enabled ? chaseRig.camera : flight.view.camera);
      button.textContent = enabled ? "FIRST-PERSON VIEW" : "CHASE VIEW";
    });
  }
  flight.setFrameHook(state => {
    if (enabled) chaseRig.update(state.position, state.orientation);
  });
  return flight;
};
