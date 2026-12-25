import test from "node:test";
import assert from "node:assert/strict";
import {
  createInitialState, buyCommodity, sellCommodity, travelTo, cargoUsed, saveGame, loadGame,
  addStationCheckpoint, listStationSavePoints, restoreStationSavePoint
} from "../game-core.js";

test("new game starts at Greenhaven with 500 credits and an empty ten-unit hold", () => {
  const state = createInitialState();
  assert.equal(state.location, "Greenhaven");
  assert.equal(state.credits, 500);
  assert.equal(cargoUsed(state), 0);
  assert.equal(state.capacity, 10);
});

test("buying food deducts the correct amount and adds cargo", () => {
  const bought = buyCommodity(createInitialState(), "food", 10);
  assert.equal(bought.error, null);
  assert.equal(bought.state.credits, 420);
  assert.equal(bought.state.cargo.food, 10);
});

test("purchase is rejected when it exceeds cargo capacity", () => {
  const start = createInitialState();
  const bought = buyCommodity(start, "food", 11);
  assert.match(bought.error, /cargo space/i);
  assert.equal(bought.state, start);
});

test("purchase is rejected when the player cannot afford it", () => {
  const start = { ...createInitialState(), credits: 20 };
  const bought = buyCommodity(start, "machinery", 1);
  assert.match(bought.error, /enough credits/i);
  assert.equal(bought.state.credits, 20);
});

test("selling cargo uses the current system price", () => {
  const start = { ...createInitialState(), cargo: { food: 10, machinery: 0 } };
  const sold = sellCommodity(start, "food", 10);
  assert.equal(sold.state.credits, 580);
  assert.equal(sold.state.cargo.food, 0);
});

test("cannot sell more cargo than is held", () => {
  const sold = sellCommodity(createInitialState(), "food", 1);
  assert.match(sold.error, /do not have/i);
});

test("safe travel changes system and increments trip count", () => {
  const moved = travelTo(createInitialState(), "Ironfall", { eventRoll: 0.9, effectRoll: 0.9 });
  assert.equal(moved.state.location, "Ironfall");
  assert.equal(moved.state.trips, 1);
  assert.equal(moved.event, null);
});

test("travel inspection fee is applied and recorded", () => {
  const moved = travelTo(createInitialState(), "Ironfall", { eventRoll: 0.1, effectRoll: 0.1 });
  assert.equal(moved.state.credits, 490);
  assert.match(moved.event, /inspection/i);
});

test("travel damage removes one cargo unit", () => {
  const start = { ...createInitialState(), cargo: { food: 3, machinery: 0 } };
  const moved = travelTo(start, "Ironfall", { eventRoll: 0.1, effectRoll: 0.7 });
  assert.equal(moved.state.cargo.food, 2);
  assert.match(moved.event, /damaged one unit/i);
});

test("save and resume restores game state under the requested save namespace", () => {
  const memory = new Map();
  const storage = { setItem: (key, value) => memory.set(key, value), getItem: key => memory.get(key) };
  const state = { ...createInitialState(), credits: 420, cargo: { food: 10, machinery: 0 } };
  saveGame(state, storage, "starfarer-test-save-v1");
  assert.equal(memory.has("starfarer-save-v1"), false);
  const restored = loadGame(storage, "starfarer-test-save-v1");
  assert.equal(restored.credits, 420);
  assert.equal(restored.cargo.food, 10);
});

test("complete no-incident trading loop returns 720 credits", () => {
  let state = createInitialState();
  state = buyCommodity(state, "food", 10).state;
  state = travelTo(state, "Ironfall", { eventRoll: 0.9, effectRoll: 0.9 }).state;
  state = sellCommodity(state, "food", 10).state;
  state = buyCommodity(state, "machinery", 10).state;
  state = travelTo(state, "Greenhaven", { eventRoll: 0.9, effectRoll: 0.9 }).state;
  state = sellCommodity(state, "machinery", 10).state;
  assert.equal(state.credits, 720);
  assert.equal(state.location, "Greenhaven");
  assert.equal(cargoUsed(state), 0);
});

test("corrupt and over-capacity saves safely start a new game", () => {
  const storage = { getItem: () => JSON.stringify({ location: "Ironfall", credits: 500, cargo: { food: 11, machinery: 0 }, trips: 1 }) };
  const restored = loadGame(storage);
  assert.equal(restored.location, "Greenhaven");
  assert.equal(restored.credits, 500);
  assert.equal(cargoUsed(restored), 0);
});

test("parseable saves with missing or invalid required fields safely reset", () => {
  const invalidSaves = [
    { credits: 500, cargo: { food: 0, machinery: 0 }, trips: 0 },
    { location: "Greenhaven", cargo: { food: 0, machinery: 0 }, trips: 0 },
    { location: "Greenhaven", credits: 500, trips: 0 },
    { location: "Greenhaven", credits: 500, cargo: { food: 0, machinery: 0 } },
    { location: "Greenhaven", credits: -1, cargo: { food: 0, machinery: 0 }, trips: 0 },
    { location: "Greenhaven", credits: 500, cargo: { food: 0, machinery: 0 }, trips: -1 },
    { location: "Greenhaven", credits: 500, cargo: { food: 0, machinery: 0 }, trips: 0, savedAt: "not-a-date" }
  ];
  for (const invalid of invalidSaves) {
    const storage = { getItem: () => JSON.stringify(invalid) };
    const restored = loadGame(storage);
    assert.equal(restored.location, "Greenhaven");
    assert.equal(restored.credits, 500);
    assert.equal(cargoUsed(restored), 0);
    assert.equal(restored.trips, 0);
  }
});

test("restored activity log is bounded and non-string entries are discarded", () => {
  const longText = "x".repeat(1000);
  const storage = { getItem: () => JSON.stringify({
    location: "Greenhaven", credits: 500, cargo: { food: 0, machinery: 0 }, trips: 0,
    log: [{ time: longText, message: longText }, { time: 1, message: "discard me" }]
  }) };
  const restored = loadGame(storage);
  assert.equal(restored.log.length, 1);
  assert.equal(restored.log[0].time.length, 32);
  assert.equal(restored.log[0].message.length, 300);
});


test("station save points are listed newest first and can be restored", () => {
  let state = createInitialState();
  state = { ...state, credits: 620, trips: 1 };
  state = addStationCheckpoint(state, "Ironfall");
  state = { ...state, credits: 810, trips: 2, cargo: { food: 2, machinery: 0 } };
  state = addStationCheckpoint(state, "Greenhaven");

  const points = listStationSavePoints(state);
  assert.equal(points.length, 3);
  assert.equal(points[0].location, "Greenhaven");
  assert.equal(points[0].credits, 810);
  assert.equal(points[1].location, "Ironfall");
  assert.equal(points[1].credits, 620);

  const restored = restoreStationSavePoint(state, 1);
  assert.equal(restored.location, "Ironfall");
  assert.equal(restored.credits, 620);
  assert.equal(restored.trips, 1);
  assert.deepEqual(restored.cargo, { food: 0, machinery: 0 });
  assert.equal(listStationSavePoints(restored).length, 3);
});

test("invalid save-point indexes leave progress unchanged", () => {
  const state = createInitialState();
  assert.equal(restoreStationSavePoint(state, -1), state);
  assert.equal(restoreStationSavePoint(state, 99), state);
});
