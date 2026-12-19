import "./flight.css";
import { startFlight } from "./flight-app.js";

const host = document.querySelector("#flight-view");
if (host) {
  try {
    startFlight({ testMode: import.meta.env.MODE === "test" });
  } catch (error) {
    host.textContent = "3D flight is unavailable in this browser. Your trading game remains available below.";
    host.classList.add("flight-error");
    console.error("Starfarer flight initialisation failed", error);
  }
}
