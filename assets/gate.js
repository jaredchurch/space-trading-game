// This is a casual access prompt, not authentication. The public code is visible in this file.
const TEST_ACCESS_CODE = "STARFARER-TEST";
const suppliedCode = window.prompt("Starfarer test mode. Enter the shared test access code:");
document.body.classList.remove("test-locked");
if (suppliedCode === TEST_ACCESS_CODE) {
  const game = document.createElement("script");
  game.type = "module";
  game.src = "../game.js";
  document.head.append(game);
} else {
  const denied = document.createElement("main");
  denied.className = "test-denied";
  const heading = document.createElement("h1");
  heading.textContent = "Test access not granted";
  const message = document.createElement("p");
  message.textContent = "Reload this page and enter the shared test access code to continue.";
  denied.append(heading, message);
  document.body.replaceChildren(denied);
}
