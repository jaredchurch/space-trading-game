import test from "node:test";
import assert from "node:assert/strict";
import { createInitialState, loadGame, saveGame } from "../game-core.js";
import { createGameSession, planDestination, launch, restoreStationCheckpoint } from "../src/app/game-session.js";
import { prepareHyperspaceJump } from "../src/navigation/hyperspace-jump.js";

test("a valid jump returns a new flight session and travel state", () => {
  const planned = planDestination(createGameSession(), "Ironfall").session;
  const session = launch(planned).session;
  const state = createInitialState();
  const result = prepareHyperspaceJump({
    session,
    state,
    selectArrival: () => ({ x: 1, y: 2, z: 3 }),
    travel: (original, destination) => ({
      state: { ...original, location: destination, trips: original.trips + 1 },
      error: null,
      event: null
    })
  });

  assert.equal(result.ok, true);
  assert.equal(result.systemId, "Ironfall");
  assert.deepEqual(result.arrivalPosition, { x: 1, y: 2, z: 3 });
  assert.equal(result.session.currentSystemId, "Ironfall");
  assert.equal(result.session.dockingState, "UNDOCKED");
  assert.equal(result.session.plannedDestinationSystemId, null);
  assert.equal(result.state.location, "Ironfall");
  assert.equal(result.state.trips, 1);
  assert.equal(session.currentSystemId, "Greenhaven", "input session must remain unchanged");
  assert.equal(state.location, "Greenhaven", "input economy state must remain unchanged");
});

test("no safe arrival point aborts without changing session or economy state", () => {
  const planned = planDestination(createGameSession(), "Ironfall").session;
  const session = launch(planned).session;
  const state = createInitialState();
  const beforeSession = structuredClone(session);
  const beforeState = structuredClone(state);
  const result = prepareHyperspaceJump({
    session,
    state,
    selectArrival: () => null,
    travel: () => assert.fail("travel must not run without a safe arrival")
  });

  assert.equal(result.ok, false);
  assert.match(result.error, /No safe hyperspace arrival point/);
  assert.deepEqual(session, beforeSession);
  assert.deepEqual(state, beforeState);
  assert.equal(result.session, session);
  assert.equal(result.state, state);
});

test("unknown destination aborts without invoking arrival selection or travel", () => {
  const session = {
    mode: "FLIGHT",
    dockingState: "UNDOCKED",
    transitioning: false,
    currentSystemId: "Greenhaven",
    plannedDestinationSystemId: "Unknown"
  };
  const state = createInitialState();
  const result = prepareHyperspaceJump({
    session,
    state,
    selectArrival: () => assert.fail("arrival selection must not run"),
    travel: () => assert.fail("travel must not run")
  });
  assert.equal(result.ok, false);
  assert.equal(result.session, session);
  assert.equal(result.state, state);
});

test("travel failure aborts without partially committing session or economy state", () => {
  const session = launch(planDestination(createGameSession(), "Ironfall").session).session;
  const state = createInitialState();
  const beforeSession = structuredClone(session);
  const beforeState = structuredClone(state);
  const result = prepareHyperspaceJump({
    session,
    state,
    selectArrival: () => ({ x: 0, y: 0, z: 0 }),
    travel: original => ({ state: original, error: "travel rejected" })
  });
  assert.equal(result.ok, false);
  assert.deepEqual(session, beforeSession);
  assert.deepEqual(state, beforeState);
});

test("a planned destination survives the station checkpoint round trip", () => {
  const storage = {
    value: null,
    setItem(_key, value) { this.value = value; },
    getItem() { return this.value; }
  };
  const planned = planDestination(createGameSession(), "Ironfall").session;
  const state = createInitialState();
  saveGame({ ...state, plannedDestinationSystemId: planned.plannedDestinationSystemId }, storage);
  const restoredState = loadGame(storage);
  const restoredSession = restoreStationCheckpoint(restoredState);

  assert.equal(restoredState.plannedDestinationSystemId, "Ironfall");
  assert.equal(restoredSession.currentSystemId, "Greenhaven");
  assert.equal(restoredSession.plannedDestinationSystemId, "Ironfall");
  assert.equal(restoredSession.mode, "STATION");
  assert.equal(restoredSession.dockingState, "DOCKED");
});
