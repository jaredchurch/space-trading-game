import test from "node:test";
import assert from "node:assert/strict";
import { createCombatTuning, COMBAT_DEFAULTS } from "../src/simulation/combat-config.js";
import { createShipDefence, applyShipDamage, rechargeShields } from "../src/simulation/ship-defence.js";
import { createWeaponState, stepWeapon } from "../src/simulation/weapon-model.js";
import { createCriminality, addCriminality, decayCriminality, criminalityBand } from "../src/simulation/criminality-model.js";
import { createAsteroid, asteroidImpactDamage } from "../src/simulation/asteroid-model.js";
import { createNpc, stepNpc } from "../src/simulation/npc-model.js";
import { findForwardTarget, assistedDirection, findRayHit } from "../src/simulation/combat-targeting.js";
import { createInitialState, addStationCheckpoint, restoreLastStationCheckpoint, loadGame } from "../game-core.js";
import { createLocalWorld, stepLocalWorld, NPC_VISUAL_RANGE, NPC_SCANNER_RANGE, NPC_DESPAWN_RANGE } from "../src/simulation/local-world.js";
import { resolvePlayerShot, applyNpcAttack } from "../src/gameplay/combat-service.js";

test("combat tuning clamps values and keeps role toggles explicit", () => {
  const tuning = createCombatTuning({
    npcDensity: 1000, asteroidDensity: -1, playerStartHull: 35,
    spawn: { cargo: false, police: true, pirate: false },
    weapon: { shotsPerSecond: 99, autoAimStrength: 0.5 }
  });
  assert.equal(tuning.npcDensity, 100);
  assert.equal(tuning.asteroidDensity, 0);
  assert.equal(tuning.playerStartHull, 35);
  assert.deepEqual(tuning.spawn, { cargo: false, police: true, pirate: false });
  assert.equal(tuning.weapon.shotsPerSecond, 12);
  assert.equal(tuning.weapon.autoAimStrength, 0.5);
});

test("damage depletes shields first and overflows into hull", () => {
  const defence = createShipDefence({ shield: 20, hull: 80 });
  assert.deepEqual(applyShipDamage(defence, 35, 4), {
    applied: 35, shieldDamage: 20, hullDamage: 15, destroyed: false
  });
  assert.equal(defence.shield, 0);
  assert.equal(defence.hull, 65);
});

test("shields recharge only after quiet delay and hull never regenerates", () => {
  const defence = createShipDefence({ shield: 20, hull: 50 });
  applyShipDamage(defence, 10, 2);
  assert.equal(rechargeShields(defence, 1, 8, { delay: 8, rate: 5 }), 0);
  assert.equal(rechargeShields(defence, 0.1, 11, { delay: 8, rate: 5 }), 0.5);
  assert.equal(defence.hull, 50);
});

test("ship destruction is emitted once", () => {
  const defence = createShipDefence({ shield: 0, hull: 5 });
  assert.equal(applyShipDamage(defence, 10, 1).destroyed, true);
  assert.equal(applyShipDamage(defence, 10, 2).applied, 0);
});

test("weapon fires at cadence, overheats and waits for re-arm threshold", () => {
  const weapon = createWeaponState({ heatPerShot: 50, coolingPerSecond: 10, shotsPerSecond: 2, maxHeat: 100, rearmHeat: 40 });
  assert.equal(stepWeapon(weapon, 0.1, true).fired, true);
  for (let i = 0; i < 4; i += 1) assert.equal(stepWeapon(weapon, 0.1, true).fired, false);
  assert.equal(stepWeapon(weapon, 0.1, true).fired, true);
  for (let i = 0; i < 4; i += 1) assert.equal(stepWeapon(weapon, 0.1, true).fired, false);
  const overheated = stepWeapon(weapon, 0.1, true);
  assert.equal(overheated.overheated, true);
  assert.equal(stepWeapon(weapon, 0.1, true).fired, false);
  for (let i = 0; i < 60; i += 1) stepWeapon(weapon, 0.1, false);
  assert.equal(weapon.overheated, false);
});

