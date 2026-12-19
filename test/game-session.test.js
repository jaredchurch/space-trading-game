import test from "node:test";
import assert from "node:assert/strict";
import {
  createGameSession, planDestination, launch, jumpToPlannedDestination,
  completeDocking, attachShipState, canUseStationServices, restoreStationCheckpoint
} from "../src/app/game-session.js";

test("session starts docked in station mode and station services are available", () => {
  const session = createGameSession();
  assert.equal(session.mode, "STATION");
  assert.equal(session.dockingState, "DOCKED");
  assert.equal(canUseStationServices(session), true);
});

test("launch and hyperspace are separate transitions", () => {
  let session = createGameSession();
  const planned = planDestination(session, "Ironfall");
  session = planned.session;
  const launched = launch(session);
  session = launched.session;
  assert.equal(session.mode, "FLIGHT");
  assert.equal(canUseStationServices(session), false);
  assert.equal(session.currentSystemId, "Greenhaven");
  const jumped = jumpToPlannedDestination(session);
  assert.equal(jumped.destination, "Ironfall");
  assert.equal(jumped.session.currentSystemId, "Ironfall");
  assert.equal(jumped.session.dockingState, "UNDOCKED");
  assert.equal(jumped.session.mode, "FLIGHT");
});

test("only successful docking returns the session to station mode", () => {
  let session = launch(createGameSession()).session;
  assert.equal(canUseStationServices(session), false);
  session = completeDocking(session).session;
  assert.equal(session.mode, "STATION");
  assert.equal(session.dockingState, "DOCKED");
  assert.equal(canUseStationServices(session), true);
});

test("invalid transitions fail without mutating the supplied session", () => {
  const session = createGameSession();
  assert.equal(launch(session).ok, true);
  assert.equal(jumpToPlannedDestination(session).ok, false);
  assert.equal(completeDocking(session).ok, false);
  assert.equal(session.mode, "STATION");
  assert.equal(session.dockingState, "DOCKED");
});

test("station checkpoint restore always returns docked and retains a valid plan", () => {
  const restored = restoreStationCheckpoint({ location: "Ironfall", plannedDestinationSystemId: "Greenhaven" });
  assert.equal(restored.mode, "STATION");
  assert.equal(restored.dockingState, "DOCKED");
  assert.equal(restored.currentSystemId, "Ironfall");
  assert.equal(restored.plannedDestinationSystemId, "Greenhaven");
});

test("active ship state belongs to the flight session and is cleared on docking", () => {
  const shipState = { position: { x: 1, y: 2, z: 3 } };
  let session = launch(createGameSession()).session;
  session = attachShipState(session, shipState);
  assert.equal(session.activeShipState, shipState);
  session = completeDocking(session).session;
  assert.equal(session.activeShipState, null);
});
