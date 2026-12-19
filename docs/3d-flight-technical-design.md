# Starfarer — 3D Flight Technical Design

**Status:** Draft for independent review  
**Owner:** Bunsen Honeydew  
**Date:** 19 December 2026  
**Scope:** Technical design only. No gameplay implementation is included in this change.

## 1. Purpose and design goals

This document proposes a practical architecture for extending the existing static, browser-based Starfarer trading prototype into a 3D spaceflight game.

The design must:

- Preserve the existing trading, credits, cargo, system and save behaviour.
- Run as a single-player browser application and remain deployable to GitHub Pages without a game server.
- Provide full 3D flight inside a star system, with a cockpit as the normal player viewpoint.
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
- Supports cockpit and chase cameras, procedural geometry, lighting, starfields and spatial transforms.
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

Keep the existing Node.js 22 test environment. Pin dependency versions and commit the lockfile. Review the resulting dependency tree and licences before adopting additional packages.

## 3. High-level architecture

Use a layered client-side architecture:

| Layer | Responsibility |
|---|---|
| Application shell | Boot, mode selection, lifecycle, error handling and save coordination |
| Presentation | Three.js renderer, scene composition, cameras, cockpit visuals and HUD |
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
    cockpit.js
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

The cockpit is the primary and only normal player-facing viewpoint in the initial flight release.

Implement the cockpit as a first-person camera with original procedural or authored cockpit geometry. Keep critical instruments as HTML/CSS HUD elements or a dedicated overlay rather than baking all text into the 3D scene. This improves readability, accessibility and resolution scaling.

### 5.2 Test mode

An external chase camera is permitted in test mode only for development and flight testing.

- Camera mode selection must be controlled by the build/mode configuration, not a client-side secret.
- Production output must not include the chase-camera control or test camera options.
- The chase camera follows the ship with smoothing and collision-aware positioning.
- The cockpit remains the default even in test mode.

Do not rely on a shared key or hidden UI as a security boundary. The current test site is public client-side code; test-only functionality must contain no secrets or production data.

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
- Fuel is consumed only when a jump is executed.
- Fuel capacity upgrades increase maximum reachable jump distance.
- Fuel is replenished at stations.
- On arrival, choose a random safe position within the destination system's configured arrival region.
- Reject candidate positions that intersect planets, stations or defined hazards; use bounded retries and a deterministic safe fallback.
- The station need not be visible immediately after arrival.

The jump-distance/fuel-consumption formula and the actual system coordinates remain balance data to be set during implementation and playtesting. Keep them in data/configuration, not renderer code.

### 6.3 Scanner and station locator

The scanner queries the system's object registry rather than relying on rendered visibility or draw distance. It therefore detects registered objects throughout the system.

- Basic scanner reports a general bearing/direction to the station.
- Scanner upgrades improve bearing/position accuracy and identification detail.
- Scanner results are presented on the cockpit HUD and radar.
- The scanner must not reveal details beyond the current equipment's information level.
- Scanner accuracy is a gameplay parameter, not a rendering parameter.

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

Keep the cockpit HUD readable and stable:

- Speed and direction.
- Station locator and distance.
- Flight direction / targeting reticle.
- Radar for nearby objects.
- Fuel and ship status.
- Weapon acquisition, tracking and aiming indicators when weapons are implemented.

Use semantic HTML for text and controls wherever possible. Avoid rendering essential information solely as low-resolution canvas text. Provide clear status feedback for docking alignment, scanner detection, fuel/range limits and hyperspace transitions.

## 10. Persistence and compatibility

The current MVP uses a small localStorage save object. Preserve its gameplay fields and add a versioned schema rather than replacing save behaviour wholesale.

Proposed save structure:

- schema version
- credits and cargo
- current system
- ship equipment and upgrade state
- fuel and fuel capacity
- ship position, velocity and orientation where resuming in-flight is supported
- player/session progression and activity log as appropriate

Migration requirements:

