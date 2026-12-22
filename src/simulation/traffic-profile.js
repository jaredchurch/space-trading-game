// System population profiles describe the ordinary traffic mix, not a guarantee
// that every individual encounter follows the average.
export const SYSTEM_TRAFFIC_PROFILES = Object.freeze({
  Greenhaven: Object.freeze({ name: "well-governed", cargo: 94, police: 5, pirate: 1 }),
  Ironfall: Object.freeze({ name: "well-governed corporate", cargo: 90, police: 7, pirate: 3 })
});

export function selectNpcRole(random, profile, { nearStation = false, nearTradeRoute = false, nearAsteroidField = false } = {}) {
  if (typeof random !== "function") throw new TypeError("A random-number function is required");
  const source = profile && typeof profile === "object" ? profile : SYSTEM_TRAFFIC_PROFILES.Greenhaven;
  const weights = [
    ["cargo", Number.isFinite(source.cargo) ? Math.max(0, source.cargo) : 94],
    ["police", Number.isFinite(source.police) ? Math.max(0, source.police) * (nearStation || nearTradeRoute ? 1.35 : 0.65) : 5],
    ["pirate", Number.isFinite(source.pirate) ? Math.max(0, source.pirate) * (nearAsteroidField ? 1.5 : nearTradeRoute && !nearStation ? 1.5 : nearStation ? 0.05 : 0.1) : 1]
  ];
  const total = weights.reduce((sum, [, weight]) => sum + weight, 0);
  if (total <= 0) return "cargo";
  let selection = Math.max(0, Math.min(0.999999999, Number(random()) || 0)) * total;
  for (const [role, weight] of weights) {
    selection -= weight;
    if (selection < 0) return role;
  }
  return "cargo";
}
