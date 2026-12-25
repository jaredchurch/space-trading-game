# Starfarer — Space Combat and World Simulation Technical Design

**Status:** Approved for implementation — detailed NPC scope in [NPC Behaviour and Combat Implementation Plan](npc-behaviour-and-combat-implementation-plan.md)  
**Owner:** Bunsen Honeydew  
**Date:** 20 December 2026  
**Base:** `feature/flight-navigation-usability` at PR #7 head `eedb9533638516c4197f4b4295ae59aa698b3c3f`  
**Scope:** First playable combat increment, local NPC/asteroid simulation, combat test tuning, and full-screen lifecycle corrections.  
Implementation was authorised by the user on 22 December 2026. The linked NPC implementation plan governs the current NPC traffic and combat work.

## 1. Design summary

Build the first combat increment as an extension of the existing client-side Three.js flight simulation. Keep gameplay rules independent of rendering and DOM presentation, advance combat/world actors on the existing fixed-step loop, and keep active simulation bounded to the player's scanner region.

The implementation should be delivered in small vertical slices:

1. **Full-screen and application-shell correction** — fix the existing station-action and tuning-panel defects, with browser regression coverage.
2. **Combat foundation** — ship defensive state, laser heat/fire, hitscan laser visuals, target acquisition/aim assist, HUD and destruction.
3. **Local world actors** — asteroid field objects and the three NPC roles, movement, spawning, scanner detection and identification.
4. **NPC encounters and law response** — basic role behaviour, combat/flee decisions, criminality over time and police pursuit.
5. **Recovery and test tuning** — checkpoint recovery, independent test settings and end-to-end balancing tests.

This sequencing gets the full-screen defects fixed early and provides a playable combat loop before adding more elaborate NPC behaviour.

## 2. Existing architecture and constraints

The current game is a static browser application using Three.js 0.180.0, Vite 7.3.8, JavaScript ES modules and a 60 Hz fixed-step flight loop. There is no game server. The current application owns trading/save logic in `game.js`, flight lifecycle in `src/flight-app.js`, flight state and movement in `src/simulation/flight-model.js`, scene creation in `src/rendering/flight-scene.js`, and test-only tuning in `src/dev-entry.js`.

Keep the existing design boundaries:

- Simulation and gameplay rules must not depend on Three.js meshes or DOM elements.
- Rendering consumes world state; it does not own gameplay decisions.
- DOM controls issue commands to application/gameplay services.
- The existing `GameSession` remains authoritative for STATION/FLIGHT and docking/service availability.
- Preserve existing economy behaviour, hyperspace transitions, manual docking, docking computer and station-only save checkpoint semantics.
- Production and test remain separate Vite entry points/build outputs. Test tuning and debug controls must not enter the production dependency graph or bundle.
- The test build is public client-side code. It must contain no secrets or privileged operations.
- No backend, multiplayer, persistent NPC simulation or server-authoritative combat is introduced.

Do not replace the existing fixed-step loop or introduce a physics engine for this increment.

## 3. Proposed module structure

Add modules incrementally; do not create empty abstractions for hypothetical future features.

```text
src/
  app/
    fullscreen-controller.js       # application-level fullscreen lifecycle
  simulation/
    combat-config.js               # named default tuning constants
    ship-defence.js                # shield/hull state and damage/recharge
    weapon-model.js                 # laser heat, cadence and firing state
    combat-targeting.js            # target cone/range and aim assistance
    asteroid-model.js              # deterministic drift and collision damage
    npc-model.js                   # NPC state, movement and role decisions
    criminality-model.js           # scalar criminality and time decay
    local-world.js                 # active-area actor lifecycle and spawning
  rendering/
    combat-effects.js              # lightweight laser/explosion visuals
    combat-hud.js                  # shield, hull, heat and target readouts
  gameplay/
    combat-service.js              # validates and applies combat commands/hits
  test-tools/
    combat-tuning.js               # test-only controls and runtime application
```

Names may be adjusted to fit repository conventions. Avoid a single large combat module. Keep pure model functions unit-testable and pass random sources/configuration explicitly where randomness is needed.

### 3.1 State ownership