test("criminality rises, decays and maps to legal standing bands", () => {
  const state = createCriminality();
  addCriminality(state, 45);
  assert.equal(criminalityBand(state.value), "criminal");
  for (let i = 0; i < 100; i += 1) decayCriminality(state, 0.1, 1);
  assert.ok(Math.abs(state.value - 35) < 1e-9);
  addCriminality(state, 1000);
  assert.equal(state.value, 100);
  assert.equal(criminalityBand(state.value), "most-wanted");
});

test("asteroids validate identifiers and impact damage has a safe threshold", () => {
  assert.throws(() => createAsteroid({ id: "<script>" }), /ID/);
  assert.equal(asteroidImpactDamage(10), 0);
  assert.ok(asteroidImpactDamage(100) <= 45);
  const asteroid = createAsteroid({ id: "rock-1", durability: 30 });
  assert.equal(asteroid.kind, "asteroid");
});

test("NPCs accept only the three approved roles and safe IDs", () => {
  assert.throws(() => createNpc({ id: "x", role: "bounty-hunter" }), /role/);
  assert.throws(() => createNpc({ id: "bad id", role: "cargo" }), /ID/);
  assert.equal(createNpc({ id: "cargo-1", role: "cargo", mining: true }).mining, true);
});

test("cargo ships flee when any NPC attacks them", () => {
  const cargo = createNpc({ id: "cargo-victim", role: "cargo", position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: -20 } });
  const attacker = createNpc({ id: "attacking-police", role: "police", position: { x: 0, y: 0, z: -300 }, velocity: { x: 0, y: 0, z: 20 } });
  const outcome = applyNpcAttack(cargo, 8, 1, attacker);
  assert.equal(outcome.applied, 8);
  assert.equal(cargo.lastAttackerId, attacker.id);
  assert.equal(cargo.threatTimer, 15);
  stepNpc(cargo, 0.1, {
    playerPosition: { x: 2000, y: 0, z: 0 },
    nearby: [attacker]
  });
  assert.equal(cargo.state, "FLEE");
  assert.equal(cargo.objective, "EVADE_ATTACKER");
  assert.equal(cargo.targetId, attacker.id);
  assert.ok(cargo.velocity.z > -20, "cargo should turn away from the attacker rather than continue its trade route");
});

test("NPC traffic speeds leave more time to acquire and engage targets", () => {
  const cargo = createNpc({ id: "slow-cargo", role: "cargo" });
  const mining = createNpc({ id: "slow-miner", role: "cargo", mining: true });
  const police = createNpc({ id: "steady-police", role: "police" });
  const pirate = createNpc({ id: "steady-pirate", role: "pirate" });
  assert.equal(cargo.maxSpeed, 34);
  assert.equal(mining.maxSpeed, 28);
  assert.equal(police.maxSpeed, 45);
  assert.equal(pirate.maxSpeed, 52);
  assert.ok(cargo.turnRate < police.turnRate && police.turnRate < pirate.turnRate);
});

