# Starfarer — browser space-trading game

Starfarer is a static, single-player browser game. The Greenhaven/Ironfall trading loop is integrated with manual 3D flight, hyperspace navigation and station docking.

## Run locally

Use Node.js 22 or later:

```sh
npm ci
npm test
npm run test:browser
npm run verify:licenses
npm run build
npm run build:test
npm run preview
```

The production build is written to `dist/`. The separate test build is written to `dist-test/` and serves the test entry point under `/test/`. Both are static files; no game server is required.

## Flight controls

- **W / S:** forward / reverse thrust
- **Shift:** boost thrust
- **Arrow keys:** pitch
- **A / D:** yaw
- **Q / E:** roll
- **X:** toggle flight assist
- **J:** jump to the planned destination while in flight
- **Click the flight view:** capture the pointer for mouse pitch/yaw; press Escape to release it

The normal view is a clean first-person space view with no visible ship or cockpit. Use the Full Screen control to expand the flight view to the browser screen; press Escape to leave full-screen mode. The freighter is visible only when the test-only chase camera is enabled. Flight uses a fixed 60 Hz simulation step and retains forward inertia after thrust is released. Flight assist counters lateral and vertical drift. In-system flight does not consume fuel.

## Existing trading loop and saves

The existing economy code and local browser save key are retained. The trading interface remains below the flight view. Production and test builds use separate save keys.

## Security and test-build boundary

The test build is public client-side code, not an authenticated private environment. Test-only camera code is built from a separate test entry point and is not imported by the production entry point. Do not put secrets, private assets or sensitive data in either build.

The CSP is delivered by a meta element. Meta-delivered CSP cannot enforce frame-ancestors, so this does not provide reliable clickjacking protection. Stronger response-header controls require a hosting layer that can set HTTP headers; GitHub Pages does not provide custom response headers for this project. The policy remains same-origin and has not been weakened for WebGL. The app uses bundled dependencies and does not load runtime scripts from a CDN.

## Current increment

The current increment integrates station and flight modes, first-person flight, manual docking, safe hyperspace arrival and station-only save checkpoints. NPC traffic, combat and fuel mechanics remain later increments.