- The player's ship combat state is owned by the active flight/game session, not by DOM controls.
- Each NPC and asteroid has a stable runtime identifier and model state while active.
- Test tuning is held in test-entry-point memory only.
- Criminality is part of player progression state and must be saved/restored safely; it must not be inferred from HUD colour or transient NPC state.
- Save schema changes must be versioned and migrated. Existing saves must load with safe defaults.

## 4. Full-screen lifecycle correction (first slice)

### 4.1 Root cause

The current launch path requests full-screen on `#flight-view`. Station UI is a sibling outside that element. The test tuning panel is appended to `document.body`. The browser renders only the selected full-screen element and its descendants. Consequently, station UI is not in the full-screen subtree after docking, and the tuning panel is not in the full-screen subtree during flight.

### 4.2 Recommended correction

Use a single application-level full-screen root containing both station and flight views, the test tuning overlay and relevant application overlays.

- Add a stable root element around the application shell and overlays (for example `#app-root`).
- Launch requests full-screen on that root synchronously from the existing user-gesture handler.
- Keep the root full-screen across FLIGHT → STATION docking transitions. Do not treat full-screen state as gameplay mode or docking state.
- Move/attach the test tuning panel and test build label inside the root in the test entry point.
- Keep the station interface and all station controls descendants of the same root.
- Add an explicit full-screen exit/enter control available in both station and flight modes; do not require the user to reload or leave the game.
- On browser fullscreen rejection or unsupported APIs, continue launch in normal windowed mode.
- On Escape/fullscreen exit, leave gameplay mode and simulation state unchanged. Provide a clear way to re-enter full-screen.
- Ensure overlays have deliberate stacking order, pointer behaviour and responsive sizing. The tuning panel must not cover critical docking or combat HUD information.

A root-level full-screen container is preferred over exiting full-screen automatically on docking because it provides one consistent user experience and directly resolves both reported defects. If repository constraints make that impractical, document the alternative and its trade-offs before changing the design.

### 4.3 Full-screen acceptance tests

Browser tests must exercise actual fullscreen transitions in Chromium where supported, with a deterministic fallback when the runner cannot grant fullscreen:

- Launch enters full-screen on the application root when the browser permits it.
- Flight view and test tuning panel are both visible and interactive in full-screen.
- Successful docking changes to station mode without leaving the full-screen root.
- Trading, upgrade, destination and New Game controls work after docking.
- Full-screen exit and re-entry do not change GameSession mode, docking status, saved state or flight simulation unexpectedly.
- Full-screen denial does not prevent launch or station operation.
- Test panel and test label remain test-only; production artifact checks continue to reject them.

## 5. Combat state and damage model

Use a small, explicit ship combat state:

- `shield`: current shield points.
- `maxShield`: shield capacity.
- `hull`: current hull points.
- `maxHull`: hull capacity.
- Optional timestamps/counters needed for recharge and damage feedback.

Use normalised 0–100 values initially unless existing code conventions suggest a better internal unit. HUD displays percentages. The player and all three NPC roles share the same baseline maximum shield and hull values for this increment.

### 5.1 Damage order

- Incoming damage is applied to shields first.
- Any damage exceeding remaining shield capacity carries over to hull.
- Hull cannot fall below zero.
- Hull reaching zero emits a single destruction event; repeated updates must not destroy the same actor repeatedly.
- Shield recharge begins after a configurable quiet period following the last hit and proceeds at a named rate.
- Shield recharge stops at maximum capacity.
- Hull does not regenerate or repair during flight.

The precise recharge delay/rate and weapon damage are balance values. Bunsen should select conservative named defaults and expose the agreed combat tuning controls; do not scatter constants across update/render code.

### 5.2 Collision damage

Asteroid collision damage should be based on relative impact speed, with a configurable threshold below which collisions do no damage and a capped damage curve above it. Apply damage through the same ship-defence service as weapon hits. Prevent one sustained overlap from applying damage every frame: use collision-entry/cooldown handling or a single impact event with a clear re-arm condition.

Do not add ship-to-ship collision damage unless required by existing collision behaviour; it is not a confirmed requirement for this increment.

## 6. Player laser weapon

Implement one fitted basic laser with no ammunition.

Weapon model fields should include:

