import test from "node:test";
import assert from "node:assert/strict";
import { createFlightInput } from "../src/input/flight-input.js";

function makeEvent(type, values = {}) {
  const event = new Event(type, { cancelable: true });
  for (const [key, value] of Object.entries(values)) {
    Object.defineProperty(event, key, { value });
  }
  return event;
}

test("arrow keys roll left/right and pitch up/down; Q/E remain roll aliases", () => {
  const previousDocument = globalThis.document;
  const documentTarget = new EventTarget();
  documentTarget.pointerLockElement = null;
  globalThis.document = documentTarget;
  const target = new EventTarget();
  const input = createFlightInput(target);
  try {
    for (const code of ["ArrowLeft", "ArrowUp", "KeyD", "KeyQ", "ShiftLeft", "KeyF"]) {
      target.dispatchEvent(makeEvent("keydown", { code }));
    }
    assert.deepEqual(input.read(), {
      pitch: 1, yaw: -1, roll: -1, thrust: 0, boost: true, fire: true
    });
    for (const code of ["ArrowLeft", "ArrowUp", "KeyD", "KeyQ", "ShiftLeft", "KeyF"]) {
      target.dispatchEvent(makeEvent("keyup", { code }));
    }
    for (const code of ["ArrowRight", "ArrowDown", "KeyE"]) {
      target.dispatchEvent(makeEvent("keydown", { code }));
    }
    assert.deepEqual(input.read(), {
      pitch: -1, yaw: 0, roll: 1, thrust: 0, boost: false, fire: false
    });
  } finally {
    input.dispose();
    globalThis.document = previousDocument;
  }
});

test("Spacebar fires weapons using the same held trigger as F", () => {
  const previousDocument = globalThis.document;
  const documentTarget = new EventTarget();
  documentTarget.pointerLockElement = null;
  globalThis.document = documentTarget;
  const target = new EventTarget();
  const input = createFlightInput(target);
  try {
    target.dispatchEvent(makeEvent("keydown", { code: "Space" }));
    assert.equal(input.read().fire, true);
    target.dispatchEvent(makeEvent("keyup", { code: "Space" }));
    assert.equal(input.read().fire, false);
  } finally {
    input.dispose();
    globalThis.document = previousDocument;
  }
});

test("mouse look is ignored until pointer capture and can be cleared", () => {
  const previousDocument = globalThis.document;
  const documentTarget = new EventTarget();
  documentTarget.pointerLockElement = null;
  globalThis.document = documentTarget;
  const target = new EventTarget();
  const input = createFlightInput(target);
  try {
    target.dispatchEvent(makeEvent("mousemove", { movementX: 100, movementY: 50 }));
    assert.deepEqual(input.read(), {
      pitch: 0, yaw: 0, roll: 0, thrust: 0, boost: false, fire: false
    });

    documentTarget.pointerLockElement = {};
    documentTarget.dispatchEvent(new Event("pointerlockchange"));
    target.dispatchEvent(makeEvent("mousemove", { movementX: 100, movementY: -50 }));
    const captured = input.read();
    assert.ok(Math.abs(captured.yaw + 0.2) < 0.0001);
    assert.ok(Math.abs(captured.pitch - 0.1) < 0.0001);

    input.clear();
    assert.deepEqual(input.read(), {
      pitch: 0, yaw: 0, roll: 0, thrust: 0, boost: false, fire: false
    });
  } finally {
    input.dispose();
    globalThis.document = previousDocument;
  }
});


test("on-screen fire input is held while pressed and clears on release or blur", () => {
  const previousDocument = globalThis.document;
  const documentTarget = new EventTarget();
  documentTarget.pointerLockElement = null;
  globalThis.document = documentTarget;
  const target = new EventTarget();
  const input = createFlightInput(target);
  try {
    input.setFire(true);
    assert.equal(input.read().fire, true);
    input.setFire(false);
    assert.equal(input.read().fire, false);
    input.setFire(true);
    target.dispatchEvent(new Event("blur"));
    assert.equal(input.read().fire, false);
  } finally {
    input.dispose();
    globalThis.document = previousDocument;
  }
});
