// This is a casual access prompt, not authentication. The public code is visible in this file.
const TEST_ACCESS_CODE = "STARFARER-TEST";
const suppliedCode = window.prompt("Starfarer test mode. Enter the shared test access code:");
if (suppliedCode === TEST_ACCESS_CODE) {
  document.body.style.visibility = "visible";
  const game = document.createElement("script");
  game.type = "module";
  game.src = "../game.js";
  document.head.append(game);
} else {
  document.body.innerHTML = '<main style="font:16px system-ui;padding:3rem;color:#e8edf0;background:#101923;min-height:100vh"><h1>Test access not granted</h1><p>Reload this page and enter the shared test access code to continue.</p></main>';
  document.body.style.visibility = "visible";
}
