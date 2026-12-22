const KEY_MAP = Object.freeze({
  KeyW: "thrustForward", KeyS: "thrustReverse",
  ArrowUp: "pitchUp", ArrowDown: "pitchDown",
  ArrowLeft: "rollLeft", ArrowRight: "rollRight",
  KeyA: "yawLeft", KeyD: "yawRight",
  KeyQ: "rollLeft", KeyE: "rollRight", KeyF: "fire", Space: "fire",
  ShiftLeft: "boost", ShiftRight: "boost"
});

export function createFlightInput(target = window) {
  const pressed = new Set();
  let mouseX = 0;
  let mouseY = 0;
  let pointerLocked = false;
  let pointerFire = false;

  const onDown = event => {
    if (KEY_MAP[event.code]) {
      pressed.add(event.code);
      event.preventDefault();
    }
  };
  const onUp = event => pressed.delete(event.code);
  const onBlur = () => { pressed.clear(); pointerFire = false; };
  const onMouseMove = event => {
    if (!pointerLocked) return;
    mouseX = Math.max(-1, Math.min(1, mouseX + event.movementX * 0.002));
    mouseY = Math.max(-1, Math.min(1, mouseY + event.movementY * 0.002));
  };
  const onPointerLock = () => { pointerLocked = document.pointerLockElement !== null; };

  target.addEventListener("keydown", onDown);
  target.addEventListener("keyup", onUp);
  target.addEventListener("blur", onBlur);
  target.addEventListener("mousemove", onMouseMove);
  document.addEventListener("pointerlockchange", onPointerLock);

  return {
    read() {
      const has = code => pressed.has(code);
      const pitch = Number(has("ArrowUp")) - Number(has("ArrowDown")) - mouseY;
      const yaw = Number(has("KeyA")) - Number(has("KeyD")) - mouseX;
      const roll = Number(has("ArrowRight") || has("KeyE")) - Number(has("ArrowLeft") || has("KeyQ"));
      const thrust = Number(has("KeyW")) - Number(has("KeyS"));
      const boost = has("ShiftLeft") || has("ShiftRight");
      const fire = has("KeyF") || has("Space") || pointerFire;
      mouseX *= 0.75;
      mouseY *= 0.75;
      return { pitch, yaw, roll, thrust, boost, fire };
    },
    setFire(value) { pointerFire = value === true; },
    clear() { pressed.clear(); mouseX = 0; mouseY = 0; pointerFire = false; },
    dispose() {
      target.removeEventListener("keydown", onDown);
      target.removeEventListener("keyup", onUp);
      target.removeEventListener("blur", onBlur);
      target.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("pointerlockchange", onPointerLock);
    }
  };
}