- heat and maximum heat;
- heat added per shot;
- cooling rate;
- shots per second;
- damage per hit;
- firing/cooldown state;
- last-shot or cadence accumulator.

Holding the fire input produces repeated shots at the configured cadence. Releasing stops firing. When heat reaches the overheat threshold, firing is locked until the weapon cools below a defined re-arm threshold. Use hysteresis to avoid rapid on/off oscillation at the threshold.

Firing is player-controlled and does not require a selected target. A shot is resolved immediately along the firing ray (effectively infinite projectile speed) while a short-lived visible laser effect is rendered along that ray. The visual effect must not be used as the authoritative hit test.

### 6.1 Targeting and aim assistance

- Use the ship's forward direction as the firing direction.
- Automatically identify eligible targets inside a configured range and forward-facing cone.
- Target acquisition is informational; the player may fire without a target.
- Apply only a small, configurable correction to the firing direction when a valid target is close enough to the centre of the forward cone.
- Keep manual aim dominant; no homing or projectile steering.
- Targeting range and angular tolerance are separately tunable in test mode.
- Auto-aim strength is tunable, with zero meaning fully manual aim.

Use a ray/sphere or ray/bounding-volume hit test against active target colliders. Select the nearest valid hit along the firing ray. Do not use a broad auto-aim snap that changes the player's view or rotates the ship unexpectedly.

## 7. Asteroid field

Asteroids are world actors with stable IDs, position, collision radius, drift velocity and durability.

- Spawn more asteroids in configured asteroid-field regions.
- Drift is predictable: each asteroid follows a stable velocity vector for its active lifetime; no random per-frame direction changes.
- Asteroids can be hit and destroyed by the player's laser.
- A destroyed asteroid emits a lightweight effect and is removed from active simulation.
- No ore, cargo drops, mining rewards or salvage in this increment.
- Asteroid impacts apply shield/hull damage using the collision model in section 5.2.

Use deterministic seeded spawning in tests. Keep asteroid geometry simple and procedurally generated; gameplay and collision correctness take priority over visual detail.

## 8. NPC ships

### 8.1 Initial roles

Implement exactly three behavioural roles:

| Role | Initial behaviour |
|---|---|
| Cargo | Civilian traffic; normally avoids combat and flees from threats |
| Police | Patrols around stations/trade routes; responds to observed crimes and identified wanted ships |
| Pirate | Seeks vulnerable cargo ships, attacks civilians, and may fight or flee based on damage and relative capability |

Mining traffic around asteroid fields is a cargo-role variant with a mining activity/visual identifier, not a fourth combat role or separate ship-stat class in this increment.

All NPC roles share the same initial shield and hull maximums. Their behaviour differs by role, not by baseline durability.

### 8.2 Movement and behaviour

NPCs have their own movement and predictable drift, independent of the player's input. Use the existing flight model's vector/quaternion conventions and fixed-step timing, but do not let NPC control logic call player input handlers.

For this first pass, implement bounded, comprehensible behaviours rather than a general-purpose behaviour-tree framework:

- Cargo: cruise along a local route/traffic lane; if threatened, choose an escape heading and accelerate away.
- Police: patrol a local station/trade-route region; when a criminal is identified or a crime is witnessed/reported by a direct local observer, pursue the target.
- Pirate: select a nearby vulnerable cargo target, approach within weapon range, fire while target is in a useful firing cone, and retreat when its configured damage threshold is reached.
- Any NPC may disengage when the target leaves its local detection/simulation area.
- Retreat success depends on relative speed and manoeuvrability. A faster pursuer can keep a slower target from escaping. Some role/configuration combinations can choose not to flee.

Use a small finite-state model per role (for example CRUISE, INVESTIGATE, PURSUE, ATTACK, FLEE, RETURN_TO_ROUTE). Transitions must be deterministic under seeded test inputs and have explicit thresholds/cooldowns to avoid state flicker.

NPC-vs-NPC attacks use the same weapon, hit and shield/hull rules as player combat. The initial release does not need advanced tactical coordination.

### 8.3 NPC communications deferred

Inter-ship communications, sharing sightings, pirate coordination and police-wide intelligence propagation are explicitly deferred. Basic police response may use direct local observation of a crime or a target's identified criminality while within scanner range. Do not introduce a communications network or imply off-screen NPCs know about events.

