# Starfarer — 3D Flight Technical Design

**Status:** Approved for implementation  
**Owner:** Bunsen Honeydew  
**Date:** 19 December 2026  
**Scope:** Approved technical specification for the station/flight integration. Implementation is in progress on this branch.

## 1. Purpose and design goals

This document proposes a practical architecture for extending the existing static, browser-based Starfarer trading prototype into a 3D spaceflight game.

The design must:

- Preserve the existing trading, credits, cargo, system and save behaviour.
- Run as a single-player browser application and remain deployable to GitHub Pages without a game server.
- Provide full 3D flight inside a star system, with a clean, ship-free first-person viewpoint; no cockpit, canopy, dashboard or player-ship geometry is visible in normal play.
- Support manual docking, an optional docking-computer upgrade, system navigation and hyperspace travel.
- Keep rendering, flight simulation, gameplay rules and interface code separate enough to test independently.
- Allow rapid iteration in test mode without exposing developer-only controls in production.
- Use original or appropriately licensed code and assets; Oolite/Elite are gameplay references only.

The first engineering increment should be a playable flight-and-docking vertical slice, not a complete combat or economy simulation.

## 2. Recommended technology

### 2.1 Rendering: Three.js

Use **Three.js** for WebGL rendering.

Reasons:

- Mature browser-native 3D rendering with a manageable learning and maintenance burden.
- Supports a clean first-person camera and a test-only chase camera, procedural geometry, lighting, starfields and spatial transforms.
- Works with a static hosting model; no server-side rendering or game service is required.
- The project can create original procedural models initially and replace them with licensed/original assets later.

Use a pinned Three.js release through npm and bundle it at build time. Do not load runtime libraries from a public CDN. This keeps runtime assets same-origin, makes releases reproducible and fits the current restrictive Content Security Policy.

### 2.2 Build tooling: Vite

Introduce Vite as a lightweight build tool:

- Source remains standard JavaScript ES modules.
- Three.js and application modules are bundled into static output.
- GitHub Actions runs tests and produces the Pages artifact.
- The production and test entry points are built as separate outputs or copied into distinct paths.
- No application server is required at runtime.

Keep the existing Node.js 22 environment. Pin direct dependency versions, commit the npm lockfile and use `npm ci` for every CI and release build. A clean checkout plus the committed lockfile must produce the same dependency graph and build inputs.

Before adopting a package, review its direct and transitive dependency provenance, maintainer activity, release history, security posture and licence compatibility. Record the package/version and licence decision. CI must run dependency vulnerability auditing against the lockfile with explicit release thresholds: block on every Critical or High severity advisory, and block on any severity where a credible exploit affects the shipped dependency/use. Moderate and Low findings must be recorded, triaged and assigned an owner; they do not automatically block a release unless exploitability or exposure warrants it. Do not silently suppress advisories. A release exception may be approved only by the repository owner (the user), must document the affected package/advisory, exposure, mitigation, remediation owner and expiry, and must expire within 30 days; renewals require fresh explicit approval.

GitHub Actions used by build and deployment workflows must be pinned to immutable full commit SHAs, with the corresponding release tag retained in a comment for readability. Keep workflow permissions least-privilege. Pull-request validation must not expose deployment credentials or receive Pages deployment permissions; only pushes to `main` may deploy to GitHub Pages. Pull-request and other-branch workflows may validate/build but must not deploy. The current Pages workflow's deployment job is gated on `refs/heads/main`; `main` is the authoritative deployment source branch. This design does not assume GitHub branch protection is configured. Avoid executing untrusted pull-request content in privileged workflows.

## 3. High-level architecture

Use a layered client-side architecture:

| Layer | Responsibility |
|---|---|
| Application shell | Boot, mode selection, lifecycle, error handling and save coordination |
| Presentation | Three.js renderer, scene composition, clean first-person camera, HUD and test-only chase camera |
| Input | Keyboard and mouse capture, mapping and control-state generation |
| Flight simulation | Fixed-step movement, rotation, inertia, flight assist and collision queries |
| World model | Star systems, planets, stations, docking geometry and nearby ships |
| Navigation | Galaxy map, jump-range checks, hyperspace transitions and scanner results |
| Gameplay services | Fuel, upgrades, docking state, trading access and combat rules |
| Persistence | Versioned save data and migration from the current MVP save |
| Test tools | Test-only camera and controlled simulation tools; never part of production output |

Suggested source layout:

```text
src/
  app/
    bootstrap.js
    game-session.js
    mode.js
  rendering/
    renderer.js
    scene-manager.js
    cameras.js
    hud-renderer.js
  input/
    input-manager.js
    keyboard.js
    mouse.js
    bindings.js
  simulation/
    fixed-step-loop.js
    flight-model.js
    collision-world.js
  world/
    system-factory.js
    station.js
    docking-port.js
    planet.js
    npc-ship.js
  navigation/
    galaxy-map.js
    hyperspace.js
    scanner.js
  gameplay/
    ship-state.js
    fuel.js
    weapons.js
    docking.js
    upgrades.js
  economy/
    game-core.js
  persistence/
    save-schema.js
    save-migrations.js
    save-store.js
  ui/
    menus.js
    station-interface.js
    notifications.js
test/
  unit/
  integration/
  browser/
```

This is a proposed organisation, not a requirement to create every module immediately. Keep the existing tested economy functions and move/refactor them only when the new application shell needs to import them.

## 3.1 Authoritative application and session state

The application has exactly two player-facing modes:

- STATION: station management, market, cargo, credits and destination planning are visible; the flight renderer is not running.
- FLIGHT: the full-screen flight view and flight HUD are visible; station management and all station services are hidden and unavailable.

A single GameSession controller owns the authoritative client-side gameplay state: mode (STATION or FLIGHT), currentSystemId, plannedDestinationSystemId (nullable), dockingState (DOCKED or UNDOCKED), and the active ship state used by the flight simulation.

The controller exposes explicit transition operations:
1. launch(): valid only from STATION while docked; creates the flight scene, places the ship outside station geometry, sets UNDOCKED and enters FLIGHT.
2. jumpToPlannedDestination(): valid only from FLIGHT while undocked, with a valid planned destination and existing travel preconditions; performs the existing travel operation and creates a validated open-space arrival.
3. completeDocking(): valid only after the docking simulation confirms success; sets DOCKED, disposes the flight scene and returns to STATION.
4. planDestination(id): validates and stores the planned destination without changing the current system.

This controller is the sole authority for transitions and station-service availability. Trading, upgrades and other station actions must check the session state at the gameplay-service boundary, not merely rely on disabled or hidden buttons. Custom DOM events may notify presentation code that state changed; they must not independently set docking state, change the current system or grant services. Invalid transitions must be rejected without partial state mutation.

On initial page load, restore a valid save into STATION with the ship docked. Do not create or start the WebGL flight scene until the player explicitly clicks Launch. The Launch handler requests browser fullscreen synchronously within that user gesture; fullscreen denial must not prevent launch. If fullscreen is exited during flight, flight continues and the HUD provides a way to re-enter fullscreen.

The planned destination is shown in the flight HUD. The J key invokes jumpToPlannedDestination() only in FLIGHT; it is ignored in STATION, during another transition, or when no valid destination is planned. Launch and hyperspace jump are distinct actions.

## 4. Runtime and simulation model

### 4.1 Coordinate system and units

Use a right-handed 3D coordinate system consistently throughout the game. Define a single world-unit convention and document it. World units are game-scale units, not metres; display values such as speed and distance should be converted through presentation helpers.

Represent ship position and velocity as Three.js vectors, and orientation as a quaternion. Avoid storing Euler angles as the authoritative orientation because they become fragile during combined-axis rotation.

### 4.2 Fixed-step flight simulation

Separate simulation updates from rendering:

- Run physics at a fixed target step of 1/60 second.
- Use an accumulator so rendering can run at the display refresh rate without changing simulation behaviour.
- Clamp unusually large frame deltas after tab suspension to avoid a large catch-up physics step.
- Interpolate presentation transforms between simulation states where useful.
- Pause or safely suspend simulation when the page is hidden; do not advance NPCs or the ship while the browser tab is suspended.

The initial flight model is hybrid Newtonian:

- Thrust changes velocity; the ship retains inertia when thrust is released.
- Rotation is controlled independently on pitch, yaw and roll axes.
- Flight assist applies configurable stabilisation to reduce unwanted angular and linear drift when enabled.
- Flight assist is a control aid, not an alternative movement model.
- Normal in-system flight consumes no fuel.

Tune acceleration, top speed, rotation response and assist strength through named configuration values. Do not hard-code tuning constants throughout the simulation.

### 4.3 Input

Initial target is desktop keyboard and mouse.

Proposed initial mapping for playtesting:

| Input | Action |
|---|---|
| W / S | Forward / reverse thrust |
| A / D | Yaw left / right |
| Arrow Up / Down | Pitch |
| Q / E | Roll |
| Shift | Increase thrust |
| X | Toggle flight assist |
| Mouse movement | Fine pitch/yaw aim input while pointer is captured |
| Escape | Release pointer / open pause interface |

These are proposed defaults, not confirmed final bindings. Provide a central binding map so they can be changed without editing simulation code. Mouse capture must be explicit and reversible, and the game must explain how to release it.

## 5. Cameras and cockpit

### 5.1 Normal player mode

The normal player-facing viewpoint is a clean first-person camera looking out into space. Do not render the player ship, cockpit, canopy, dashboard, interior geometry or cockpit instruments in the 3D scene. Critical flight information is presented in the existing HTML/CSS HUD overlay. The freighter is visible only when the separate test-only chase camera is enabled. This is the approved player experience.

### 5.2 Test mode

An external chase camera is permitted in test mode only for development and flight testing.

- Camera mode selection must be controlled by the build/mode configuration, not a client-side secret.
- Production output must not include the chase-camera control or test camera options.
- The chase camera follows the ship with smoothing and collision-aware positioning.
- The normal test-mode view remains the same clean, ship-free first-person view; the chase camera is an explicit test-only option.

Do not rely on a shared key or hidden UI as a security boundary. The current test site is public client-side code; its shared access code is inspectable and bypassable. Treat the entire test deployment, its source, assets, save data and runtime state as public. It must contain no secrets, credentials, private/licensed assets without redistribution rights, privileged operations or sensitive personal/production data. Build-time separation is solely a release-quality and accidental-exposure control, not authorisation. If private testing is ever required, use hosting-level or server-enforced access control; a client-side gate cannot provide it.

## 6. Star-system scene and navigation

### 6.1 System construction

Create each star system from data rather than bespoke scene code. A system definition should include:

- Stable system identifier and display name.
- Star and planet descriptors.
- Station position, orientation, model parameters and docking-port parameters.
- Jump arrival bounds and excluded volumes.
- Economy, government, security and technology attributes already used by the trading game.

The first release needs only Greenhaven and Ironfall, each with one station using a common station design. Planets may be scenery. Planetary landing and additional hidden points of interest are excluded.

Use procedural primitive geometry for the first pass: original station modules, docking ring/entrance, ship silhouettes, planets and starfield. Do not introduce external model or texture dependencies until their provenance and licence are recorded.

### 6.2 Hyperspace

Hyperspace is a discrete transition between systems, not continuous manual interstellar flight.

