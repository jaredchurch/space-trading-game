import { COMBAT_DEFAULTS } from "./combat-config.js";

function clamp(value, min, max, fallback = min) {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

export function createShipDefence(options = {}) {
  const source = options && typeof options === "object" ? options : {};
  const maxShield = source.maxShield ?? COMBAT_DEFAULTS.maxShield;
  const maxHull = source.maxHull ?? COMBAT_DEFAULTS.maxHull;
  const safeMaxShield = clamp(maxShield, 1, 10000, COMBAT_DEFAULTS.maxShield);
  const safeMaxHull = clamp(maxHull, 1, 10000, COMBAT_DEFAULTS.maxHull);
  const safeHull = clamp(source.hull ?? safeMaxHull, 0, safeMaxHull, safeMaxHull);
  return {
    maxShield: safeMaxShield,
    shield: clamp(source.shield ?? safeMaxShield, 0, safeMaxShield, safeMaxShield),
    maxHull: safeMaxHull,
    hull: safeHull,
    lastDamageAt: null,
    destroyed: safeHull <= 0
  };
}

export function applyShipDamage(defence, amount, now) {
  if (!defence || defence.destroyed || !Number.isFinite(amount) || amount <= 0 ||
      !Number.isFinite(defence.shield) || !Number.isFinite(defence.hull) ||
      !Number.isFinite(defence.maxShield) || !Number.isFinite(defence.maxHull)) {
    return { applied: 0, shieldDamage: 0, hullDamage: 0, destroyed: Boolean(defence?.destroyed) };
  }
  const damage = clamp(amount, 0, 10000, 0);
  const shieldDamage = Math.min(defence.shield, damage);
  defence.shield = Math.max(0, defence.shield - shieldDamage);
  const overflow = damage - shieldDamage;
  const hullDamage = Math.min(defence.hull, overflow);
  defence.hull = Math.max(0, defence.hull - hullDamage);
  defence.lastDamageAt = Number.isFinite(now) ? now : 0;
  defence.destroyed = defence.hull <= 0;
  return { applied: shieldDamage + hullDamage, shieldDamage, hullDamage, destroyed: defence.destroyed };
}

export function rechargeShields(defence, dt, now, options = {}) {
  const source = options && typeof options === "object" ? options : {};
  const delay = source.delay ?? COMBAT_DEFAULTS.shieldRechargeDelay;
  const rate = source.rate ?? COMBAT_DEFAULTS.shieldRechargeRate;
  if (!defence || defence.destroyed || !Number.isFinite(dt) || dt <= 0 || dt > 0.1 || !Number.isFinite(now) ||
      !Number.isFinite(defence.shield) || !Number.isFinite(defence.maxShield)) return 0;
  const safeDelay = Number.isFinite(delay) && delay >= 0 && delay <= 60
    ? delay : COMBAT_DEFAULTS.shieldRechargeDelay;
  const safeRate = Number.isFinite(rate) && rate >= 0 && rate <= 1000
    ? rate : COMBAT_DEFAULTS.shieldRechargeRate;
  if (defence.shield >= defence.maxShield || !Number.isFinite(defence.lastDamageAt) || now - defence.lastDamageAt < safeDelay) return 0;
  const before = defence.shield;
  defence.shield = clamp(before + dt * safeRate, 0, defence.maxShield, before);
  return defence.shield - before;
}