### 8.4 Local simulation boundary

Only actors inside the player's scanner simulation region are actively modelled.

- Maintain a bounded active actor collection.
- Spawn actors when traffic/density rules and local capacity allow.
- Despawn or deactivate actors that leave the region; do not keep simulating the entire system.
- Prevent repeated spawn/despawn flicker at the boundary using a small hysteresis margin.
- Keep a cap on active NPCs and asteroids to protect frame rate.
- Do not simulate combat or progression for actors outside the active region in this increment.
- On re-entry, actors may be respawned as new local encounters; persistent off-screen continuity is not required.

Scanner discovery and active simulation should be separate concepts if needed: a contact may become known at a distance without requiring full AI/physics simulation. The exact low-cost representation should be selected during implementation.

### 8.5 Traffic distribution

Spawn probability is weighted by location:

- General space: low mixed traffic.
- Near stations: increased cargo traffic and police presence.
- Trade routes: cargo traffic, pirates and police.
- Asteroid fields: increased asteroid density and mining-variant cargo ships.

Do not hard-code a separate world simulation per named system. Use data/configuration for location weights and spawn profiles.

## 9. Detection, identification and HUD

Detection is automatic and reciprocal; the player does not initiate a manual scan.

Use progressive information states:

1. **Unknown / distant:** no identity information; a contact may not yet be displayed.
2. **Detected:** contact marker/return only.
3. **Classified:** broad role/type becomes available.
4. **Identified:** ship identity/type and known legal standing become available.

The exact transitions are based on distance, scanner capability and a modest identification delay or confidence threshold. Do not expose a ship's legal standing before it is identified.

NPCs use the same principles to detect the player. Police may have stronger scanner capability; civilian ships basic capability; mining variants specialise in asteroid detection. Keep scanner ranges and thresholds as named configuration values.

HUD legal-status colour progresses green to red:
- green: law-abiding civilian;
- intermediate colours: suspicious/increasing criminality;
- orange: criminal or actively threatening;
- red: extreme wanted/hostile-to-state status.

Use a continuous scalar criminality value internally and map it to discrete display bands. Keep the mapping centralised. A ship colour must not disclose unknown information before identification.

Combat HUD must show player shield, hull and weapon heat. When a target is acquired, show the contact's classification/identity only to the level currently known. Do not clutter the first-person view with persistent labels for unidentified distant objects.

## 10. Criminality and police response

Use a single scalar criminality measure for this increment, with a documented bounded range and named thresholds. Keep the model extensible but do not implement multi-dimensional crime categories.

- Attacking a law-abiding civilian cargo ship increases criminality.
- Other crimes should only be added when their gameplay consequences are explicitly defined.
- Criminality decays gradually over elapsed active gameplay time while the player is not committing further crimes.
- Do not decay while the tab/game is suspended or exploit a large resume delta.
- Police response scales with identified criminality: low status has little response; higher status causes investigation/pursuit and extreme status becomes a priority target.
- A police ship must not react to a player's crime unless it directly observes the act or subsequently identifies the player as wanted within its own detection range. No global omniscience.
- Keep decay rate, crime increment, response thresholds and scanner capability in central configuration.

No fines, redemption missions, bounty contracts, multi-dimensional reputation, or crime-specific legal system in this increment.

## 11. Destruction and recovery

### 11.1 NPC and asteroid destruction

- NPC hull reaches zero: emit one simple ship explosion effect and remove the NPC from active simulation.
- Asteroid durability reaches zero: emit a simple asteroid destruction effect and remove it.
- No cargo drops, wreckage, persistent debris field, salvage, mining rewards or recovery interaction.

### 11.2 Player ship destruction

- Emit a brief, lightweight destruction effect.
- Restore the player to the most recent station checkpoint.
- Retain the three most recently visited station checkpoints as requested.
- Preserve the existing station-only checkpoint principle; do not save mid-flight state.
- Ensure the player cannot continue the destroyed flight simulation while recovery occurs.
- The restored player is docked at the checkpoint station and station services work normally.

Checkpoint history must be versioned and validated. Existing saves should migrate to a valid one-entry checkpoint history based on their saved station. Avoid trusting arbitrary storage objects; reuse the existing save validation approach and add bounds/schema checks.