- The galaxy map displays known and unexplored systems.
- A jump can be selected to any visible system within the ship's current fuel range; there are no fixed jump lanes.
- A future fuel increment may consume fuel on jumps, use capacity upgrades to increase jump range and allow refuelling at stations. None of these mechanics is part of the current station/flight integration; see section 6.3.1.
- On arrival, place the ship in open space within the destination system's configured arrival region near its station. The ship is never automatically docked and must never spawn inside station geometry, a docking corridor, a planet exclusion volume or another hazard.
- Define the arrival region relative to the station, with explicit minimum/maximum separation and exclusion volumes. Use bounded candidate selection and validate every candidate against world geometry and hazard bounds.
- If candidate selection fails, use a configured deterministic fallback that is also validated; fail the jump safely rather than spawning at an invalid location.
- Register the station with the scanner immediately on arrival, even if it is not initially visible.

The jump-distance/fuel-consumption formula and the actual system coordinates remain balance data to be set during implementation and playtesting. Keep them in data/configuration, not renderer code.

### 6.2.1 Arrival and launch placement contract

Each system definition provides station-relative launch and hyperspace-arrival placement data. Launch spawn is a validated point outside station structure and the docking corridor, with manoeuvring clearance. The hyperspace arrival region is a bounded volume near the destination station, expressed relative to the station transform.

Candidate selection must be deterministic under test (injectable seeded random source), bounded in attempts, and validated against station structure, docking corridor, planets and configured hazards. Each system definition includes a known-good fallback validated by the same checks. If no safe candidate or fallback exists, abort the jump without changing current system, cargo, credits or progression.

The destination station is registered with the scanner as soon as the scene is created. The ship always arrives UNDOCKED in FLIGHT. Arrival must never invoke docking completion or enable station services.

### 6.3 Scanner and station locator

The scanner queries the system's object registry rather than relying on rendered visibility or draw distance. It therefore detects registered objects throughout the system.

- Basic scanner reports a general bearing/direction to the station.
- Scanner upgrades improve bearing/position accuracy and identification detail.
- Scanner results are presented on the flight HUD and radar.
- The scanner must not reveal details beyond the current equipment's information level.
- Scanner accuracy is a gameplay parameter, not a rendering parameter.

### 6.3.1 Fuel scope for the station/flight integration

The current travel implementation has no fuel-consumption or jump-range model. This integration preserves existing travel/economy behaviour and must not introduce fuel deductions, capacity upgrades or jump-range restrictions by implication. Fuel purchase, consumption, capacity upgrades and range balancing are deferred to a separately specified and approved gameplay increment. Do not present invented fuel values as functional mechanics.

## 7. Station approach and docking

Model docking as an explicit state machine:

1. **Undocked** — normal flight.
2. **Station detected** — scanner provides a bearing and distance.
3. **Approach** — player flies towards the station.
4. **Port alignment** — player matches the docking entrance's position, orientation and rotation.
5. **Docking corridor** — ship enters the valid approach volume and moves through the port.
6. **Docked** — ship is attached/placed at the station and station services become available.
7. **Aborted / collision** — alignment or collision failure returns the ship to a recoverable flight state.

The docking port should expose a world-space transform and a defined approach corridor. The station can rotate; the corridor and its valid orientation must rotate with it. Validate the ship's position, velocity and orientation against configurable tolerances before accepting docking.

Manual docking must always be possible. The optional docking computer upgrade automates the final approach and alignment only; it must not be required to dock. The computer should take control through the same flight-control interface used by the player, so its behaviour is visible and testable rather than teleporting the ship into the station.

Initial collision handling should be forgiving enough to support learning: detect invalid entry, stop the docking transition and return the ship to a safe nearby position with a clear HUD message. Exact collision penalties and recovery rules remain open for playtesting.

## 8. NPC ships and combat extension points

NPC ships are spawned on demand around the player and removed/recycled when no longer relevant. Do not simulate distant traffic continuously.

Initial NPC roles are traders, police/security patrols and pirates. Use simple state machines and route/intent data so ships appear to move believably without a heavyweight AI framework.

The first flight-and-docking vertical slice can use non-hostile traffic placeholders. Combat is a subsequent increment:

- Player firing remains manual.
- Targeting HUD provides acquisition, tracking and aiming information but never fires automatically.
- Support fixed forward, rear, left and right weapon mounts as independent firing directions.
- Support gimballed mounts with a configured mechanical tracking arc.
- Keep weapon simulation separate from rendering and input.
- Defer damage, shields, destruction, escape and recovery rules until the combat increment.

## 9. HUD and user interface

Keep the flight HUD readable and stable:

- Speed and direction.
- Station locator and distance.
- Flight direction / targeting reticle.
- Radar for nearby objects.
- Fuel and ship status.
- Weapon acquisition, tracking and aiming indicators when weapons are implemented.

Use semantic HTML for text and controls wherever possible. Avoid rendering essential information solely as low-resolution canvas text. Provide clear status feedback for docking alignment, scanner detection, fuel/range limits and hyperspace transitions.

## 10. Persistence and compatibility

The current MVP uses a small localStorage save object. Preserve its gameplay fields and add a versioned schema rather than replacing save behaviour wholesale.

Proposed save structure for the initial station/flight integration:

- schema version
- credits and cargo
- current system
- planned destination
- ship equipment and upgrade state only for equipment already implemented
- player/session progression and activity log as appropriate

For this increment, persist gameplay progress at station checkpoints only. Do not persist partial in-flight position, velocity, orientation or a flight-mode flag. Loading a valid save always restores the player docked at the saved current system's station. Mid-flight resume is deferred.

Migration and validation requirements:

- Recognise the existing unversioned MVP save and migrate credits, cargo, location and trip count without loss; initialise new ship/flight fields to safe defaults.
- Treat localStorage as fully user-controlled and neither confidential nor integrity-protected. It is convenience persistence only; never trust it for security-sensitive decisions or real-money transactions.
- Bound the raw serialized save before parsing (maximum: 64 KiB per save), log entries (maximum: 30), log time strings (maximum: 32 characters) and log messages (maximum: 300 characters). Apply the following validation ceilings. These are defensive data-integrity limits, not gameplay balance targets; lower gameplay limits still apply:

  | Field | Accepted range / rule |
  |---|---|
  | Credits | Integer from 0 to 1,000,000,000 inclusive; all credit arithmetic must remain within this bound. |
  | Trip count | Integer from 0 to 1,000,000 inclusive. |
  | Legacy MVP cargo | `food` and `machinery` are integers from 0 to 10; their sum must not exceed the existing `CAPACITY` of 10. |
  | Expanded cargo capacity | Integer from 10 to 10,000 inclusive; each registered commodity quantity is an integer from 0 to 10,000 and total cargo must not exceed the saved ship capacity. Unknown commodity IDs are rejected. |
  | Fuel | Fuel and fuel capacity are finite numbers from 0 to 10,000 inclusive; capacity must be at least 1 and current fuel must be no greater than capacity. Fuel consumption and jump range must remain non-negative. |
  | Equipment | Upgrade level is an integer from 0 to 10 inclusive; only explicitly registered equipment IDs are accepted. |
  | System/world position | Each coordinate is finite and within -1,000,000,000 to +1,000,000,000 game units. System and object identifiers must exist in the current data registry. |
  | Ship velocity | Each component is finite and within -1,000,000 to +1,000,000 game units per second. |
  | Ship orientation | Quaternion components are finite and each within -1 to +1; the quaternion must have a non-zero norm and be normalised before use. |
  | Activity log | At most 30 entries; each entry has a valid bounded timestamp string and message no longer than 300 characters. |

  Reject NaN, infinities, unsafe integers for integer fields, negative values where invalid, unknown identifiers and impossible combinations. If future gameplay requires a higher ceiling, change this schema deliberately with corresponding migration and tests; do not silently widen limits.
- Parse into a temporary candidate, validate the complete schema and only then construct runtime state. Do not partially merge unvalidated input into live state.
- Add an explicit schema version and ordered migration functions. Reject unsupported future versions without rewriting them.
- Make migration non-destructive: retain the original legacy save until the migrated save has been successfully written and read back. On validation or migration failure, preserve the original bytes and offer a clear recovery/reset choice rather than silently overwriting it. Keep a recoverable backup during migration.
- Handle unavailable storage, security exceptions and quota errors explicitly. The game must continue in a clearly indicated volatile session where practical, and must not claim that a save succeeded when it did not.
- Keep production and test save namespaces separate.

