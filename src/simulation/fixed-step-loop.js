import { FLIGHT_STEP } from "./flight-model.js";

export function createFixedStepLoop({ update, render, step = FLIGHT_STEP, maxFrameDelta = 0.1, maxSteps = 6 }) {
  let previous = null;
  let accumulator = 0;
  let frame = 0;
  let running = false;

  function tick(now) {
    if (!running) return;
    if (previous === null) previous = now;
    const delta = Math.min(Math.max(0, (now - previous) / 1000), maxFrameDelta);
    previous = now;
    accumulator = Math.min(accumulator + delta, step * maxSteps);
    let steps = 0;
    while (accumulator >= step && steps < maxSteps) {
      update(step);
      accumulator -= step;
      steps += 1;
      if (!running) return;
    }
    if (!running) return;
    render(accumulator / step);
    if (!running) return;
    frame = requestAnimationFrame(tick);
  }

  function start() {
    if (running) return;
    running = true;
    previous = null;
    frame = requestAnimationFrame(tick);
  }

  function stop() {
    running = false;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    previous = null;
    accumulator = 0;
  }

  function suspend() {
    previous = null;
    accumulator = 0;
  }

  return { start, stop, suspend, get running() { return running; } };
}
