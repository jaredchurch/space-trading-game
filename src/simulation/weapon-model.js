import { COMBAT_DEFAULTS } from "./combat-config.js";

const clamp = (value, min, max, fallback) => Number.isFinite(value)
  ? Math.max(min, Math.min(max, value))
  : Math.max(min, Math.min(max, Number.isFinite(fallback) ? fallback : min));

export function createWeaponState(overrides = {}) {
  const options = overrides && typeof overrides === "object" ? overrides : {};
  const defaults = COMBAT_DEFAULTS.weapon;
  const maxHeat = clamp(options.maxHeat, 1, 1000, defaults.maxHeat);
  return {
    heat: 0,
    maxHeat,
    rearmHeat: clamp(options.rearmHeat, 0, maxHeat, defaults.rearmHeat),
    heatPerShot: clamp(options.heatPerShot, 0.1, maxHeat, defaults.heatPerShot),
    coolingPerSecond: clamp(options.coolingPerSecond, 0, 100, defaults.coolingPerSecond),
    shotsPerSecond: clamp(options.shotsPerSecond, 0.1, 20, defaults.shotsPerSecond),
    damage: clamp(options.damage, 0, 1000, defaults.damage),
    range: clamp(options.range, 1, 10000, defaults.range),
    timeToNextShot: 0,
    overheated: false
  };
}

export function stepWeapon(weapon, dt, trigger) {
  if (!weapon || typeof weapon !== "object" || !Number.isFinite(dt) || dt <= 0 || dt > 0.1) {
    return { fired: false, damage: 0, overheated: Boolean(weapon?.overheated) };
  }
  const defaults = COMBAT_DEFAULTS.weapon;
  weapon.maxHeat = clamp(weapon.maxHeat, 1, 1000, defaults.maxHeat);
  weapon.heat = clamp(weapon.heat, 0, weapon.maxHeat, 0);
  weapon.rearmHeat = clamp(weapon.rearmHeat, 0, weapon.maxHeat, defaults.rearmHeat);
  weapon.heatPerShot = clamp(weapon.heatPerShot, 0.1, weapon.maxHeat, defaults.heatPerShot);
  weapon.coolingPerSecond = clamp(weapon.coolingPerSecond, 0, 100, defaults.coolingPerSecond);
  weapon.shotsPerSecond = clamp(weapon.shotsPerSecond, 0.1, 20, defaults.shotsPerSecond);
  weapon.damage = clamp(weapon.damage, 0, 1000, defaults.damage);
  weapon.range = clamp(weapon.range, 1, 10000, defaults.range);
  weapon.timeToNextShot = clamp(weapon.timeToNextShot, 0, 10, 0);
  weapon.overheated = weapon.overheated === true;

  weapon.heat = Math.max(0, weapon.heat - weapon.coolingPerSecond * dt);
  if (weapon.overheated && weapon.heat <= weapon.rearmHeat) weapon.overheated = false;
  if (trigger !== true || weapon.overheated) return { fired: false, damage: 0, overheated: weapon.overheated };
  weapon.timeToNextShot -= dt;
  if (weapon.timeToNextShot > 1e-9) return { fired: false, damage: 0, overheated: false };
  weapon.heat = Math.min(weapon.maxHeat, weapon.heat + weapon.heatPerShot);
  weapon.timeToNextShot = 1 / weapon.shotsPerSecond;
  if (weapon.heat >= weapon.maxHeat) weapon.overheated = true;
  return { fired: true, damage: weapon.damage, overheated: weapon.overheated };
}
