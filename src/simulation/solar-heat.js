export const SOLAR_HEAT_CONFIG = Object.freeze({
  dangerRadiusMultiplier: 4.5,
  surfaceRadiusMultiplier: 1.08,
  coolingPerSecond: 24,
  minimumHeatingPerSecond: 0.6,
  maximumHeatingPerSecond: 3,
  warningThreshold: 50,
  dangerThreshold: 70,
  criticalThreshold: 85
});

export function createSolarHeatState() {
  return { temperature: 0 };
}

export function getSolarHeatWarningLevel(temperature) {
  if (!Number.isFinite(temperature) || temperature < SOLAR_HEAT_CONFIG.warningThreshold) return "normal";
  if (temperature >= SOLAR_HEAT_CONFIG.criticalThreshold) return "critical";
  if (temperature >= SOLAR_HEAT_CONFIG.dangerThreshold) return "danger";
  return "warning";
}

/**
 * Update ship temperature from its distance to the system primary.
 * Heat rises progressively inside the danger radius and cools only after
 * the ship retreats beyond it. Returns the current temperature and terminal
 * overheating state.
 */
export function updateSolarHeat(state, distance, sunRadius, dt) {
  if (!state || !Number.isFinite(state.temperature) ||
      !Number.isFinite(distance) || distance < 0 ||
      !Number.isFinite(sunRadius) || sunRadius <= 0 ||
      !Number.isFinite(dt) || dt <= 0) {
    return { temperature: Number.isFinite(state?.temperature) ? state.temperature : 0, destroyed: false };
  }

  const dangerRadius = sunRadius * SOLAR_HEAT_CONFIG.dangerRadiusMultiplier;
  const surfaceRadius = sunRadius * SOLAR_HEAT_CONFIG.surfaceRadiusMultiplier;
  if (distance < dangerRadius) {
    const proximity = Math.max(0, Math.min(1,
      (dangerRadius - distance) / (dangerRadius - surfaceRadius)));
    const heatingRate = SOLAR_HEAT_CONFIG.minimumHeatingPerSecond +
      (SOLAR_HEAT_CONFIG.maximumHeatingPerSecond - SOLAR_HEAT_CONFIG.minimumHeatingPerSecond) * proximity ** 2;
    state.temperature = Math.min(100, state.temperature + heatingRate * dt);
  } else {
    state.temperature = Math.max(0, state.temperature - SOLAR_HEAT_CONFIG.coolingPerSecond * dt);
  }

  return {
    temperature: state.temperature,
    warningLevel: getSolarHeatWarningLevel(state.temperature),
    destroyed: state.temperature >= 100
  };
}
