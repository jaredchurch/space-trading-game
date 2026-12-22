import { COMBAT_DEFAULTS, createCombatTuning } from "./combat-config.js";
import { createAsteroid, stepAsteroid } from "./asteroid-model.js";
import { createNpc, stepNpc, PLAYER_COLLISION_RADIUS } from "./npc-model.js";
import { rechargeShields } from "./ship-defence.js";
import { selectNpcRole } from "./traffic-profile.js";

export const NPC_VISUAL_RANGE = 1800;
export const NPC_SCANNER_RANGE = COMBAT_DEFAULTS.scanner.playerRange;
// Retained as a compatibility/reference value. Live NPCs are no longer removed at this distance.
export const NPC_DESPAWN_RANGE = NPC_SCANNER_RANGE + 700;

const finiteVector = value => value && Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z);
const distance = (a, b) => finiteVector(a) && finiteVector(b) ? Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) : Infinity;
const randomVector = (random, radius) => {
  const z = random() * 2 - 1;
  const angle = random() * Math.PI * 2;
  const ring = Math.sqrt(Math.max(0, 1 - z * z));
  return { x: Math.cos(angle) * ring * radius, y: z * radius, z: Math.sin(angle) * ring * radius };
};

function randomForwardOffset(random, forward) {
  if (!finiteVector(forward)) return randomVector(random, 1100);
  const magnitude = Math.hypot(forward.x, forward.y, forward.z) || 1;
  const f = { x: forward.x / magnitude, y: forward.y / magnitude, z: forward.z / magnitude };
  const referenceUp = Math.abs(f.y) > 0.92 ? { x: 0, y: 0, z: 1 } : { x: 0, y: 1, z: 0 };
  let right = {
    x: f.y * referenceUp.z - f.z * referenceUp.y,
    y: f.z * referenceUp.x - f.x * referenceUp.z,
    z: f.x * referenceUp.y - f.y * referenceUp.x
  };
  const rightLength = Math.hypot(right.x, right.y, right.z) || 1;
  right = { x: right.x / rightLength, y: right.y / rightLength, z: right.z / rightLength };
  const up = {
    x: right.y * f.z - right.z * f.y,
    y: right.z * f.x - right.x * f.z,
    z: right.x * f.y - right.y * f.x
  };
  const angle = 0.18 + random() * 0.48;
  const azimuth = random() * Math.PI * 2;
  const distanceFromPlayer = NPC_VISUAL_RANGE + 400 + random() * (NPC_SCANNER_RANGE - NPC_VISUAL_RANGE - 700);
  const forwardScale = Math.cos(angle) * distanceFromPlayer;
  const sideScale = Math.sin(angle) * distanceFromPlayer;
  return {
    x: f.x * forwardScale + (right.x * Math.cos(azimuth) + up.x * Math.sin(azimuth)) * sideScale,
    y: f.y * forwardScale + (right.y * Math.cos(azimuth) + up.y * Math.sin(azimuth)) * sideScale,
    z: f.z * forwardScale + (right.z * Math.cos(azimuth) + up.z * Math.sin(azimuth)) * sideScale
  };
}

function routeProjection(point, start, end) {
  const route = { x: end.x - start.x, y: end.y - start.y, z: end.z - start.z };
  const lengthSquared = route.x ** 2 + route.y ** 2 + route.z ** 2;
  const t = lengthSquared > 0
    ? Math.max(0, Math.min(1, ((point.x - start.x) * route.x + (point.y - start.y) * route.y + (point.z - start.z) * route.z) / lengthSquared))
    : 0;
  const projected = { x: start.x + route.x * t, y: start.y + route.y * t, z: start.z + route.z * t };
  return { point: projected, t, distance: distance(point, projected), route };
}