### 11.3 Surrender

The user wants surrender to be an option for a wanted player, with a cost, but has not selected the exact penalty. **Recommendation for approval:** defer the surrender interaction from this first implementation slice and implement the destruction/checkpoint path first. This avoids inventing a fine or permanent-loss economy before those systems are designed. Keep the recovery service boundary suitable for a later surrender path. If the user wants surrender in this increment, obtain approval for a specific non-destructive penalty before coding it.

## 12. Test-mode tuning

Extend the existing test-only tuning panel, keeping all values in memory and applying changes through explicit runtime setters. Tuning changes must not mutate production defaults or normal game saves.

Required controls:

| Area | Control | Range/behaviour |
|---|---|---|
| World | NPC traffic | Low ↔ High |
| World | Asteroid density | Low ↔ High |
| World | Cargo spawning | Enable/disable |
| World | Police spawning | Enable/disable |
| World | Pirate spawning | Enable/disable |
| Player | Starting shields | 0–100% |
| Player | Starting hull | 0–100% |
| NPC | Starting shields | 0–100% for newly spawned NPCs |
| NPC | Starting hull | 0–100% for newly spawned NPCs |
| Weapon | Fire rate | Numeric slider within safe configured bounds |
| Weapon | Cooling speed | Numeric slider within safe configured bounds |
| Targeting | Acquisition range | Numeric slider within safe configured bounds |
| Targeting | Orientation tolerance | Numeric slider within safe configured bounds |
| Targeting | Aim assistance | 0–100% or documented equivalent |

The UI should display current values and units. Sliders must have meaningful defaults and be keyboard accessible. NPC enable/disable settings affect future spawning; define whether existing actors are retained or removed when a type is disabled (recommended: stop new spawns, retain existing active ships until they leave range).

Starting shield/hull settings apply when a player session is initialised and when an NPC is spawned, not continuously every frame. Changing a starting value must not refill or damage already-active actors unless a separate explicit live-adjust action is added.

The user's requested NPC traffic and asteroid density are qualitative Low-to-High controls; use a small documented mapping to spawn intensity rather than exposing arbitrary technical counts.

## 13. Save migration and compatibility

- Preserve the existing production/test save-key separation.
- Add versioned migration for scalar criminality and three-station checkpoint history.
- Existing saves receive safe defaults: zero criminality and a checkpoint derived from the currently saved station.
- Do not persist NPCs, asteroids, weapon heat, shield/hull mid-flight state or active combat encounters.
- On station restore, initialise player ship combat state at configured defaults.
- Validate all saved numeric values, identifiers and array lengths. Reject malformed checkpoint entries safely.
- Test-mode tuning remains session-only and outside the save object.

## 14. Performance and determinism

- Update world actors on the existing fixed-step loop.
- Keep rendering interpolated/separate from model state.
- Cap active NPC and asteroid counts with named configuration values.
- Use simple collision shapes and broad-phase spatial bucketing if needed; avoid O(n²) all-pairs work as actor counts grow.
- Use seeded/injectable randomness for spawn and behaviour tests.
- Avoid creating/destroying large numbers of Three.js objects every frame. Pool short-lived laser/explosion visuals if profiling shows this is needed.
- Do not add a physics package without a measured need and a separate design approval.

## 15. Security, privacy and production/test separation

- No remote service or multiplayer trust boundary is introduced.
- Treat all browser state and test build contents as user-controlled/public.
- Keep test tuning and controlled-spawn code out of the production entry point and built artifacts.
- Validate all tuning values at the model boundary, not only in HTML input constraints.
- Do not add secrets, analytics identifiers, external telemetry or network calls.
- Preserve same-origin CSP and dependency constraints.
- Worf should independently review the implementation for application security and production/test separation after implementation.

## 16. Proposed implementation sequence

### Slice 1 — Full-screen lifecycle and defect correction
- Add application root full-screen ownership.
- Relocate test overlays under that root.
- Add station and flight full-screen controls.
- Add fullscreen/docking/trading browser regression tests.
- Confirm existing launch/docking flows and test build still work.

