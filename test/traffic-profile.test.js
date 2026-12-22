import test from "node:test";
import assert from "node:assert/strict";
import { SYSTEM_TRAFFIC_PROFILES, selectNpcRole } from "../src/simulation/traffic-profile.js";

function sample(profile, context = {}, count = 10000) {
  const counts = { cargo: 0, police: 0, pirate: 0 };
  let seed = 42;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let index = 0; index < count; index += 1) counts[selectNpcRole(random, profile, context)] += 1;
  return Object.fromEntries(Object.entries(counts).map(([role, value]) => [role, value / count]));
}

test("well-governed systems generate overwhelmingly civilian cargo traffic", () => {
  for (const profile of Object.values(SYSTEM_TRAFFIC_PROFILES)) {
    const observed = sample(profile);
    assert.ok(observed.cargo > 0.88, `cargo share should dominate: ${JSON.stringify(observed)}`);
    assert.ok(observed.pirate < 0.04, `pirates should remain uncommon: ${JSON.stringify(observed)}`);
  }
});

test("pirate weighting increases around trade routes and asteroid fields, not stations", () => {
  const profile = SYSTEM_TRAFFIC_PROFILES.Greenhaven;
  const ordinary = sample(profile);
  const station = sample(profile, { nearStation: true });
  const tradeRoute = sample(profile, { nearTradeRoute: true });
  const stationApproach = sample(profile, { nearStation: true, nearTradeRoute: true });
  const asteroidField = sample(profile, { nearAsteroidField: true });
  assert.ok(station.pirate < ordinary.pirate);
  assert.ok(stationApproach.pirate < tradeRoute.pirate, "station approaches should suppress pirate traffic even when they follow a trade lane");
  assert.ok(tradeRoute.pirate > ordinary.pirate);
  assert.ok(asteroidField.pirate > ordinary.pirate);
});

test("disabled NPC roles are excluded from the traffic mix", () => {
  const observed = sample({ cargo: 94, police: 0, pirate: 0 });
  assert.equal(observed.cargo, 1);
  assert.equal(observed.police, 0);
  assert.equal(observed.pirate, 0);
});
