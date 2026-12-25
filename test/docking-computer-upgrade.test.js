import test from "node:test";
import assert from "node:assert/strict";
import {
  createInitialState, installDockingComputer, DOCKING_COMPUTER_PRICE,
  saveGame, loadGame
} from "../game-core.js";

function memoryStorage(initial = null) {
  let value = initial;
  return {
    getItem() { return value; },
    setItem(key, next) { value = next; }
  };
}

test("docking computer upgrade purchase deducts credits exactly once", () => {
  const initial = createInitialState();
  const purchased = installDockingComputer(initial);
  assert.equal(purchased.error, null);
  assert.equal(purchased.state.dockingComputerInstalled, true);
  assert.equal(purchased.state.credits, initial.credits - DOCKING_COMPUTER_PRICE);
  assert.equal(installDockingComputer(purchased.state).error, "Docking computer is already installed.");
});

test("upgrade purchase fails without sufficient credits and preserves state", () => {
  const poor = { ...createInitialState(), credits: DOCKING_COMPUTER_PRICE - 1 };
  const result = installDockingComputer(poor);
  assert.ok(result.error);
  assert.equal(result.state, poor);
  assert.equal(poor.dockingComputerInstalled, false);
});

test("legacy saves migrate with no docking computer installed", () => {
  const legacy = createInitialState();
  delete legacy.dockingComputerInstalled;
  const storage = memoryStorage(JSON.stringify(legacy));
  const restored = loadGame(storage);
  assert.equal(restored.dockingComputerInstalled, false);
});

test("purchased docking computer persists through save and load", () => {
  const purchased = installDockingComputer(createInitialState()).state;
  const storage = memoryStorage();
  saveGame(purchased, storage);
  const restored = loadGame(storage);
  assert.equal(restored.dockingComputerInstalled, true);
  assert.equal(restored.credits, purchased.credits);
});
