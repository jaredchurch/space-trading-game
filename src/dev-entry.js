import "./flight.css";
import { startFlight } from "./flight-app.js";
import { createChaseCamera } from "./test-tools/chase-camera.js";

const host = document.querySelector("#flight-view");
if (host) {
  try {
    const flight = startFlight();
    if (flight) {
      const chaseRig = createChaseCamera(flight.view.scene, flight.view.camera);
      const button = document.querySelector("#flight-camera");
      let enabled = false;
      button.hidden = false;
      button.addEventListener("click", () => {
        enabled = !enabled;
        chaseRig.setEnabled(enabled);
        flight.view.ship.visible = enabled;
        flight.setCamera(enabled ? chaseRig.camera : flight.view.camera);
        button.textContent = enabled ? "FIRST-PERSON VIEW" : "CHASE VIEW";
      });
      flight.setFrameHook(state => {
        if (enabled) chaseRig.update(state.position, state.orientation);
      });
    }
  } catch (error) {
    host.textContent = "3D flight is unavailable in this browser. Your trading game remains available below.";
    host.classList.add("flight-error");
    console.error("Starfarer test flight initialisation failed", error);
  }
}