function chooseTradeRoute(random, playerPosition, stations) {
  if (!Array.isArray(stations) || stations.length < 2) return null;
  const ordered = stations.filter(station => station && typeof station.id === "string" && finiteVector(station.position));
  if (ordered.length < 2) return null;
  let nearestStation = null;
  for (const station of ordered) {
    const candidateDistance = distance(playerPosition, station.position);
    if (!nearestStation || candidateDistance < nearestStation.distance) nearestStation = { station, distance: candidateDistance };
  }
  const pair = [ordered[0], ordered[1]];
  const dock = station => finiteVector(station.dockPosition) ? station.dockPosition : station.position;
  if (nearestStation && nearestStation.distance <= 900) {
    pair[0] = nearestStation.station;
    pair[1] = ordered.find(station => station.id !== pair[0].id) ?? ordered[1];
    const destinationPoint = dock(pair[1]);
    const route = routeProjection(playerPosition, pair[0].position, destinationPoint);
    const direction = { x: destinationPoint.x - pair[0].position.x, y: destinationPoint.y - pair[0].position.y, z: destinationPoint.z - pair[0].position.z };
    const size = Math.hypot(direction.x, direction.y, direction.z) || 1;
    const position = {
      x: pair[0].position.x + direction.x / size * 360,
      y: pair[0].position.y + direction.y / size * 360,
      z: pair[0].position.z + direction.z / size * 360
    };
    return { origin: pair[0], destination: pair[1], position, routeEnd: destinationPoint, direction: { x: direction.x / size, y: direction.y / size, z: direction.z / size } };
  }
  const route = routeProjection(playerPosition, pair[0].position, dock(pair[1]));
  if (route.distance > 1800) return null;
  const reverse = random() < 0.5;
  const origin = reverse ? pair[1] : pair[0];
  const destination = reverse ? pair[0] : pair[1];
  const t = Math.max(0.1, Math.min(0.9, (reverse ? 1 - route.t : route.t) + (random() - 0.5) * 0.2));
  const start = origin.position, end = dock(destination);
  const direction = { x: end.x - start.x, y: end.y - start.y, z: end.z - start.z };
  const size = Math.hypot(direction.x, direction.y, direction.z) || 1;
  const position = {
    x: start.x + direction.x * t + (random() - 0.5) * 220,
    y: start.y + direction.y * t + (random() - 0.5) * 220,
    z: start.z + direction.z * t + (random() - 0.5) * 220
  };
  return { origin, destination, position, routeEnd: end, direction: { x: direction.x / size, y: direction.y / size, z: direction.z / size } };
}

export function createLocalWorld(seed = null) {
  let random = Math.random;
  if (Number.isInteger(seed)) {
    let state = seed >>> 0 || 1;
    random = () => {
      state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
      return (state >>> 0) / 4294967296;
    };
  }
  return { npcs: [], asteroids: [], stations: [], elapsed: 0, spawnTimer: 0, nextActor: 1, random };
}

function makeId(world, prefix) {
  const id = `${prefix}-${world.nextActor++}`;
  if (!/^[a-z0-9_-]{1,64}$/.test(id)) throw new Error("Generated actor ID is invalid");
  return id;
}