- Recognise the existing unversioned MVP save.
- Migrate credits, cargo, location and trip count without loss.
- Initialise new ship/flight fields to safe defaults.
- Reject malformed, oversized or impossible values and recover safely.
- Keep production and test save namespaces separate.
- Never trust saved values as authority for security-sensitive or real-money transactions; there are no such server-side transactions in this static single-player design.

For the first flight increment, saving at a station is the simplest safe checkpoint. Whether mid-flight resume is required should be decided before it is implemented.

## 11. Test and production build separation

Continue using separate production and test URL paths, but make the distinction at build time:

- Production build contains cockpit camera and player-facing features only.
- Test build may include chase camera, debug overlays, controlled spawning and reset tools.
- CI verifies that test-only modules and labels are absent from the production output.
- Both outputs remain static and same-origin.
- The shared test key remains a casual deterrent only; it is not authentication.

Do not use environment variables or bundled client configuration as a place for secrets.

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
| A. 3D foundation | Static scene, ship, cockpit camera, keyboard/mouse flight and flight-assist toggle | Can fly, rotate and retain inertia; simulation remains stable across frame rates |
| B. System navigation | Data-driven Greenhaven/Ironfall scenes, galaxy map, fuel/range checks, hyperspace and safe random arrival | Valid jumps consume fuel; invalid jumps do not; arrivals avoid exclusion volumes |
| C. Station and docking | Station, rotating port, scanner locator, manual docking and docking computer upgrade | Scanner finds station; manual docking succeeds; invalid approaches recover; computer docks through same control path |
| D. HUD and traffic | Required cockpit instruments and basic trader/security/pirate traffic | HUD values match simulation; NPCs spawn/recycle without distant simulation |
| E. Combat | Weapon mount types/orientations, manual fire and targeting assistance | Player input is required to fire; gimbals respect limits; targeting never auto-fires |
| F. Trading integration | Station trading/services, fuel purchase, upgrade purchase and save migration | Existing trading loop remains functional; existing saves migrate; test and production saves stay separate |

Build and validate each increment in test mode. Do not merge a major gameplay increment until automated checks and Worf's independent security review are complete.

## 14. Testing strategy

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

Use browser automation for critical user journeys once the new renderer is introduced. Verify startup, input capture/release, cockpit view, docking, save/resume and graceful WebGL failure. Keep tests deterministic by injecting random sources and controlling simulation time.

## 15. Security and licence considerations

- Bundle dependencies locally; no runtime CDN or remote executable assets.
- Keep the existing same-origin CSP restrictive and update it only for verified build output needs.
- Do not treat the test key or test path as a security boundary.
- Do not store credentials or secrets in client code or save data.
- Validate save data at the boundary and bound user-controlled values.
- Keep all game art, models, sounds, names and text original or appropriately licensed.
- Record third-party package and asset provenance, including licence and version.
- Worf should independently review the dependency/build approach, production/test separation, save migration and any new input or asset-loading surfaces before implementation is approved.

## 16. Decisions and questions requiring confirmation

The following are recommendations or unresolved gameplay choices, not silently approved requirements:

1. Adopt Three.js and Vite as the rendering/build stack.
2. Confirm the proposed keyboard and mouse bindings and pointer-lock behaviour.
3. Confirm whether save/resume is station-only for the first flight increment or must support mid-flight state.
4. Set actual system coordinates, jump distances, fuel capacity and consumption formula.
5. Set flight tuning values: thrust, speed, rotational response and flight-assist strength.
6. Set docking corridor dimensions, station rotation speed, alignment tolerances and recovery behaviour.
7. Set scanner accuracy levels and upgrade effects.
8. Set NPC spawn rates, traffic limits and initial behaviour.
9. Set minimum browser/device baseline and performance acceptance target.
10. Decide when combat enters the implementation sequence relative to the first user flight test.

## 17. Approval boundary

This document is a technical proposal for review. It does not authorise implementation, merging or deployment of the 3D flight work.

Next gate: Worf independently reviews the design for security and architectural risk. Bunsen then addresses review findings and returns the revised design for the user's approval before implementation begins.
