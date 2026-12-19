import "./flight.css";
import { startFlight } from "./flight-app.js";
import { createChaseCamera } from "./test-tools/chase-camera.js";

const host = document.querySelector("#flight-view");
if (host) {
  try {
    startFlight({ testCameraFactory: createChaseCamera });
  } catch (error) {
    host.textContent = "3D flight is unavailable in this browser. Your trading game remains available below.";
    host.classList.add("flight-error");
    console.error("Starfarer test flight initialisation failed", error);
  }
}