### Slice 2 — Combat model and player weapon
- Add ship defence, shield recharge and hull damage.
- Add weapon heat/cadence/cooling and continuous fire.
- Add hitscan ray resolution and visible laser effect.
- Add target detection/limited aim assistance.
- Add combat HUD.
- Unit and browser tests for hit, overheat, cooldown, shield depletion, hull damage and destruction.

### Slice 3 — Asteroids
- Add predictable asteroid drift, field density and collision damage.
- Add laser destruction and lightweight effect.
- Test collision thresholds, cooldown and destruction.

### Slice 4 — NPC roles and local traffic
- Add local actor lifecycle and bounded spawn rules.
- Add cargo, police and pirate movement/role state.
- Add reciprocal progressive detection and HUD identification.
- Add location-weighted traffic and mining cargo variant.
- Test active-region bounds and role behaviour.

### Slice 5 — NPC combat, criminality and recovery
- Add NPC attacks using common weapon/defence services.
- Add role-specific flee and pursuit behaviour.
- Add scalar criminality, time decay and local police response.
- Add checkpoint history/migration and player destruction recovery.
- Test observed crime, police detection, flee outcomes and recovery.

### Slice 6 — Tuning and balancing
- Complete test-only tuning controls and runtime setters.
- Verify test controls do not enter production output.
- Run integrated browser play tests and performance checks.
- Adjust defaults based on observed gameplay, not visual polish.

Each slice should be independently testable and should not break the existing station/trading flow.

## 17. Acceptance and verification strategy

### Unit tests
- Shield-first damage and overflow to hull.
- Shield recharge delay/rate and cap.
- Hull floor and one-time destruction event.
- Weapon cadence, continuous hold, release, overheat lockout and cooling re-arm.
- Ray hit ordering and target cone/range.
- Aim-assist bounds and zero-assist manual mode.
- Asteroid drift determinism, impact threshold/cooldown and destruction.
- NPC role state transitions, flee/pursuit speed comparison and attack cadence.
- Criminality increment, bounded scalar, time decay and threshold mapping.
- Spawn weighting and seeded reproducibility.
- Save migration and malformed checkpoint rejection.

### Integration/browser tests
- Full-screen launch, tuning panel visibility, docking to station, station actions, exit/re-enter and fullscreen denial.
- Player laser can destroy an asteroid and NPC.
- Shield absorbs hits before hull; hull damage and ship destruction behave correctly.
- NPC cargo/police/pirate roles spawn and behave in expected locations.
- Pirate can attack cargo; police respond only to locally observed/identified crime.
- Progressive detection hides identity/status until sufficient scanner information is available.
- Player can escape by normal flight or jump if surviving the jump preconditions.
- Player destruction restores a station checkpoint and retains at most the latest three visited stations.
- Test settings change runtime behaviour and do not persist to saves.
- Production build contains none of the test-only controls/modules.

### CI
Run the repository's complete existing CI suite plus new tests, production/test builds, build separation verification, dependency audit, licence verification and browser tests. Do not claim a check passed unless the workflow result is verified for the exact proposed commit.

## 18. Open decisions requiring user approval

1. **Surrender:** recommended defer from this increment; if retained, select a specific penalty before implementation. No permanent upgrade loss should be introduced without explicit approval.
2. **Combat balance defaults:** Bunsen may propose initial numeric defaults for weapon damage, fire rate, heat, cooling, shield recharge and NPC behaviour as tunable values. These are implementation defaults, not additional product requirements.
3. **Scanner progression values:** Bunsen may propose detection/classification/identification ranges and scanner capability multipliers for playtesting.
4. **NPC active limits:** Bunsen may propose safe caps for active ships/asteroids and expose density through Low-to-High controls.

Everything else in this design reflects the agreed first-pass requirements. If implementation reveals a material gameplay change or scope expansion, stop and ask rather than silently deciding.

## 19. Approval and delivery gates

This document is a technical design proposal only.

1. User reviews and approves the design and open decisions.
2. Bunsen implements the approved scope on a feature branch.
3. Worf independently reviews the implementation and security boundaries.
4. Bunsen remediates findings until Worf is satisfied.
5. CI must pass for the exact final implementation commit.
6. Return to the user for test-play and acceptance.
7. Merge and deployment require separate explicit user approval.

No gameplay code, save migration, merge or deployment is included in this design-only change.
