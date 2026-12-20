export const COMBAT_DEFAULTS = Object.freeze({
  maxShield: 100,
  maxHull: 100,
  shieldRechargeDelay: 8,
  shieldRechargeRate: 5,
  weapon: Object.freeze({ shotsPerSecond: 4, heatPerShot: 13, coolingPerSecond: 18, maxHeat: 100, rearmHeat: 55, damage: 18, range: 1800 }),
  scanner: Object.freeze({ playerRange: 4200, civilianRange: 1800, policeRange: 3200, miningRange: 5200 }),
  world: Object.freeze({ maxNpcs: 20, maxAsteroids: 28, activeRange: 4800, spawnInterval: 2.5 })
});

const clamp = (value, min, max, fallback) => {
  let numeric = fallback;
  try { const candidate = Number(value); if (Number.isFinite(candidate)) numeric = candidate; } catch {}
  return Math.max(min, Math.min(max, numeric));
};

export function createCombatTuning(overrides = {}) {
  const source = overrides && typeof overrides === "object" ? overrides : {};
  const weapon = source.weapon && typeof source.weapon === "object" ? source.weapon : {};
  const toggles = source.spawn && typeof source.spawn === "object" ? source.spawn : {};
  return Object.freeze({
    npcDensity: clamp(source.npcDensity, 0, 100, 45),
    asteroidDensity: clamp(source.asteroidDensity, 0, 100, 40),
    playerStartShield: clamp(source.playerStartShield, 0, 100, 100),
    playerStartHull: clamp(source.playerStartHull, 0, 100, 100),
    npcStartShield: clamp(source.npcStartShield, 0, 100, 100),
    npcStartHull: clamp(source.npcStartHull, 0, 100, 100),
    spawn: Object.freeze({
      cargo: toggles.cargo !== false,
      police: toggles.police !== false,
      pirate: toggles.pirate !== false
    }),
    weapon: Object.freeze({
      shotsPerSecond: clamp(weapon.shotsPerSecond, 1, 12, COMBAT_DEFAULTS.weapon.shotsPerSecond),
      coolingPerSecond: clamp(weapon.coolingPerSecond, 1, 60, COMBAT_DEFAULTS.weapon.coolingPerSecond),
      targetRange: clamp(weapon.targetRange, 100, 3000, 1200),
      orientationTolerance: clamp(weapon.orientationTolerance, 0.1, 12, 3),
      autoAimStrength: clamp(weapon.autoAimStrength, 0, 1, 0.18)
    })
  });
}
