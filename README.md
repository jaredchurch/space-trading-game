# Starfarer — first playable prototype

An original, browser-based space-trading game prototype. The first MVP deliberately focuses on one short trading loop between two systems.

## Play locally

Serve this directory with any static web server (ES modules require HTTP rather than opening the HTML file directly). For example:

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000.

## First flight

- Start at Greenhaven with 500 credits and an empty ten-unit cargo hold.
- Buy food supplies in Greenhaven.
- Travel to Ironfall and sell the food.
- Buy machinery in Ironfall.
- Return to Greenhaven and sell the machinery.
- Progress is automatically saved in this browser. Use **New Game** to reset.

Travel is destination-based and takes a short moment. A simple non-combat incident may occur during a journey. The prototype uses fixed example prices and local browser storage.

## Test mode

After deployment, the test build is available at `/test/`. It asks for the shared test access code `STARFARER-TEST`. This is a casual access prompt only: the code is included in public client-side JavaScript and can be discovered or bypassed. It is not authentication and must not protect confidential information. The game code is loaded only after the prompt accepts the code. Test-mode saves use a separate browser-storage key from the normal game, so testing will not overwrite a normal save.

## Development

- No runtime dependencies.
- Gameplay rules are in `game-core.js`.
- Browser interface is in `game.js` and `styles.css`.
- Run automated gameplay tests with `npm test` (Node.js 22 or later).

## Security notes and limitations

The Content Security Policy is delivered using a `meta` element. Browsers do not enforce every CSP directive from a meta policy; in particular, `frame-ancestors` cannot be enforced this way. The static prototype therefore does not claim complete clickjacking protection. Stronger response-header controls require a hosting layer that can set HTTP headers.

Do not enter personal, confidential or otherwise sensitive information into this public prototype.

## Scope

This is a small MVP, not a complete game. Combat, manual piloting, additional systems, missions, multiplayer and cloud saves are deliberately out of scope. All game content and code are original.
