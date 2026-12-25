# First-pass space combat implementation defaults

These are initial balancing values for the first playable combat increment. They are deliberately centralised in `src/simulation/combat-config.js` and should be tuned from test-build feedback rather than treated as permanent design constants.

## Player ship and weapon

| Setting | Initial value |
|---|---:|
| Maximum shields | 100 |
| Maximum hull | 100 |
| Shield recharge delay | 8 seconds after damage |
| Shield recharge rate | 5 points/second |
| Hull regeneration | None |
| Laser damage | 18 per hit |
| Laser cadence | 4 shots/second |
| Heat per shot | 13 |
| Maximum weapon heat | 100 |
| Cooling rate | 18 heat/second |
| Re-arm threshold | 55 heat |
| Laser hit range | 1,800 units |
| Target acquisition range | 1,200 units |
| Orientation tolerance | 3 degrees |
| Auto-aim strength | 0.18 |

Shield and hull condition persist across station visits. If shields are below maximum at launch, automatic recharge begins after the normal eight-second damage-free delay. Hull never regenerates. The weapon fires immediately when triggered, repeats while F is held, and stops when overheated until it cools below the re-arm threshold. Hits are resolved with ray-volume intersection; there is no projectile travel time or ammunition.

## Detection and local simulation

| Setting | Initial value |
|---|---:|
| Player scanner range | 4,200 units |
| Civilian scanner range | 1,800 units |
| Police scanner range | 3,200 units |
| Mining-ship asteroid scanner range | 5,200 units |
| Local active-region radius | 4,800 units |
| Maximum active NPCs | 24 |
| Maximum active asteroids | 28 |
| Population spawn interval | 2.0 seconds |

NPCs are introduced along their registered trade route inside scanner range but outside visual range, so contacts appear on the scanner before ships become visible. Scanner visibility and NPC lifetime are independent. Active actor counts remain hard-capped. Production encounter randomness is non-deterministic. Test mode uses repeatable seeds to make tuning reproducible; seeded randomness is not a security control.

Traffic is system-governed rather than uniformly random. Greenhaven uses a 94% cargo / 5% police / 1% pirate baseline; Ironfall uses 90% cargo / 7% police / 3% pirate. Station and trade-route proximity modestly increases police presence. Pirates remain uncommon in governed systems and are weighted towards trade routes and asteroid fields, not routine station traffic. Future poorly governed systems can define a more criminal population profile without changing NPC behaviour code. Mining ships are cargo-role variants (base speed 55 u/s) and are more common near asteroid fields. Role speeds vary by ±25% per ship.

## NPC behaviour

| Setting | Cargo | Police | Pirate |
|---|---:|---:|---:|
| Base cruise speed | 34 u/s | 45 u/s | 52 u/s |
| Attack damage | — | 6 | 8 |
| Attack cadence | — | 1.25 s | 1.0 s |
| Attack range | — | 900 u | 900 u |

- Cargo ships follow station-to-station routes, dock and despawn on arrival. Individual ships vary around their role speed. They ignore lawful players unless collision avoidance is required or they are threatened by pirates.
- Cargo ships are the normal civilian traffic: they follow routes, do not initiate combat, and evade the player or nearby pirates rather than behaving as hostile targets.\n- Pirates are a small minority in governed systems; they pursue cargo ships and may attack the player when no cargo target is nearby.\n- Police presence and pirate frequency are driven by each system traffic profile; a lawful player is not a police target.
- Police patrol local station/trade-route waypoints and pursue a locally identified wanted player once criminality reaches 30. They respond to pirates actively attacking or looting cargo only within 1,400 units.
- Cargo ships become disabled when hull falls to 20% or less. Pirates can spend a short looting interval transferring an abstract cargo quantity, then escape. Pirates may target the player when no cargo target is nearby.
- NPC shields recharge using the same delay and rate as the player. NPC lasers use the shared weapon heat, cadence and overheat model.
- NPC communications and shared sightings are not implemented. Scanner contacts are presentation-only; live NPCs remain in the current system simulation until docking, escape or destruction.

## Criminality, collisions and recovery

- Hitting a cargo-role civilian adds 8 criminality points.
- Criminality decays by 0.08 points/second after one second without a new offence.
- The scale runs from lawful through suspicious, criminal and wanted to most wanted.
- Asteroid impact damage begins above 12 units/second relative impact speed, scales by 0.65 and is capped at 45.
- Asteroids have 35–70 hull points and radii of 10–36 units.
- Hull damage persists between flights; no automatic hull repair is included. Player destruction restores the most recent saved station checkpoint, including its hull/shield state. The save retains up to three station-visit snapshots.
- Surrender, salvage, wreckage, fines, bounty contracts, subsystem damage, hull repair and upgrades remain deferred.

## Test-mode controls

The test build exposes independent 0–100 NPC and asteroid density settings; per-role spawn toggles; player and newly spawned NPC shield/hull percentages; weapon fire rate and cooling; target range; orientation tolerance; and auto-aim strength. These values are session-only and are not exposed in production.