export function stepLocalWorld(world, player, dt, tuningInput = {}, now = null, environment = {}) {
  if (!world || !Array.isArray(world.npcs) || !Array.isArray(world.asteroids) ||
      typeof world.random !== "function" || !finiteVector(player?.position) ||
      !Number.isFinite(dt) || dt <= 0 || dt > 0.1) return [];
  const tuning = createCombatTuning(tuningInput);
  const events = [];
  world.elapsed = Number.isFinite(world.elapsed) ? world.elapsed : 0;
  world.spawnTimer = Number.isFinite(world.spawnTimer) ? world.spawnTimer : 0;
  world.nextActor = Number.isSafeInteger(world.nextActor) && world.nextActor > 0 ? world.nextActor : 1;
  const safeNow = Number.isFinite(now) ? now : world.elapsed + dt;
  const random = () => {
    const value = world.random();
    return Number.isFinite(value) ? Math.max(0, Math.min(0.999999999, value)) : Math.random();
  };
  const env = environment && typeof environment === "object" ? environment : {};
  if (Array.isArray(env.stations)) world.stations = env.stations;
  const stationPosition = finiteVector(env.stationPosition) ? env.stationPosition : null;
  const tradeRouteEnd = finiteVector(env.tradeRouteEnd) ? env.tradeRouteEnd : null;
  world.elapsed += dt;
  world.spawnTimer -= dt;

  // NPC lifetime is independent of player/scanner distance. The active population is
  // bounded, but ships remain simulated until they dock, escape or are destroyed.
  world.npcs = world.npcs.filter(actor => actor && actor.defence && !actor.defence.destroyed &&
    finiteVector(actor.position) && !["DOCKED", "ESCAPED", "ABANDONED"].includes(actor.state));
  const activeRange = COMBAT_DEFAULTS.world.activeRange;
  world.asteroids = world.asteroids.slice(-COMBAT_DEFAULTS.world.maxAsteroids).filter(actor =>
    actor && actor.defence && !actor.defence.destroyed && finiteVector(actor.position) &&
    distance(actor.position, player.position) < activeRange * 1.25);

  if (world.spawnTimer <= 0) {
    world.spawnTimer = COMBAT_DEFAULTS.world.spawnInterval;
    const nearestStationDistance = world.stations.length
      ? Math.min(...world.stations.filter(item => finiteVector(item.position)).map(item => distance(player.position, item.position)))
      : stationPosition ? distance(player.position, stationPosition) : Infinity;
    const nearStation = nearestStationDistance < 4500;
    const nearTradeRoute = env.nearTradeRoute === true;
    const nearAsteroidField = env.nearAsteroidField === true;
    const chance = tuning.npcDensity / 100;
    if (world.npcs.length < COMBAT_DEFAULTS.world.maxNpcs && random() < chance) {
      const profile = env.trafficProfile ?? { cargo: 94, police: 5, pirate: 1 };
      const eligibleProfile = {
        cargo: tuning.spawn.cargo ? profile.cargo : 0,
        police: tuning.spawn.police ? profile.police : 0,
        pirate: tuning.spawn.pirate ? profile.pirate : 0
      };
      const role = selectNpcRole(random, eligibleProfile, { nearStation, nearTradeRoute, nearAsteroidField });
      if (tuning.spawn[role]) {
        const route = chooseTradeRoute(random, player.position, world.stations);
        let position;
        let velocity;
        let routeStart = null;
        let routeEnd = null;
        let originStationId = null;
        let destinationStationId = null;
        let patrolWaypoints = [];
        if (route) {
          position = route.position;
          velocity = { x: route.direction.x * 34, y: route.direction.y * 34, z: route.direction.z * 34 };
          routeStart = route.origin.position;
          routeEnd = route.routeEnd;
          originStationId = route.origin.id;
          destinationStationId = route.destination.id;
          patrolWaypoints = [route.origin.position, route.destination.position];
        } else if (!world.stations.length) {
          const offset = randomForwardOffset(random, env.playerForward);
          position = { x: player.position.x + offset.x, y: player.position.y + offset.y, z: player.position.z + offset.z };
          velocity = randomVector(random, role === "pirate" ? 22 : 16);
        }
        if (position && velocity) {
          const mining = role === "cargo" && random() < (nearAsteroidField ? 0.7 : 0.12);
          const baseSpeed = role === "pirate" ? 52 : role === "police" ? 45 : mining ? 28 : 34;
          const maxSpeed = baseSpeed * (0.85 + random() * 0.3);
          const npc = createNpc({
            id: makeId(world, role), role, position, velocity,
            shield: COMBAT_DEFAULTS.maxShield * tuning.npcStartShield / 100,
            hull: COMBAT_DEFAULTS.maxHull * tuning.npcStartHull / 100,
            mining, maxSpeed, routeStart, routeEnd, originStationId, destinationStationId,
            patrolWaypoints, dockRadius: route?.destination?.dockRadius, state: role === "police" || role === "pirate" ? "PATROL" : "CRUISE"
          });
          if (npc.defence.shield < npc.defence.maxShield) npc.defence.lastDamageAt = safeNow;
          world.npcs.push(npc);
        }
      }
    }
    if (world.asteroids.length < COMBAT_DEFAULTS.world.maxAsteroids &&
        random() < Math.min(1, tuning.asteroidDensity / 100 * (nearAsteroidField ? 1.7 : 0.55))) {
      const offset = randomVector(random, 900 + random() * 2600);
      const velocity = randomVector(random, 8 + random() * 14);
      world.asteroids.push(createAsteroid({
        id: makeId(world, "asteroid"),
        position: { x: player.position.x + offset.x, y: player.position.y + offset.y, z: player.position.z + offset.z },
        velocity,
        radius: 10 + random() * 26,
        durability: 35 + random() * 35
      }));
    }
  }

  const allActors = [...world.npcs, ...world.asteroids];
  for (const asteroid of world.asteroids) stepAsteroid(asteroid, dt);
  for (const npc of world.npcs) {
    rechargeShields(npc.defence, dt, safeNow);
    events.push(...stepNpc(npc, dt, {
      playerPosition: player.position,
      playerVelocity: finiteVector(player.velocity) ? player.velocity : { x: 0, y: 0, z: 0 },
      playerRadius: Number.isFinite(player.collisionRadius) ? player.collisionRadius : PLAYER_COLLISION_RADIUS,
      playerCriminality: Number.isFinite(player.criminality) ? Math.max(0, Math.min(100, player.criminality)) : 0,
      nearby: allActors
    }));
    const playerDistance = distance(npc.position, player.position);
    npc.visualContact = playerDistance <= NPC_VISUAL_RANGE;
    npc.playerDetection = playerDistance < NPC_SCANNER_RANGE * 0.35 ? "identified"
      : playerDistance < NPC_SCANNER_RANGE * 0.65 ? "classified"
      : playerDistance < NPC_SCANNER_RANGE ? "detected" : "unknown";
    const range = npc.role === "police" ? COMBAT_DEFAULTS.scanner.policeRange
      : npc.mining ? COMBAT_DEFAULTS.scanner.miningRange : COMBAT_DEFAULTS.scanner.civilianRange;
    npc.detection = playerDistance < range * 0.35 ? "identified"
      : playerDistance < range * 0.65 ? "classified"
      : playerDistance < range ? "detected" : "unknown";
    npc.asteroidContacts = npc.mining
      ? world.asteroids.filter(asteroid => distance(npc.position, asteroid.position) < npc.asteroidScannerRange).slice(0, 8).map(asteroid => asteroid.id)
      : [];
  }
  world.npcs = world.npcs.filter(actor => !["DOCKED", "ESCAPED", "ABANDONED"].includes(actor.state) && !actor.defence.destroyed);
  return events;
}
