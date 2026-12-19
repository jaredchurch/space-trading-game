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
  const chaseRig = testCameraFactory ? testCameraFactory(view.scene, view.camera) : null;

  if (chaseRig) {
    const button = document.querySelector("#flight-camera");
    button.hidden = false;
    button.addEventListener("click", () => {
      chaseCamera = !chaseCamera;
      chaseRig.setEnabled(chaseCamera);
      view.setActiveCamera(chaseCamera ? chaseRig.camera : view.camera);
      button.textContent = chaseCamera ? "COCKPIT VIEW" : "CHASE VIEW";
    });
  }

  const update = dt => {
    stepFlight(state, input.read(), dt);
    view.camera.position.copy(state.position);
    view.camera.quaternion.copy(state.orientation);
    if (chaseCamera && chaseRig) chaseRig.update(state.position, state.orientation);
  };
  const render = () => {
    view.render();
    status.textContent = `VELOCITY  ${state.velocity.length().toFixed(1)} u/s`;
  };
  const loop = createFixedStepLoop({ update, render });

  const toggleAssist = () => {
    const enabled = toggleFlightAssist(state);
    assistButton.textContent = `FLIGHT ASSIST: ${enabled ? "ON" : "OFF"}`;
    assistButton.setAttribute("aria-pressed", String(enabled));
  };
  assistButton.addEventListener("click", toggleAssist);
  const onKeyDown = event => {
    if (event.code === "KeyX" && !event.repeat) {
      event.preventDefault();
      toggleAssist();
    }
    if (event.code === "Escape" && document.pointerLockElement) document.exitPointerLock();
  };
  window.addEventListener("keydown", onKeyDown);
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
    window.removeEventListener("keydown", onKeyDown);
    document.removeEventListener("visibilitychange", onVisibility);
    view.dispose();
  };
}
