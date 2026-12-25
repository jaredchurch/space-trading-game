export const CRIMINALITY_MAX = 100;
export const CRIMINALITY_DECAY_PER_SECOND = 0.08;

export function createCriminality(value = 0) {
  return { value: Number.isFinite(value) ? Math.max(0, Math.min(CRIMINALITY_MAX, value)) : 0, lastOffenceAt: null };
}

export function addCriminality(state, amount, now = null) {
  if (!state || !Number.isFinite(amount) || amount <= 0) return state?.value ?? 0;
  state.value = Math.max(0, Math.min(CRIMINALITY_MAX, state.value + Math.min(amount, 100)));
  if (Number.isFinite(now)) state.lastOffenceAt = now;
  return state.value;
}

export function decayCriminality(state, dt, rate = CRIMINALITY_DECAY_PER_SECOND, now = null) {
  if (!state || !Number.isFinite(dt) || dt <= 0 || !Number.isFinite(rate) || rate < 0) return state?.value ?? 0;
  if (Number.isFinite(state.lastOffenceAt) && Number.isFinite(now) && now - state.lastOffenceAt < 1) return state.value;
  state.value = Math.max(0, state.value - Math.min(dt, 0.1) * Math.min(rate, 10));
  return state.value;
}

export function criminalityBand(value) {
  const score = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
  if (score < 10) return "lawful";
  if (score < 30) return "suspicious";
  if (score < 60) return "criminal";
  if (score < 85) return "wanted";
  return "most-wanted";
}