For the first flight and station/flight integration, station-only checkpoints are selected. On load, restore the player docked at the saved current system's station and retain the planned destination. Mid-flight resume is deferred.

## 11. Test and production build separation

Continue using separate production and test URL paths, but make the distinction at build time:

- Produce independent Vite build configurations/entry points for production and test mode. The production bundle must not import, contain or expose chase-camera controls, debug overlays, controlled spawning, test reset tools or other developer-only modules.
- The test build may include those tools, but its entire output is public and must use non-sensitive synthetic/test data only. The existing shared test key is casual friction only, not authentication.
- CI must inspect the production artifact (including bundled chunks and source maps, if any) for test-only modules, labels and controls, and fail if they are present. Do not publish production source maps unless there is a deliberate, documented need.
- Both outputs remain static and same-origin. Build paths and asset URLs must work when hosted beneath the repository's GitHub Pages project-site base path, not merely at domain root.
- Do not place secrets in environment variables that are exposed to Vite client bundles, bundled configuration, test assets or save data. Any Vite `VITE_*` variable must be assumed public.
- If private test access is required later, implement hosting-level or server-enforced access control; do not attempt to make the static client gate private.

## 12. Performance and resilience

Initial target: stable, comfortable desktop play on a modern integrated-GPU laptop at 1080p. This is a proposed target and needs validation against actual user hardware.

Implementation guidance:

- Cap device pixel ratio (initial proposal: 1.5) and expose a quality setting if required.
- Use simple geometry, limited dynamic lights and frustum culling.
- Reuse materials and geometries; instance repeated stars/objects where beneficial.
- Avoid expensive per-frame allocations in the physics loop.
- Pause simulation on hidden tabs and handle WebGL context loss with a recoverable message/reinitialisation path.
- Provide a clear fallback message when WebGL is unavailable.
- Record frame time and active object counts in test mode only.

No external telemetry is required.

## 13. Delivery increments

| Increment | Outcome | Main acceptance evidence |
|---|---|---|
| A. 3D foundation | Static scene, clean first-person camera, keyboard/mouse flight and flight-assist toggle | Can fly, rotate and retain inertia; simulation remains stable across frame rates |
| B. System navigation | Data-driven Greenhaven/Ironfall scenes, galaxy map, fuel/range checks, hyperspace and safe random arrival | Valid jumps consume fuel; invalid jumps do not; arrivals avoid exclusion volumes |
| C. Station and docking | Station, rotating port, scanner locator, manual docking and docking computer upgrade | Scanner finds station; manual docking succeeds; invalid approaches recover; computer docks through same control path |
| D. HUD and traffic | Required flight HUD instruments and basic trader/security/pirate traffic | HUD values match simulation; NPCs spawn/recycle without distant simulation |
| E. Combat | Weapon mount types/orientations, manual fire and targeting assistance | Player input is required to fire; gimbals respect limits; targeting never auto-fires |
| F. Trading integration | Station trading/services, fuel purchase, upgrade purchase and save migration | Existing trading loop remains functional; existing saves migrate; test and production saves stay separate |

Build and validate each increment in test mode. Do not merge a major gameplay increment until automated checks and Worf's independent security review are complete.

## 14. Testing strategy

### Build, deployment and security regression checks

