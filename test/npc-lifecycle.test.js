import test from "node:test";
import assert from "node:assert/strict";
import { createNpc, stepNpc } from "../src/simulation/npc-model.js";
import { createLocalWorld, stepLocalWorld, NPC_VISUAL_RANGE, NPC_SCANNER_RANGE } from "../src/simulation/local-world.js";

const point = (x, y, z) => ({ x, y, z });

test("cargo ships receive a real station-to-station route when spawned near a station", () => {
  const world = createLocalWorld(41);
  const stations = [
    { id: "station-a", name: "Station A", position: point(0, 0, 0), primary: true },
    { id: "station-b", name: "Station B", position: point(7000, 0, 0), dockPosition: point(7000, 70, 220), primary: false }
  ];
  stepLocalWorld(world, { position: point(0, 0, 0), criminality: 0 }, 0.1,
    { npcDensity: 100, asteroidDensity: 0, spawn: { cargo: true, police: false, pirate: false } },
    0.1, { stations });
  assert.equal(world.npcs.length, 1);
  const cargo = world.npcs[0];
  assert.equal(cargo.role, "cargo");
  assert.ok(["station-a", "station-b"].includes(cargo.originStationId));
  assert.notEqual(cargo.originStationId, cargo.destinationStationId);
  const expectedDock = cargo.destinationStationId === "station-b" ? point(7000, 70, 220) : point(0, 0, 0);
  assert.deepEqual(cargo.routeEnd, expectedDock);
  assert.ok(cargo.routeProgress > 0 && cargo.routeProgress < 1);
  const contactRange = Math.hypot(cargo.position.x, cargo.position.y, cargo.position.z);
  assert.ok(contactRange > NPC_VISUAL_RANGE);
  assert.ok(contactRange < NPC_SCANNER_RANGE);
  assert.equal(cargo.visualContact, false);
});

test("cargo ships ignore a lawful player and continue towards their destination", () => {
  const cargo = createNpc({
    id: "route-cargo", role: "cargo", position: point(0, 0, 0), velocity: point(0, 0, -20),
    routeStart: point(0, 0, 100), routeEnd: point(0, 0, -1000), destinationStationId: "station-b"
  });
  stepNpc(cargo, 0.1, { playerPosition: point(0, 0, 300), playerCriminality: 0, nearby: [cargo] });
  assert.equal(cargo.state, "CRUISE");
  assert.equal(cargo.targetId, null);
  assert.ok(cargo.velocity.z < 0);
  assert.equal(cargo.playerAvoidance.active, false);
});

test("a cargo ship completes its route by docking rather than distance-based despawn", () => {
  const cargo = createNpc({
    id: "arriving-cargo", role: "cargo", position: point(0, 0, -100), velocity: point(0, 0, -20),
    routeStart: point(0, 0, 100), routeEnd: point(0, 0, 0), destinationStationId: "station-b", dockRadius: 110
  });
  const events = stepNpc(cargo, 0.1, { playerPosition: point(0, 0, 5000), nearby: [cargo] });
  assert.equal(cargo.state, "DOCKED");
  assert.ok(events.some(event => event.type === "docked" && event.stationId === "station-b"));
});

test("police respond to a nearby pirate attacking cargo, but not to remote activity", () => {
  const police = createNpc({ id: "police-local", role: "police", position: point(0, 0, 0), patrolWaypoints: [point(0, 0, 500), point(0, 0, -500)] });
  const cargo = createNpc({ id: "cargo-target", role: "cargo", position: point(0, 0, -500) });
  const pirate = createNpc({ id: "pirate-local", role: "pirate", position: point(0, 0, -450) });
  pirate.state = "ATTACK";
  pirate.targetId = cargo.id;
  stepNpc(police, 0.1, { playerPosition: point(0, 0, 3000), nearby: [police, cargo, pirate] });
  assert.equal(police.targetId, pirate.id);
  assert.equal(police.objective, "INTERCEPT");

  pirate.position = point(0, 0, -2000);
  stepNpc(police, 0.1, { playerPosition: point(0, 0, 3000), nearby: [police, cargo, pirate] });
  assert.equal(police.state, "PATROL");
  assert.equal(police.targetId, null);
});

