import { applyShipDamage } from "../simulation/ship-defence.js";
import { addCriminality } from "../simulation/criminality-model.js";
import { findForwardTarget, assistedDirection, findRayHit } from "../simulation/combat-targeting.js";

export function resolvePlayerShot({ player, weapon, actors, forward, criminality, tuning, now = 0 }) {
  const candidate = findForwardTarget(player.position, forward, actors, {
    range: tuning.weapon.targetRange,
    toleranceDegrees: tuning.weapon.orientationTolerance
  });
  // A valid forward-cone lock is a firm convergence point for the tracer; collision is still
  // resolved independently by the ray test below, so aiming assistance cannot manufacture hits.
  const direction = assistedDirection(player.position, forward, candidate, candidate ? 1 : tuning.weapon.autoAimStrength);
  const target = findRayHit(player.position, direction, actors, { range: weapon.range });
  if (!target) return { target: null, direction, hit: null };
  const damage = applyShipDamage(target.actor.defence, weapon.damage, now);
  if (target.actor.kind === "npc" && target.actor.role === "cargo") {
    target.actor.playerThreatTimer = 15;
    target.actor.threatTimer = 15;
    target.actor.lastAttackerId = "player";
    addCriminality(criminality, 8, now);
  }
  return { target: target.actor, direction, hit: damage, distance: target.distance };
}

export function applyNpcAttack(target, damage, now = 0, attacker = null) {
  if (!target?.defence) return { applied: 0, destroyed: false };
  const outcome = applyShipDamage(target.defence, damage, now);
  if (outcome.applied > 0 && target.kind === "npc" && target.role === "cargo" && attacker?.id) {
    target.threatTimer = 15;
    target.lastAttackerId = attacker.id;
  }
  return outcome;
}