- CI starts from a clean checkout and uses `npm ci`; it must not rely on a developer's existing node_modules or uncommitted generated files.
- Run tests, dependency vulnerability audit, production build and test build as distinct required checks.
- Verify the configured Vite base path against the repository's GitHub Pages project URL and inspect the generated HTML/chunk references.
- Inspect production output for test-only module names, camera/debug controls and test UI strings. Fail closed if a test-only module is included.
- Inspect test output and its fixtures for credential-like values, private user data and production data; only synthetic data is permitted.
- Serve the built production and test outputs locally at the same path depth as GitHub Pages and run browser smoke tests under the shipped CSP. Check Three.js/WebGL startup, asset loading, worker requirements, console errors and CSP violations.
- Verify workflow permissions and triggers: pull-request jobs receive no Pages deployment permission or secrets; only the deployment job running for `refs/heads/main` can publish. `main` is the single authoritative Pages deployment source branch; no claim is made that branch protection is enabled. Review action references for full commit-SHA pinning.
- Test save byte/entry limits, every numeric and string bound, malformed JSON, corrupted and oversized values, partially valid objects, unknown identifiers, unsupported future schema versions, legacy migration, interrupted migration, backup restoration, storage denial and quota failure. Assert that failed migration never overwrites the original save.

### Station/flight integration acceptance tests

- Initial load displays station interface only; no flight renderer, loop or HUD is started.
- Launch is accepted only while docked in station mode; it starts flight, spawns clear of station geometry and requests fullscreen from the direct click handler.
- Fullscreen rejection or unsupported fullscreen does not prevent flight.
- Station UI is hidden and station services unavailable throughout undocked flight.
- Planned destination remains visible in the flight HUD; J triggers a jump only in flight mode with a valid destination and existing travel preconditions.
- A successful jump atomically changes the system and spawns the ship undocked in the safe arrival region near the destination station.
- Arrival candidates and fallback cannot place the ship in station, planet or hazard geometry; if no safe point exists, the jump fails without partial state mutation.
- Destination station is immediately discoverable through the scanner.
- Only successful manual docking returns to station mode and restores station services.
- Loading a save restores the player docked at the saved system's station with the planned destination preserved; no partial in-flight state is restored.
- Fullscreen changes do not change docking or application mode. Leaving flight mode disposes the simulation loop and input listeners.
- Fuel and jump-range mechanics are not added by this integration.

### Unit tests

- Flight acceleration, inertia, stabilisation and rotation.
- Fuel consumption, capacity and jump-range calculations.
- Safe arrival candidate selection and exclusion-volume checks.
- Scanner bearing/accuracy and object identification.
- Docking-state transitions, alignment tolerances and failure recovery.
- Weapon orientation and gimbal arc limits.
- Save validation and migration from the current MVP format.

### Integration tests

- A jump from one system to another updates system state, consumes the correct fuel and selects a safe arrival.
- Scanner locates the station after an arrival where it is not initially visible.
- Manual docking unlocks station services.
- Docking computer completes the final manoeuvre through the flight controller.
- Trading and upgrade operations preserve existing credits/cargo rules.
- Test and production save namespaces remain isolated.

### Browser tests

Use browser automation for critical user journeys once the new renderer is introduced. Verify startup, input capture/release, clean first-person view, hyperspace arrival near the destination station, manual docking and station-only save/load and graceful WebGL failure. Keep tests deterministic by injecting random sources and controlling simulation time.

## 15. Security, build and licence requirements

### 15.1 Runtime policy and Content Security Policy

- Bundle dependencies locally; no runtime CDN or remote executable assets.
- Preserve the current same-origin restrictive CSP as the starting policy. Verify the actual built production and test applications under it, including Three.js/WebGL initialisation, generated asset URLs, fonts/images, any workers and any browser automation. WebGL itself does not justify broad remote origins.
- Do not add `unsafe-inline`, `unsafe-eval`, wildcard sources or broad remote origins as a convenience. If a specific directive must change, document the exact directive, browser requirement and evidence, and keep its scope as narrow as possible. Prefer external same-origin scripts/styles and avoid inline executable code.
- Test the built site at the actual GitHub Pages project-site path, not only via a local root URL. Verify that all generated chunks and assets resolve same-origin.

### 15.2 Build and CI release contract