test("target acquisition selects the nearest target inside the forward cone", () => {
  const actors = [
    { id: "far", position: { x: 0, y: 0, z: -500 }, defence: { destroyed: false } },
    { id: "near", position: { x: 0, y: 0, z: -250 }, defence: { destroyed: false } },
    { id: "off-axis", position: { x: 100, y: 0, z: -100 }, defence: { destroyed: false } }
  ];
  const target = findForwardTarget({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, actors, { range: 1000, toleranceDegrees: 3 });
  assert.equal(target.actor.id, "near");
  const assisted = assistedDirection({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, target, 0.5);
  assert.equal(assisted.z, -1);
});

test("target acquisition supports ships, asteroids, stations, planets and stars", () => {
  for (const kind of ["npc", "asteroid", "station", "planet", "star"]) {
    const actor = {
      id: `target-${kind}`, kind, role: kind === "npc" ? "cargo" : undefined,
      position: { x: 0, y: 0, z: -250 }, radius: 40
    };
    const target = findForwardTarget(
      { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, [actor],
      { range: 1000, toleranceDegrees: 3 }
    );
    assert.equal(target?.actor, actor, `${kind} must be eligible for target acquisition`);
  }
});

test("local world stays within hard actor caps and honours spawn toggles", () => {
  const world = createLocalWorld(1234);
  const player = { position: { x: 0, y: 0, z: 0 }, criminality: 0 };
  const tuning = createCombatTuning({ npcDensity: 100, asteroidDensity: 100 });
  for (let i = 0; i < 1200; i += 1) stepLocalWorld(world, player, 0.1, tuning, i / 10);
  assert.ok(world.npcs.length <= COMBAT_DEFAULTS.world.maxNpcs);
  assert.ok(world.asteroids.length <= COMBAT_DEFAULTS.world.maxAsteroids);
  const policeOnly = createLocalWorld(2);
  const policeTuning = createCombatTuning({ npcDensity: 100, asteroidDensity: 0, spawn: { cargo: false, police: true, pirate: false } });
  for (let i = 0; i < 600; i += 1) stepLocalWorld(policeOnly, player, 0.1, policeTuning, i / 10);
  assert.ok(policeOnly.npcs.every(npc => npc.role === "police"));
  assert.equal(policeOnly.asteroids.length, 0);
});

test("laser ray hits the nearest actor volume rather than any target in a broad cone", () => {
  const actors = [
    { id: "behind", kind: "npc", position: { x: 0, y: 0, z: -400 }, defence: { destroyed: false } },
    { id: "near", kind: "npc", position: { x: 0, y: 0, z: -200 }, defence: { destroyed: false } },
    { id: "off-ray", kind: "npc", position: { x: 80, y: 0, z: -100 }, defence: { destroyed: false } }
  ];
  const hit = findRayHit({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, actors, { range: 1000 });
  assert.equal(hit.actor.id, "near");
});

test("station checkpoint history is bounded, refreshed at the current station and restorable", () => {
  let state = createInitialState();
  state = { ...state, credits: 420 };
  state = addStationCheckpoint(state, "Greenhaven");
  state = { ...state, credits: 350, location: "Ironfall", shipShields: 20, shipHull: 55 };
  state = addStationCheckpoint(state, "Ironfall");
  assert.equal(state.stationCheckpoints.length, 2);
  state = { ...state, credits: 999 };
  const restored = restoreLastStationCheckpoint(state);
  assert.equal(restored.location, "Ironfall");
  assert.equal(restored.credits, 350);
  assert.equal(restored.shipShields, 20);
  assert.equal(restored.shipHull, 55);
  const returned = addStationCheckpoint({ ...restored, location: "Greenhaven", credits: 310 }, "Greenhaven");
  assert.equal(returned.stationCheckpoints.length, 3);
  const refreshed = addStationCheckpoint({ ...returned, credits: 300 }, "Greenhaven");
  assert.equal(refreshed.stationCheckpoints.length, 3);
  assert.equal(refreshed.stationCheckpoints.at(-1).credits, 300);
});

test("legacy saves migrate to a validated station checkpoint", () => {
  const legacy = { ...createInitialState() };
  delete legacy.stationCheckpoints;
  delete legacy.criminality;
  legacy.unexpectedField = "ignore me";
  legacy.cargo.unexpectedCargo = 999;
  const storage = { getItem: () => JSON.stringify(legacy) };
  const migrated = loadGame(storage);
  assert.equal(migrated.criminality, 0);
  assert.equal(migrated.shipShields, 100);
  assert.equal(migrated.shipHull, 100);
  assert.equal(migrated.stationCheckpoints.length, 1);
  assert.equal(migrated.stationCheckpoints[0].location, "Greenhaven");
  assert.equal(migrated.unexpectedField, undefined);
  assert.equal(migrated.cargo.unexpectedCargo, undefined);
});

test("pirates attack nearby cargo and cargo ships flee from pirates", () => {
  const pirate = createNpc({ id: "pirate-1", role: "pirate", position: { x: 0, y: 0, z: 0 } });
  const cargo = createNpc({ id: "cargo-1", role: "cargo", position: { x: 0, y: 0, z: -300 } });
  const attacks = stepNpc(pirate, 0.1, { playerPosition: { x: 0, y: 0, z: 2000 }, nearby: [pirate, cargo] });
  assert.equal(pirate.state, "ATTACK");
  assert.equal(attacks[0].targetId, "cargo-1");
  stepNpc(cargo, 0.1, { playerPosition: { x: 0, y: 0, z: 2000 }, nearby: [pirate, cargo] });
  assert.equal(cargo.state, "FLEE");
});

test("police only pursue a locally detected wanted player", () => {
  const police = createNpc({ id: "police-1", role: "police", position: { x: 0, y: 0, z: 0 } });
  const playerPosition = { x: 0, y: 0, z: -500 };
  stepNpc(police, 0.1, { playerPosition, playerCriminality: 80, nearby: [police] });
  assert.notEqual(police.targetId, "player");
  police.detection = "identified";
  stepNpc(police, 0.1, { playerPosition, playerCriminality: 80, nearby: [police] });
  assert.equal(police.targetId, "player");
  assert.equal(police.state, "ATTACK");
});

test("criminality decay pauses briefly while offences are ongoing", () => {
  const state = createCriminality();
  addCriminality(state, 20, 5);
  assert.equal(decayCriminality(state, 0.1, 0.08, 5.5), 20);
  assert.ok(Math.abs(decayCriminality(state, 0.1, 0.08, 6.1) - 19.992) < 1e-9);
});

test("cargo ships break the attacker's firing line after a confirmed player hit", () => {
  const player = { position: { x: 0, y: 0, z: 0 } };
  const cargo = createNpc({
    id: "evasive-cargo", role: "cargo",
    position: { x: 0, y: 0, z: -200 },
    velocity: { x: 0, y: 0, z: -34 }
  });
  const weapon = createWeaponState({ damage: 18, range: 1800 });
  const criminality = createCriminality();
  const tuning = createCombatTuning({ weapon: { targetRange: 1200, orientationTolerance: 3, autoAimStrength: 0 } });
  const shot = resolvePlayerShot({
    player, weapon, actors: [cargo], forward: { x: 0, y: 0, z: -1 },
    criminality, tuning, now: 12
  });
  assert.equal(shot.target, cargo);
  assert.equal(cargo.lastAttackerId, "player");

  let maximumLateralOffset = 0;
  for (let frame = 0; frame < 50; frame += 1) {
    stepNpc(cargo, 0.1, {
      playerPosition: player.position,
      playerVelocity: { x: 0, y: 0, z: 0 },
      nearby: [cargo]
    });
    maximumLateralOffset = Math.max(maximumLateralOffset, Math.abs(cargo.position.x), Math.abs(cargo.position.y));
  }

  const speed = Math.hypot(cargo.velocity.x, cargo.velocity.y, cargo.velocity.z);
  assert.equal(cargo.state, "FLEE");
  assert.ok(maximumLateralOffset > 40,
    "cargo should make substantial lateral manoeuvres instead of simply running straight away");
  assert.ok(speed > cargo.maxSpeed,
    "cargo should use a short evasive speed boost while under attack");
});

test("player laser damages a civilian target and records criminality", () => {
  const player = { position: { x: 0, y: 0, z: 0 } };
  const target = createNpc({ id: "cargo-hit", role: "cargo", position: { x: 0, y: 0, z: -200 } });
  const weapon = createWeaponState({ damage: 18, range: 1800 });
  const criminality = createCriminality();
  const tuning = createCombatTuning({ weapon: { targetRange: 1200, orientationTolerance: 3, autoAimStrength: 0 } });
  const result = resolvePlayerShot({
    player, weapon, actors: [target], forward: { x: 0, y: 0, z: -1 },
    criminality, tuning, now: 12
  });
  assert.equal(result.target.id, "cargo-hit");
  assert.equal(target.defence.shield, 82);
  assert.equal(target.playerThreatTimer, 15);
  assert.equal(criminality.value, 8);
  assert.equal(criminality.lastOffenceAt, 12);
});

test("player laser resolves a confirmed hit when aiming in the reverse camera direction", () => {
  const player = { position: { x: 0, y: 0, z: 0 } };
  const target = createNpc({ id: "reverse-camera-hit", role: "pirate", position: { x: 0, y: 0, z: 200 } });
  const weapon = createWeaponState({ damage: 18, range: 1800 });
  const criminality = createCriminality();
  const tuning = createCombatTuning({ weapon: { targetRange: 1200, orientationTolerance: 3, autoAimStrength: 0 } });
  const result = resolvePlayerShot({
    player, weapon, actors: [target], forward: { x: 0, y: 0, z: 1 },
    criminality, tuning, now: 16
  });
  assert.equal(result.target.id, "reverse-camera-hit");
  assert.ok(result.hit.applied > 0);
  assert.equal(target.defence.shield, 82);
});

test("NPC starting defence tuning applies to newly spawned ships", () => {
  const world = createLocalWorld(99);
  const player = { position: { x: 0, y: 0, z: 0 }, criminality: 0 };
  const tuning = createCombatTuning({
    npcDensity: 100, asteroidDensity: 0, npcStartShield: 45, npcStartHull: 25,
    spawn: { cargo: true, police: false, pirate: false }
  });
  stepLocalWorld(world, player, 0.1, tuning, 0.1, { playerForward: { x: 0, y: 0, z: -1 } });
  assert.equal(world.npcs.length, 1);
  assert.equal(world.npcs[0].role, "cargo");
  assert.equal(world.npcs[0].defence.shield, 45);
  assert.equal(world.npcs[0].defence.hull, 25);
  const spawnedDistance = Math.hypot(world.npcs[0].position.x, world.npcs[0].position.y, world.npcs[0].position.z);
  assert.ok(spawnedDistance > NPC_VISUAL_RANGE && spawnedDistance < NPC_SCANNER_RANGE);
  assert.equal(world.npcs[0].visualContact, false);
  assert.notEqual(world.npcs[0].playerDetection, "unknown");
});

test("NPC shields recharge after damage without restoring hull", () => {
  const world = createLocalWorld(7);
  const npc = createNpc({ id: "cargo-recharge", role: "cargo", position: { x: 0, y: 0, z: -100 } });
  npc.defence.shield = 50;
  npc.defence.hull = 70;
  npc.defence.lastDamageAt = 0;
  world.npcs.push(npc);
  world.spawnTimer = 10;
  stepLocalWorld(world, { position: { x: 0, y: 0, z: 0 }, criminality: 0 }, 0.1, { npcDensity: 0, asteroidDensity: 0 }, 9);
  assert.equal(npc.defence.shield, 50.5);
  assert.equal(npc.defence.hull, 70);
});

test("model boundaries reject malformed targeting and simulation inputs", () => {
  const actor = { id: "cargo-guard", position: { x: 0, y: 0, z: -10 }, defence: { destroyed: false } };
  assert.equal(findForwardTarget({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, [actor], { range: NaN }), null);
  assert.equal(findForwardTarget({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, [actor], { toleranceDegrees: NaN }), null);
  const npc = createNpc({ id: "cargo-guard-2", role: "cargo", position: { x: 0, y: 0, z: 0 } });
  assert.deepEqual(stepNpc(npc, 0.1, { playerPosition: { x: NaN, y: 0, z: 0 } }), []);
  assert.deepEqual(stepLocalWorld(createLocalWorld(5), { position: { x: NaN, y: 0, z: 0 } }, 0.1), []);
});

test("shield recharge uses safe defaults for malformed delay and rate", () => {
  const defence = createShipDefence({ shield: 50, hull: 100 });
  defence.lastDamageAt = 0;
  assert.equal(rechargeShields(defence, 0.1, 9, { delay: NaN, rate: NaN }), 0.5);
  assert.equal(rechargeShields(defence, 0.1, 1, { delay: -1, rate: 100000 }), 0);
});

test("model helpers safely handle null option objects", () => {
  assert.equal(createShipDefence(null).maxShield, 100);
  assert.equal(rechargeShields(createShipDefence(null), 0.1, 1, null), 0);
  const actor = { id: "null-options", position: { x: 0, y: 0, z: -20 }, defence: { destroyed: false } };
  assert.equal(findForwardTarget({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, [actor], null).actor.id, "null-options");
  assert.equal(findRayHit({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, [actor], null).actor.id, "null-options");
  assert.equal(asteroidImpactDamage(100, null), 45);
  assert.deepEqual(stepNpc(null, 0.1, null), []);
});

test("weapon state is re-bounded before every simulation step", () => {
  const weapon = createWeaponState();
  weapon.heat = NaN;
  weapon.shotsPerSecond = 1000;
  weapon.coolingPerSecond = Infinity;
  const result = stepWeapon(weapon, 0.1, true);
  assert.equal(result.fired, true);
  assert.equal(Number.isFinite(weapon.heat), true);
  assert.equal(weapon.shotsPerSecond, 20);
  assert.equal(weapon.coolingPerSecond, COMBAT_DEFAULTS.weapon.coolingPerSecond);
});

test("checkpoint helpers retain only validated allowlisted snapshot fields", () => {
  let state = createInitialState();
  state.stationCheckpoints[0].unexpectedCheckpointField = "ignore";
  state = addStationCheckpoint(state, "Greenhaven");
  assert.equal(state.stationCheckpoints[0].unexpectedCheckpointField, undefined);
  const restored = restoreLastStationCheckpoint(state);
  assert.equal(restored.stationCheckpoints[0].unexpectedCheckpointField, undefined);
});


test("scanner visibility is independent of NPC lifetime", () => {
  assert.equal(NPC_SCANNER_RANGE, 4200);
  assert.ok(NPC_DESPAWN_RANGE > NPC_SCANNER_RANGE);
  const world = createLocalWorld(77);
  const player = { position: { x: 0, y: 0, z: 0 }, criminality: 0 };
  const npc = createNpc({ id: "scanner-contact", role: "cargo", position: { x: 0, y: 0, z: -3000 }, routeEnd: { x: 0, y: 0, z: -8000 } });
  world.npcs.push(npc);
  world.spawnTimer = 10;
  stepLocalWorld(world, player, 0.1, { npcDensity: 0, asteroidDensity: 0 }, 1);
  assert.equal(npc.visualContact, false);
  assert.equal(npc.playerDetection, "detected");
  npc.position.z = -1000;
  stepLocalWorld(world, player, 0.1, { npcDensity: 0, asteroidDensity: 0 }, 1.1);
  assert.equal(npc.visualContact, true);
  npc.position.z = -(NPC_DESPAWN_RANGE + 10);
  stepLocalWorld(world, player, 0.1, { npcDensity: 0, asteroidDensity: 0 }, 1.2);
  assert.equal(world.npcs.includes(npc), true);
  assert.equal(npc.visualContact, false);
  assert.equal(npc.playerDetection, "unknown");
});

test("player laser aim converges on a valid forward target without broadening collision", () => {
  const player = { position: { x: 0, y: 0, z: 0 } };
  const target = createNpc({ id: "converging-target", role: "pirate", position: { x: 8, y: 0, z: -200 } });
  const weapon = createWeaponState({ damage: 18, range: 1800 });
  const criminality = createCriminality();
  const tuning = createCombatTuning({ weapon: { targetRange: 1200, orientationTolerance: 3, autoAimStrength: 0 } });
  const result = resolvePlayerShot({
    player, weapon, actors: [target], forward: { x: 0, y: 0, z: -1 },
    criminality, tuning, now: 15
  });
  assert.equal(result.target.id, "converging-target");
  assert.ok(Math.abs(result.direction.x) > 0.03);
  assert.ok(result.hit.applied > 0);
});


test("player laser direction converges on the reticle in all four camera directions", () => {
  const scenarios = [
    { id: "forward", forward: { x: 0, y: 0, z: -1 }, position: { x: 0, y: 0, z: -200 } },
    { id: "backward", forward: { x: 0, y: 0, z: 1 }, position: { x: 0, y: 0, z: 200 } },
    { id: "left", forward: { x: -1, y: 0, z: 0 }, position: { x: -200, y: 0, z: 0 } },
    { id: "right", forward: { x: 1, y: 0, z: 0 }, position: { x: 200, y: 0, z: 0 } }
  ];
  for (const scenario of scenarios) {
    const player = { position: { x: 0, y: 0, z: 0 } };
    const target = createNpc({ id: `reticle-${scenario.id}`, role: "pirate", position: scenario.position });
    const weapon = createWeaponState({ damage: 18, range: 1800 });
    const criminality = createCriminality();
    const tuning = createCombatTuning({
      weapon: { targetRange: 1200, orientationTolerance: 3, autoAimStrength: 0 }
    });
    const result = resolvePlayerShot({
      player, weapon, actors: [target], forward: scenario.forward,
      criminality, tuning, now: 20
    });
    assert.equal(result.target.id, target.id, `${scenario.id} camera should hit its reticle target`);
    assert.deepEqual(result.direction, scenario.forward);
    assert.ok(result.hit.applied > 0);
  }
});
