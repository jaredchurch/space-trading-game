import test from "node:test";
import assert from "node:assert/strict";
import { createFixedStepLoop } from "../src/simulation/fixed-step-loop.js";

test("fixed-step loop caps large frame deltas and suspends without catch-up", () => {
  const originalRequest = globalThis.requestAnimationFrame;
  const originalCancel = globalThis.cancelAnimationFrame;
  const queue = [];
  globalThis.requestAnimationFrame = callback => { queue.push(callback); return queue.length; };
  globalThis.cancelAnimationFrame = () => {};
  try {
    let updates = 0;
    const loop = createFixedStepLoop({ update: () => { updates += 1; }, render: () => {} });
    loop.start();
    queue.shift()(0);
    queue.shift()(1000); // capped to 100 ms and six fixed steps
    assert.equal(updates, 6);
    loop.suspend();
    queue.shift()(5000); // first frame after suspension only establishes a new baseline
    assert.equal(updates, 6);
    queue.shift()(5017);
    assert.equal(updates, 7);
    loop.stop();
  } finally {
    if (originalRequest === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = originalRequest;
    if (originalCancel === undefined) delete globalThis.cancelAnimationFrame;
    else globalThis.cancelAnimationFrame = originalCancel;
  }
});

test("stopping from an update callback prevents rendering a disposed scene", () => {
  const originalRequest = globalThis.requestAnimationFrame;
  const originalCancel = globalThis.cancelAnimationFrame;
  const queue = [];
  globalThis.requestAnimationFrame = callback => { queue.push(callback); return queue.length; };
  globalThis.cancelAnimationFrame = () => {};
  try {
    let renders = 0;
    let loop;
    loop = createFixedStepLoop({
      update: () => loop.stop(),
      render: () => { renders += 1; }
    });
    loop.start();
    queue.shift()(0);
    queue.shift()(17);
    assert.equal(renders, 1, "only the initial baseline frame should render");
    assert.equal(loop.running, false);
    assert.equal(queue.length, 0);
  } finally {
    if (originalRequest === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = originalRequest;
    if (originalCancel === undefined) delete globalThis.cancelAnimationFrame;
    else globalThis.cancelAnimationFrame = originalCancel;
  }
});
