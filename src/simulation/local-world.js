import { COMBAT_DEFAULTS, createCombatTuning } from "./combat-config.js";
import { createAsteroid, stepAsteroid } from "./asteroid-model.js";
import { createNpc, stepNpc } from "./npc-model.js";
import { rechargeShields } from "./ship-defence.js";

const finiteVector = value => value && Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z);
const distance = (a, b) => finiteVector(a) && finiteVector(b) ? Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) : Infinity;
const randomVector = (random, radius) => {
  const z = random() * 2 - 1;
  const angle = random() * Math.PI * 2;
  const ring = Math.sqrt(Math.max(0, 1 - z * z));
  return { x: Math.cos(angle) * ring * radius, y: z * radius, z: Math.sin(angle) * ring * radius };
};

export function createLocalWorld(seed = null) {
  // Seeded randomness is for repeatable tests only; it is not a security control.
  let random = Math.random;
  if (Number.isInteger(seed)) {
    let state = seed >>> 0 || 1;
    random = () => {
      state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
      return (state >>> 0) / 4294967296;
    };
  }
  return { npcs: [], asteroids: [], elapsed: 0, spawnTimer: 0, nextActor: 1, random };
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
  const stationPosition = finiteVector(env.stationPosition) ? env.stationPosition : null;
  const tradeRouteEnd = finiteVector(env.tradeRouteEnd) ? env.tradeRouteEnd : null;
  world.elapsed += dt;
  world.spawnTimer -= dt;
  const activeRange = COMBAT_DEFAULTS.world.activeRange;
  world.npcs = world.npcs.slice(-COMBAT_DEFAULTS.world.maxNpcs).filter(actor => actor && actor.defence && !actor.defence.destroyed && finiteVector(actor.position) && distance(actor.position, player.position) < activeRange * 1.25);
  world.asteroids = world.asteroids.slice(-COMBAT_DEFAULTS.world.maxAsteroids).filter(actor => actor && actor.defence && !actor.defence.destroyed && finiteVector(actor.position) && distance(actor.position, player.position) < activeRange * 1.25);

  if (world.spawnTimer <= 0) {
    world.spawnTimer = COMBAT_DEFAULTS.world.spawnInterval;
    const stationDistance = stationPosition ? distance(player.position, stationPosition) : Infinity;
    const nearStation = stationDistance < 4500;
    const nearTradeRoute = env.nearTradeRoute === true;
    const nearAsteroidField = env.nearAsteroidField === true;
    const actorCount = world.npcs.length;
    const chance = tuning.npcDensity / 100;
    if (actorCount < COMBAT_DEFAULTS.world.maxNpcs && random() < chance) {
      const roleWeights = [
        ["cargo", nearStation || nearTradeRoute ? 4 : 2],
        ["police", nearStation || nearTradeRoute ? 3 : 0.8],
        ["pirate", nearTradeRoute || nearAsteroidField ? 2.5 : 1]
      ].filter(([role]) => tuning.spawn[role]);
      const totalWeight = roleWeights.reduce((sum, [, weight]) => sum + weight, 0);
      if (roleWeights.length) {
        let selection = random() * totalWeight;
        let role = roleWeights[0][0];
        for (const [candidate, weight] of roleWeights) {
          selection -= weight;
          if (selection <= 0) { role = candidate; break; }
        }
        const offset = randomVector(random, 1500 + random() * 1800);
        const mining = role === "cargo" && random() < (nearAsteroidField ? 0.7 : 0.12);
        const baseSpeed = role === "pirate" ? 85 : role === "police" ? 78 : mining ? 55 : 62;
        const maxSpeed = baseSpeed * (0.75 + random() * 0.5);
        let velocity = randomVector(random, role === "pirate" ? 65 : 45);
        if ((role === "cargo" || role === "police") && stationPosition && tradeRouteEnd && (nearStation || nearTradeRoute)) {
          const route = {
            x: tradeRouteEnd.x - stationPosition.x,
            y: tradeRouteEnd.y - stationPosition.y,
            z: tradeRouteEnd.z - stationPosition.z
          };
          const routeLength = Math.hypot(route.x, route.y, route.z) || 1;
          const direction = random() < 0.5 ? 1 : -1;
          const speed = maxSpeed;
          velocity = {
            x: route.x / routeLength * speed * direction,
            y: route.y / routeLength * speed * direction,
            z: route.z / routeLength * speed * direction
          };
        }
        const npc = createNpc({
          id: makeId(world, role), role, position: {
            x: player.position.x + offset.x, y: player.position.y + offset.y, z: player.position.z + offset.z
          }, velocity,
          shield: COMBAT_DEFAULTS.maxShield * tuning.npcStartShield / 100,
          hull: COMBAT_DEFAULTS.maxHull * tuning.npcStartHull / 100,
          mining, maxSpeed
        });
        if (npc.defence.shield < npc.defence.maxShield) npc.defence.lastDamageAt = safeNow;
        world.npcs.push(npc);
      }
    }
    if (world.asteroids.length < COMBAT_DEFAULTS.world.maxAsteroids && random() < Math.min(1, tuning.asteroidDensity / 100 * (nearAsteroidField ? 1.7 : 0.55))) {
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
    events.push(...stepNpc(npc, dt, { playerPosition: player.position, playerCriminality: Number.isFinite(player.criminality) ? Math.max(0, Math.min(100, player.criminality)) : 0, nearby: allActors }));
    const playerRange = COMBAT_DEFAULTS.scanner.playerRange;
    const playerDistance = distance(npc.position, player.position);
    npc.playerDetection = playerDistance < playerRange * 0.35 ? "identified"
      : playerDistance < playerRange * 0.65 ? "classified"
      : playerDistance < playerRange ? "detected" : "unknown";
    const range = npc.role === "police" ? COMBAT_DEFAULTS.scanner.policeRange
      : npc.mining ? COMBAT_DEFAULTS.scanner.miningRange : COMBAT_DEFAULTS.scanner.civilianRange;
    const separation = distance(npc.position, player.position);
    npc.detection = separation < range * 0.35 ? "identified"
      : separation < range * 0.65 ? "classified"
      : separation < range ? "detected" : "unknown";
    npc.asteroidContacts = npc.mining
      ? world.asteroids.filter(asteroid => distance(npc.position, asteroid.position) < npc.asteroidScannerRange).slice(0, 8).map(asteroid => asteroid.id)
      : [];
  }
  return events;
}
