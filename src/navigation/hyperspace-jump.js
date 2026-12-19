import { travelTo } from "../../game-core.js";
import { jumpToPlannedDestination } from "../app/game-session.js";
import { selectSafeArrivalPosition } from "./system-world.js";

/**
 * Prepare a hyperspace jump as a transaction: no caller-owned state is changed
 * unless destination validation, safe-arrival selection and travel all succeed.
 * Dependencies are injectable so failure paths can be tested deterministically.
 */
export function prepareHyperspaceJump({
  session,
  state,
  selectArrival = selectSafeArrivalPosition,
  travel = travelTo
}) {
  const transition = jumpToPlannedDestination(session);
  if (!transition.ok) return { ok: false, error: transition.error, session, state };

  const arrivalPosition = selectArrival(transition.destination);
  if (!arrivalPosition) {
    return {
      ok: false,
      error: "No safe hyperspace arrival point is available.",
      session,
      state
    };
  }

  const outcome = travel(state, transition.destination);
  if (outcome.error) return { ok: false, error: outcome.error, session, state };

  return {
    ok: true,
    session: { ...transition.session, plannedDestinationSystemId: null },
    state: outcome.state,
    arrivalPosition,
    event: outcome.event || null,
    systemId: transition.destination
  };
}
