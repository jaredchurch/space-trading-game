import * as THREE from "three";
import { createFlightState, stepFlight, toggleFlightAssist } from "./simulation/flight-model.js";
import { createFixedStepLoop } from "./simulation/fixed-step-loop.js";
import { createFlightInput } from "./input/flight-input.js";
import { createFlightScene } from "./rendering/flight-scene.js";

export function startFlight({ testCameraFactory = null } = {}) {
  const host = document.querySelector("#flight-view");
  if (!host) return;
  const status = document.querySelector("#flight-speed");
  const assistButton = document.querySelector("#flight-assist");
  const state = createFlightState();
  const input = createFlightInput(window);
  const view = createFlightScene(host);
  let chaseCamera = false;
  let chaseRig = null;

  if (testMode) {
    import("./test-tools/chase-camera.js").then(({ createChaseCamera }) => {
      chaseRig = createChaseCamera(view.scene, view.camera);
      const button = document.querySelector("#flight-camera");
      button.hidden = false;
      button.addEventListener("click", () => {
        chaseCamera = !chaseCamera;
        chaseRig.setEnabled(chaseCamera);
        button.textContent = chaseCamera ? "COCKPIT VIEW" : "CHASE VIEW";
      });
    });
  }

  const update = dt => {
    stepFlight(state, input.read(), dt);
    if (chaseCamera && chaseRig) chaseRig.update(state.position, state.orientation);
    else {
      view.camera.position.copy(state.position);
      view.camera.quaternion.copy(state.orientation);
    }
  };
  const render = () => {
    view.render();
    const speed = state.velocity.length();
    status.textContent = `VELOCITY  ${speed.toFixed(1)} u/s`;
  };
  const loop = createFixedStepLoop({ update, render });

  const toggleAssist = () => {
    const enabled = toggleFlightAssist(state);
    assistButton.textContent = `FLIGHT ASSIST: ${enabled ? "ON" : "OFF"}`;
    assistButton.setAttribute("aria-pressed", String(enabled));
  };
  assistButton.addEventListener("click", toggleAssist);
  const onAssistKey = event => {
    if (event.code === "KeyX" && !event.repeat) {
      event.preventDefault();
      toggleAssist();
    }
    if (event.code === "Escape" && document.pointerLockElement) document.exitPointerLock();
  };
  window.addEventListener("keydown", onAssistKey);
  view.renderer.domElement.addEventListener("click", () => view.renderer.domElement.requestPointerLock?.());
  const onVisibility = () => {
    if (document.hidden) {
      input.clear();
      loop.suspend();
    }
  };
  document.addEventListener("visibilitychange", onVisibility);
  loop.start();

  return () => {
    loop.stop();
    input.dispose();
    view.dispose();
    document.removeEventListener("visibilitychange", onVisibility);
  };
}
