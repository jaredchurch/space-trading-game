# NPC Behaviour and Core Combat Implementation Plan

**Status:** Approved for implementation by the user on 22 December 2026  
**Owner:** Bunsen Honeydew  
**Repository:** `jaredchurch/space-trading-game`  
**Base branch:** `feature/flight-navigation-usability` (PR #7)  
**Scope:** Purposeful NPC traffic, NPC lifecycle, local encounters and the first coherent pirate/police combat loop.

## 1. Architecture inspection

The game is a static, client-side Three.js application using JavaScript ES modules and Vite. The flight simulation advances on an existing fixed-step loop. There is no game server and no persistent, server-side universe simulation.

Relevant existing modules:

- `src/flight-app.js` owns the flight loop and connects the player, local world, combat services, rendering and HUD.
- `src/simulation/local-world.js` owns NPC/asteroid spawning, active actor collections, scanner classification and per-step simulation.
- `src/simulation/npc-model.js` owns NPC role state, movement, avoidance, target selection and NPC weapon firing.
- `src/simulation/traffic-profile.js` defines system population weights.
- `src/navigation/system-world.js` defines the two systems, their primary stations, planets and suns.
- `src/gameplay/combat-service.js` applies player/NPC weapon hits and damage.
- `src/rendering/combat-world-view.js` creates and synchronises NPC/asteroid meshes.
- `src/rendering/combat-hud.js` and the navigation HUD display combat and scanner information.
- Unit tests already cover combat, NPC movement, traffic profiles and scanner ranges; browser smoke tests exercise the flight experience.

### Findings

1. NPC roles already exist (cargo, police and pirate), but their behaviour is rudimentary. Cargo has no persistent route/destination; police do not have patrol routes; pirates pursue the nearest cargo actor without a sufficiently local target-selection boundary.
2. Cargo and police can be given a one-off initial velocity along a segment between the primary station and a fixed trade-route point. That is not a station-to-station trade journey and does not provide arrival/docking behaviour.
3. Each system currently defines only one station. The agreed same-system station-to-station traffic therefore needs a second trade station in each system and a lightweight visual representation for those NPC destinations.
4. The local world currently removes NPCs solely because their distance from the player exceeds `NPC_DESPAWN_RANGE` (4,900 units). Scanner contacts are separately retained to 4,800 units after acquisition. When the player moves away, a ship can therefore be removed while still travelling; it is not required to have docked or completed its purpose. This is a credible cause of the disappearing contacts.
5. NPCs are spawned relative to the player, not at a station or on a defined route. They can appear on the scanner without a meaningful journey behind them.
6. Existing cargo avoidance can cause ships to manoeuvre around the player at close range, but the default behaviour should be to hold course and only take evasive action for a genuine collision threat or hostile attack.
7. NPC combat currently emits attack events when an actor is in its ATTACK state. Cargo can flee when threatened, but there is no explicit disabled/looted outcome for a pirate attack. Police can pursue a nearby pirate, but the response is not tightly coupled to a nearby attack on cargo.
8. The current model and rendering separation is suitable for extending. The fixed-step loop, test-only tuning boundary, station-only player saves, existing docking behaviour and production/test build separation should be retained.

## 2. Design decisions

- Keep all simulation client-side and bounded. Do not introduce a server, multiplayer, persistent off-screen universe, behaviour-tree framework or physics engine.
- Separate **NPC existence**, **visual visibility** and **scanner contact**. Leaving scanner range must not itself delete an NPC.
- Simulate a small capped population of NPCs for the duration of the current flight/system session. Remove ships at meaningful lifecycle boundaries: successful NPC docking, destruction, or a documented emergency cleanup. Do not use player distance as the normal NPC despawn condition.
- Add a second named trade station to each existing system. Use simple, recognisable station geometry for the secondary location; it does not become a player docking/service location in this increment.
- Cargo ships receive an origin, destination and route. They cruise the route, approach and dock, then despawn. A later ship can spawn for a new journey. New contacts are seeded on a registered route inside scanner range but outside visual range, preserving radar-first discovery. Route direction and timing vary to avoid a conveyor-belt appearance.
- When the player is away from stations, traffic can be introduced along a registered route segment so the local scene remains populated, but each ship still has a valid origin/destination and route heading.
- Cargo ships ignore lawful players and hold their route unless a collision is genuinely imminent, a pirate attacks, or the player behaves aggressively at close range.
- Police follow patrol routes around stations/trade lanes. Lawful players are ignored. Police respond only to a pirate actively attacking cargo when the incident is within a short local response radius; no system-wide alerts or instant reinforcements.
- Pirates seek vulnerable cargo ships within a bounded local detection radius. If no suitable cargo target is nearby, they may target the player when the player is within their local engagement radius. They attempt to disable and rob cargo rather than destroy it.
- Keep the first robbery implementation deliberately small: a cargo ship can enter a disabled state, a pirate can spend a short looting interval, and a small abstract cargo quantity can be transferred before the pirate disengages. Do not change the station trading economy, add salvage, or add surrender/negotiation in this increment.
- Keep existing NPC/asteroid density and per-role test controls independent and session-only.

## 3. Implementation sequence

### Slice A — Station network and route data

1. Extend the system-world registry with a second trade station per system, stable station IDs, positions and simple route definitions.
2. Keep the existing primary station and player docking flow unchanged.
3. Add lightweight secondary-station rendering to the combat world view, without introducing player station services or new save fields.
4. Add unit tests for station IDs, route endpoints and system separation.

### Slice B — NPC lifecycle and traffic

1. Extend NPC state with objective, origin station, destination station, route progress and lifecycle state.
2. Spawn cargo ships on valid station-to-station journeys (or on a registered route segment when the player is away from a station).
3. Implement deterministic route following, approach and docking thresholds. On docking, emit a single completion event and remove the NPC.
4. Keep active NPCs alive beyond scanner range; scanner and visual visibility remain distance-based presentation concerns.
5. Keep hard actor caps and independent density controls. Do not silently recycle a live NPC merely because the player has moved away.
6. Add tests proving scanner loss does not delete a live NPC, ships persist until docking/destruction, and completed journeys are removed once.

### Slice C — Role-specific behaviour

1. Cargo: route-following by default; collision avoidance only for a predicted close collision; flee from an attacking pirate; become disabled if its propulsion/defence is compromised.
2. Police: patrol between local patrol waypoints; ignore lawful players; respond to an active pirate-on-cargo attack only inside a defined local response radius; disengage when the incident is no longer local.
3. Pirates: patrol/intercept locally; select cargo targets only inside a bounded detection radius; attack until the target is disabled; perform a brief abstract loot action; then escape. Target the player only when locally detected and not already committed to a cargo attack.
4. Use explicit finite states and transition hysteresis/cooldowns so NPCs do not rapidly switch objectives.
5. Keep attack events and damage on the existing shared shield/hull/weapon model. No kamikaze behaviour.

### Slice D — Combat integration and feedback

1. Ensure NPC-vs-NPC attacks damage the intended target once per weapon event and respect range/state.
2. Ensure a disabled cargo ship stops travelling and is no longer treated as an ordinary active combatant.
3. Police can interrupt a pirate loot/attack sequence when close enough.
4. Keep the player's existing weapon, shields, criminality, HUD and last-station-checkpoint recovery behaviour intact.
5. Add only the minimum HUD/scanner feedback required to distinguish cargo, police, pirates and disabled/looted encounters; retain the uncluttered bottom-edge systems layout.

### Slice E — Verification and delivery

1. Expand unit tests for route selection/progress, docking completion, NPC persistence, scanner hysteresis, cargo non-aggression, police proximity response, pirate target selection, disable/loot/escape and destruction.
2. Expand browser smoke tests to confirm contacts do not flicker/disappear while a ship remains within scanner range and that ships are rendered only inside visual range.
3. Run `npm test`, `npm run test:browser`, `npm run verify:licenses`, `npm run build`, `npm run build:test` and `npm run verify:build` using Node.js 22 or later. Do not use Node.js 20.
4. Fix all CI failures and verify the PR head SHA tested by CI.
5. Keep work on PR #7's existing feature branch. Do not merge the PR or deploy production. A successful test-preview workflow may publish to the existing `/test/` path under the repository's established workflow; production remains on `main`.

## 4. Acceptance criteria

- Cargo ships have explicit origin/destination stations and travel between stations in the same system.
- Cargo ships visibly depart, cruise, approach and dock; a docked ship despawns and later outbound traffic appears.
- A live NPC is not deleted just because it leaves scanner range or the player flies away.
- Scanner contacts are stable while in range, and scanner visibility is independent of NPC existence.
- Cargo ignores a lawful player unless a collision is imminent or the player initiates hostile action.
- Police patrol and ignore lawful players; police only intervene in pirate attacks that occur nearby.
- Pirates attack local cargo traffic independently of the player, disable and briefly rob cargo, then disengage/escape.
- Pirates may attack the player when the player is a local target.
- NPCs do not exhibit kamikaze behaviour.
- Existing flight, docking, hyperspace, saves, HUD layout, test-mode isolation and production/test build separation remain intact.

## 5. Explicitly deferred

- Pirate surrender demands, negotiation and player cargo surrender.
- Detailed cargo manifests, market-price loss, insurance and station-economy consequences of robbery.
- Salvage, wreckage, bounty contracts, fines, criminal reputation progression and police-wide intelligence.
- Persistent off-screen simulation across system changes or browser sessions.
- Multiplayer or server-authoritative NPC simulation.