- CI performs a clean checkout, `npm ci`, unit/integration tests, dependency audit, production build and test build.
- The Pages artifact is assembled only from the explicit Vite output directories; do not copy the repository wholesale or publish development files accidentally.
- Verify production output excludes all test-only code and developer controls; verify the test output contains no secrets or sensitive data.
- Run browser smoke tests against the built outputs under the effective CSP. Include startup and WebGL failure handling, and check for unexpected console/CSP errors.
- Keep pull-request validation unprivileged: no deployment permissions or secrets for untrusted PR code. The only deployment source is `main` (`refs/heads/main`), after the build and validation jobs succeed; this document does not assume branch protection is configured.
- Set workflow permissions explicitly to the minimum required for each job. Pin every third-party GitHub Action to a full immutable commit SHA and annotate it with the corresponding version tag.
- Dependency audit policy: block releases for all Critical and High severity advisories, and for any lower-severity advisory with a credible exploit affecting the shipped dependency/use. Moderate and Low findings require recorded triage and an owner, but are not automatic blockers absent exploitability or material exposure. Only the repository owner (the user) may approve an exception. Every exception must record the advisory/package, exposure, mitigation, remediation owner and expiry no more than 30 days after approval; renewal requires fresh explicit approval. No advisory may be silently suppressed.

### 15.3 Dependencies and assets

- Pin dependency versions and commit the lockfile; use `npm ci` so clean builds use the locked graph.
- Review direct and transitive package provenance, maintenance health, release history, known vulnerabilities and licence compatibility before adoption; retain a concise inventory of decisions.
- Keep game art, models, sounds, names and text original or appropriately licensed. Record asset provenance and licence terms before inclusion.
- Do not store credentials or secrets in client code, Vite-exposed environment variables, test assets or save data.

### 15.4 Client-controlled persistence

- Validate and bound save data at the boundary as described in section 10. LocalStorage is user-controlled, readable and modifiable by the player, and may be unavailable or quota-limited. It provides no confidentiality or tamper resistance.

Worf independently reviews the dependency/build approach, production/test separation, save migration and any new input or asset-loading surfaces before implementation is approved.

## 16. Decisions and questions requiring confirmation

The following are recommendations or unresolved gameplay choices, not silently approved requirements:

1. Adopt Three.js and Vite as the rendering/build stack.
2. Confirm the proposed keyboard and mouse bindings and pointer-lock behaviour.
3. Station-only save checkpoints are selected for the initial station/flight integration; mid-flight resume is deferred.
4. Fuel consumption, capacity upgrades and jump-range mechanics are deferred from this integration. Retain existing travel/economy rules without inventing new fuel costs. Set actual system coordinates and jump-arrival bounds.
5. Set flight tuning values: thrust, speed, rotational response and flight-assist strength.
6. Set docking corridor dimensions, station rotation speed, alignment tolerances and recovery behaviour.
7. Set scanner accuracy levels and upgrade effects.
8. Set NPC spawn rates, traffic limits and initial behaviour.
9. Set minimum browser/device baseline and performance acceptance target.
10. Decide when combat enters the implementation sequence relative to the first user flight test.

## 17. Approval boundary

This technical design was approved by the user on 19 December 2026 and authorises implementation on the existing feature branch. It does not authorise merging or deployment.

Worf's latest independent review identified four required revisions: remove the cockpit viewpoint contradiction; define authoritative application/session state and legal transitions; specify safe open-space hyperspace arrival near the destination station; and resolve save/resume scope. These revisions are addressed in sections 1, 3.1, 5, 6.2, 6.2.1, 10, 13 and 16.

The approved player journey is: station interface only while docked; Launch enters full-screen flight in the current system; the player can fly freely; pressing J initiates a jump to the planned destination; arrival is in open space near the destination station; the player must manually dock to regain station services. Fuel consumption and jump-range upgrades are deferred from this integration, and existing travel/economy rules are retained.

Implementation is proceeding against this approved design. Worf independently reviews the implementation and CI must pass before user testing. Merge and deployment remain subject to separate explicit user approval.