test("pirates disable and rob cargo before escaping", () => {
  const pirate = createNpc({ id: "pirate-robber", role: "pirate", position: point(0, 0, 0) });
  const cargo = createNpc({ id: "disabled-freighter", role: "cargo", position: point(0, 0, -100) });
  cargo.disabled = true;
  cargo.state = "DISABLED";
  cargo.defence.hull = 20;
  cargo.cargoUnits = 50;
  let lootEvent = null;
  for (let frame = 0; frame < 60 && !lootEvent; frame += 1) {
    const events = stepNpc(pirate, 0.1, { playerPosition: point(0, 0, 3000), nearby: [pirate, cargo] });
    lootEvent = events.find(event => event.type === "looted") ?? null;
  }
  assert.ok(lootEvent);
  assert.equal(lootEvent.targetId, cargo.id);
  assert.equal(lootEvent.amount, 10);
  assert.equal(cargo.cargoUnits, 40);
  assert.equal(pirate.stolenCargo, 10);
  assert.equal(pirate.state, "ESCAPE");
});

test("live NPCs remain in the world after leaving scanner and despawn ranges", () => {
  const world = createLocalWorld(8);
  const cargo = createNpc({
    id: "persistent-freighter", role: "cargo", position: point(0, 0, -6000), velocity: point(0, 0, -34),
    routeEnd: point(0, 0, -10000), destinationStationId: "station-b"
  });
  world.npcs.push(cargo);
  world.spawnTimer = 10;
  stepLocalWorld(world, { position: point(0, 0, 0), criminality: 0 }, 0.1,
    { npcDensity: 0, asteroidDensity: 0 }, 1);
  assert.equal(world.npcs.includes(cargo), true);
  assert.equal(cargo.playerDetection, "unknown");
  assert.equal(cargo.visualContact, false);
});

test("disabled freighters remain available briefly, then leave through a bounded cleanup state", () => {
  const cargo = createNpc({ id: "abandoned-freighter", role: "cargo", position: point(0, 0, 0) });
  cargo.disabled = true;
  cargo.state = "DISABLED";
  let events = [];
  for (let frame = 0; frame < 451; frame += 1) {
    events = stepNpc(cargo, 0.1, { playerPosition: point(0, 0, 3000), nearby: [cargo] });
  }
  assert.equal(cargo.state, "ABANDONED");
  assert.ok(events.some(event => event.type === "abandoned"));
});

test("traffic can enter the active scene along a route when the player is away from stations", () => {
  const world = createLocalWorld(42);
  const stations = [
    { id: "route-a", name: "Route A", position: point(0, 0, 0) },
    { id: "route-b", name: "Route B", position: point(10000, 0, 0) }
  ];
  const playerPosition = point(5000, 0, 0);
  stepLocalWorld(world, { position: playerPosition, criminality: 0 }, 0.1,
    { npcDensity: 100, asteroidDensity: 0, spawn: { cargo: true, police: false, pirate: false } },
    0.1, { stations });
  assert.equal(world.npcs.length, 1);
  const cargo = world.npcs[0];
  assert.ok(["route-a", "route-b"].includes(cargo.originStationId));
  const contactRange = Math.hypot(cargo.position.x - playerPosition.x, cargo.position.y - playerPosition.y, cargo.position.z - playerPosition.z);
  assert.ok(contactRange > NPC_VISUAL_RANGE);
  assert.ok(contactRange < NPC_SCANNER_RANGE);
  assert.equal(cargo.visualContact, false);
});

test("cargo ships evade the player briefly after being attacked", () => {
  const cargo = createNpc({ id: "provoked-cargo", role: "cargo", position: point(0, 0, 0), velocity: point(0, 0, -20) });
  cargo.playerThreatTimer = 10;
  stepNpc(cargo, 0.1, { playerPosition: point(0, 0, -500), playerCriminality: 8, nearby: [cargo] });
  assert.equal(cargo.state, "FLEE");
  assert.equal(cargo.targetId, "player");
  assert.ok(cargo.velocity.z > -20);
});

test("nearby police interrupt a pirate that is looting disabled cargo", () => {
  const pirate = createNpc({ id: "pirate-looting", role: "pirate", position: point(0, 0, 0) });
  const police = createNpc({ id: "police-intercept", role: "police", position: point(0, 0, 500) });
  const cargo = createNpc({ id: "cargo-disabled", role: "cargo", position: point(0, 0, -100) });
  pirate.state = "LOOT";
  pirate.targetId = cargo.id;
  police.state = "ATTACK";
  police.targetId = pirate.id;
  cargo.disabled = true;
  cargo.state = "DISABLED";
  stepNpc(pirate, 0.1, { playerPosition: point(0, 0, 3000), nearby: [pirate, police, cargo] });
  assert.equal(pirate.state, "ESCAPE");
  assert.equal(pirate.objective, "ESCAPE_POLICE");
});
