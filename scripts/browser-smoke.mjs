import assert from "node:assert/strict";
import http from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { chromium } from "playwright";

const root = process.cwd();
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
function safeFile(directory, relative) {
  const base = resolve(root, directory);
  const file = resolve(base, relative);
  if (file !== base && !file.startsWith(base + sep)) throw new Error("Invalid asset path");
  return file;
}
const server = http.createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, "http://localhost").pathname;
    if (pathname === "/favicon.ico") return response.writeHead(204).end();
    let file;
    if (pathname === "/space-trading-game/") file = safeFile("dist", "index.html");
    else if (pathname === "/office-suite-test/space-trading-game/test/") file = safeFile("dist-test", "test/index.html");
    else if (pathname.startsWith("/office-suite-test/space-trading-game/test/assets/")) file = safeFile("dist-test", pathname.slice("/office-suite-test/space-trading-game/test/".length));
    else if (pathname === "/office-suite-test/space-trading-game/styles.css") file = safeFile("dist-test", "styles.css");
    else if (pathname.startsWith("/space-trading-game/assets/")) file = safeFile("dist", pathname.slice("/space-trading-game/".length));
    else return response.writeHead(404).end("Not found");
    const data = await readFile(file);
    response.writeHead(200, { "content-type": mime[file.slice(file.lastIndexOf("."))] ?? "application/octet-stream" });
    response.end(data);
  } catch { response.writeHead(404).end("Not found"); }
});
await new Promise(resolveListen => server.listen(0, "127.0.0.1", resolveListen));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({ headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"] });
  async function openAndCheck(path, isTest) {
    const page = await browser.newPage();
    const errors = [], externalRequests = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    page.on("request", request => { if (new URL(request.url()).origin !== origin) externalRequests.push(request.url()); });
    page.on("response", response => { if (response.status() >= 400) errors.push(`HTTP ${response.status()}: ${response.url()}`); });
    await page.goto(origin + path, { waitUntil: "networkidle" });
    assert.equal(await page.locator("#flight-view canvas").count(), 0, "Flight renderer must not start on station load");
    assert.equal(await page.locator("#app-root").count(), 1, "Application root must contain the whole interface");
    assert.equal(await page.locator("#app-root #game-grid").count(), 1, "Station controls must be inside the full-screen root");
    assert.equal(await page.locator("#app-root #fullscreen-toggle").count(), 1, "Full-screen control must be available while docked");
    if (isTest) assert.equal(await page.locator("#app-root .test-tuning-menu").count(), 1, "Test tuning must be inside the full-screen root");
    else assert.equal(await page.locator(".test-tuning-menu").count(), 0, "Production must not contain test tuning");
    assert.equal(await page.locator("#flight-panel").isHidden(), true, "Flight view must be hidden while docked");
    assert.equal(await page.locator("#game-grid").isVisible(), true, "Station services must be visible while docked");
    assert.equal(await page.locator("#travel-button").textContent(), "LAUNCH");
    assert.equal(await page.locator("#save-points").isVisible(), true, "Save-point history must be available while docked");
    await page.locator("#save-points").click();
    assert.equal(await page.locator("#save-points-dialog").evaluate(dialog => dialog.open), true, "Save-point history must open");
    assert.ok(await page.locator("#save-points-list .save-point-item").count() >= 1, "At least the current station checkpoint must be listed");
    await page.locator("#save-points-close").click();
    assert.equal(await page.locator("#save-points-dialog").evaluate(dialog => dialog.open), false, "Save-point history must close");
    await page.locator("#fullscreen-toggle").click();
    await page.waitForFunction(() => document.fullscreenElement === document.getElementById("app-root"), undefined, { timeout: 1200 }).catch(() => {});
    const fullscreenSupported = await page.evaluate(() => Boolean(document.fullscreenElement));
    if (fullscreenSupported) {
      assert.equal(await page.evaluate(() => document.fullscreenElement?.id), "app-root", "The application root, not just flight canvas, must enter full-screen");
      if (isTest) {
        assert.equal(await page.locator(".test-tuning-toggle").isVisible(), true, "Test tuning must remain visible in full-screen");
        await page.locator(".test-tuning-toggle").click();
        assert.equal(await page.locator(".test-tuning-controls").isVisible(), true, "Test tuning controls must remain interactive in full-screen");
        await page.locator(".test-tuning-toggle").click();
        assert.equal(await page.locator(".test-tuning-controls").isHidden(), true, "Test tuning panel must remain collapsible in full-screen");
      }
    }
    const creditsBefore = await page.locator("#credits").textContent();
    await page.locator("#market-list button").first().click();
    assert.notEqual(await page.locator("#credits").textContent(), creditsBefore, "Station trading action must work in full-screen or windowed mode");
    if (fullscreenSupported) {
      await page.keyboard.press("Escape");
      const escapeExited = await page.waitForFunction(() => document.fullscreenElement === null, undefined, { timeout: 1200 }).then(() => true).catch(() => false);
      if (!escapeExited) await page.locator("#fullscreen-toggle").click();
      await page.waitForFunction(() => document.fullscreenElement === null);
    }
    if (isTest) {
      const density = page.locator(".test-tuning-controls label").filter({ hasText: "NPC traffic density" }).locator("input[type=range]");
      await density.evaluate(input => {
        input.value = "100";
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const equipment = page.locator(".test-tuning-controls label").filter({ hasText: "Docking computer installed" }).locator("input[type=checkbox]");
      await equipment.evaluate(input => {
        input.checked = true;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
    }
    await page.locator("#travel-button").click();
    // Wait for either a completed launch or the app's explicit launch-failure
    // notification. If startup fails, include captured browser errors so CI
    // reports the actual renderer exception instead of a generic timeout.
    const launchState = await page.waitForFunction(() => {
      const panel = document.querySelector("#flight-panel");
      const toast = document.querySelector("#toast");
      if (panel && !panel.hidden) return { launched: true, message: toast?.textContent ?? "" };
      if (toast?.classList.contains("show") && /Flight could not start|renderer is unavailable/i.test(toast.textContent)) {
        return { launched: false, message: toast.textContent };
      }
      return false;
    }, undefined, { timeout: 8000 }).then(handle => handle.jsonValue()).catch(async error => ({
      launched: false,
      message: `Launch state timed out: ${error.message}`
    }));
    assert.equal(launchState.launched, true,
      `Flight launch failed: ${launchState.message}; browser errors: ${errors.join(" | ") || "none"}`);
    const canvas = page.locator("#flight-view canvas");
    await canvas.waitFor({ state: "visible", timeout: 5000 });
    await page.waitForFunction(() => document.fullscreenElement?.id === "app-root", undefined, { timeout: 1200 }).catch(() => {});
    const launchFullscreen = await page.evaluate(() => document.fullscreenElement?.id === "app-root");
    if (fullscreenSupported) {
      assert.equal(launchFullscreen, true, "Launching must retain application fullscreen mode");
      const launchViewport = await page.evaluate(() => {
        const view = document.getElementById("flight-view").getBoundingClientRect();
        return { width: view.width, height: view.height, innerWidth: window.innerWidth, innerHeight: window.innerHeight };
      });
      assert.ok(Math.abs(launchViewport.width - launchViewport.innerWidth) <= 2, "Launching must expand the flight viewport to the full display width");
      assert.ok(Math.abs(launchViewport.height - launchViewport.innerHeight) <= 2, "Launching must expand the flight viewport to the full display height");
    }
    assert.equal(await page.locator(".flight-speed-readout").isVisible(), true, "Speed must be visible in the flight HUD");
    assert.equal(await page.locator(".planet-proximity-alert").count(), 1, "Planet proximity alert must be present in the flight HUD");
    assert.equal(await page.locator(".planet-proximity-alert").isHidden(), true, "Planet proximity alert must remain hidden at safe range");
    assert.equal(await canvas.getAttribute("data-system-planet"), "Greenhaven", "The active system's planet must be registered for collision detection");
    assert.equal(await canvas.getAttribute("data-system-sun"), "Greenhaven", "The active system's primary star must be present in the flight scene");
    const visibleStarCount = Number(await canvas.getAttribute("data-visible-star-count"));
    assert.ok(visibleStarCount >= 2000 && visibleStarCount <= 2500, `Starfield density should be restrained, got ${visibleStarCount}`);
    assert.equal(await canvas.getAttribute("data-star-depth-mode"), "background-first", "Stars must render behind opaque scene objects");
    assert.ok(Number.isFinite(Number(await canvas.getAttribute("data-sun-distance"))), "The primary star must expose a measurable flight range");
    assert.ok(Number.isFinite(Number(await canvas.getAttribute("data-travel-speed"))), "Travel starfield must expose its current velocity update");
    assert.equal(await page.locator(".flight-speed-readout .velocity-chart-track").count(), 1, "Velocity must be displayed as a bar chart");
    assert.equal(await page.locator(".velocity-chart-zero").count(), 1, "Velocity chart must show a zero-speed centreline");
    await page.locator(".velocity-chart-fill[data-direction]").waitFor({ state: "attached" });
    assert.equal(await page.locator(".velocity-chart-fill").getAttribute("data-direction"), "stationary");
    assert.equal(await page.locator(".flight-bottom-hud .scanner-panel").count(), 1, "Scanner must sit in the bottom HUD");
    assert.equal(await page.locator(".flight-bottom-hud .combat-hud").count(), 1, "Ship systems must sit in the bottom HUD");
    const scannerScope = await page.locator(".flight-bottom-hud .radar-scope").boundingBox();
    assert.ok(scannerScope.width >= 560 && scannerScope.width / scannerScope.height >= 3.5,
      `Scanner must be centred and approximately double the previous width: ${JSON.stringify(scannerScope)}`);
    const bottomHud = await page.locator(".flight-bottom-hud").boundingBox();
    const scannerPanel = await page.locator(".flight-bottom-hud .scanner-panel").boundingBox();
    assert.ok(Math.abs((scannerPanel.x + scannerPanel.width / 2) - (bottomHud.x + bottomHud.width / 2)) <= 4,
      "Scanner must be horizontally centred in the flight HUD");
    const shipSystems = await page.locator(".flight-bottom-hud .combat-hud").boundingBox();
    assert.ok(bottomHud.x + bottomHud.width - (shipSystems.x + shipSystems.width) <= 20,
      "Ship systems must align to the right edge of the flight HUD");
    const controlBar = await page.locator("#flight-view .flight-controls").boundingBox();
    assert.ok(bottomHud.y + bottomHud.height <= controlBar.y + 2, "Scanner and ship systems must sit immediately above the bottom controls");
    await page.waitForFunction(() => Number.isFinite(Number(document.querySelector(".station-direction")?.dataset.bearing)));
    const launchBearing = Number(await page.locator(".station-direction").getAttribute("data-bearing"));
    assert.ok(Math.abs(launchBearing) > 160, `Ship must launch facing away from the station; station bearing was ${launchBearing}°`);
    assert.equal(await page.locator(".combat-hud").count(), 1, "Combat HUD must be present in flight");
    const heatValue = page.locator('.combat-meter[data-meter="weapon heat"] strong');
    const fireControl = page.locator(".flight-fire-button");
    assert.equal(await fireControl.isVisible(), true, "A prominent on-screen fire control must be visible");
    const fireBox = await fireControl.boundingBox();
    await page.mouse.move(fireBox.x + fireBox.width / 2, fireBox.y + fireBox.height / 2);
    const fireHitTarget = await page.evaluate(({ x, y }) => {
      const target = document.elementFromPoint(x, y);
      return { tag: target?.tagName, id: target?.id, className: String(target?.className ?? ""), pointerEvents: target ? getComputedStyle(target).pointerEvents : "none" };
    }, { x: fireBox.x + fireBox.width / 2, y: fireBox.y + fireBox.height / 2 });
    assert.ok(fireHitTarget.className.includes("flight-fire-button"), `Fire button is obscured at its centre: ${JSON.stringify({ fireBox, viewport: await page.evaluate(() => ({ width: innerWidth, height: innerHeight })), fireHitTarget })}`);
    await page.mouse.down();
    await page.waitForFunction(() => document.querySelector(".flight-fire-button")?.getAttribute("aria-pressed") === "true", undefined, { timeout: 1200 });
    await page.waitForFunction(() => document.querySelector('.combat-meter[data-meter="weapon heat"] strong')?.textContent !== "0%", undefined, { timeout: 1200 });
    assert.notEqual(await heatValue.textContent(), "0%", "Holding the on-screen fire control must fire the laser and generate weapon heat");
    await page.waitForFunction(() => document.querySelectorAll(".combat-hud-tracer").length > 0, undefined, { timeout: 1000 });
    assert.equal(await page.locator(".combat-hud-tracer i").count(), 1, "Each laser shot must use one centreline tracer that converges on the reticle");
    await page.waitForTimeout(350);
    assert.equal(await fireControl.getAttribute("aria-pressed"), "true", "Holding the fire control must engage weapons");
    assert.equal(await page.locator(".combat-hud").getAttribute("data-firing"), "true", "Combat HUD must clearly indicate active firing");
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector(".flight-fire-button")?.getAttribute("aria-pressed") === "false");
    if (isTest) {
      await page.waitForFunction(() => {
        const text = document.querySelector(".combat-contact-list")?.textContent ?? "";
        return text && !text.includes("NO CONTACTS") && document.querySelectorAll(".radar-npc-contact").length > 0;
      }, undefined, { timeout: 3000 });
    }
    assert.equal(await page.locator("#game-grid").isHidden(), true, "Station services must be hidden in flight");
    assert.equal(await page.locator("#travel-button").isDisabled(), true);
    assert.equal(await page.locator("#market-list button").first().isDisabled(), true);
    assert.equal(await canvas.getAttribute("aria-label"), "Space flight camera view");
    assert.equal(await page.locator(".flight-fullscreen-button").count(), 1);
    assert.equal(await page.locator(".radar-view-volume").count(), 1, "The scanner must show the selected camera's viewing volume");
    assert.ok(await page.locator(".radar-contact-wrap").count() > 0, "The scanner must plot registered space objects");
    const primaryStationContact = page.locator(".radar-primary-station");
    assert.equal(await primaryStationContact.count(), 1, "The primary station must have its own unmistakable scanner marker");
    assert.equal(await primaryStationContact.getAttribute("data-primary"), "true");
    assert.match(await primaryStationContact.getAttribute("title"), /GREENHAVEN STATION/);
    assert.ok(["above", "below", "level"].includes(await page.locator(".radar-contact-wrap").first().getAttribute("data-altitude")),
      "Every scanner contact must expose its altitude classification");
    const cameraButtons = page.locator(".flight-camera-select");
    assert.equal(await cameraButtons.count(), 4, "All four camera directions must be available in flight");
    await page.getByRole("button", { name: "Backward view" }).click();
    assert.equal(await page.locator('.flight-camera-select[data-view="backward"]').getAttribute("aria-pressed"), "true");
    await page.waitForFunction(() => document.querySelector(".radar-view-volume")?.dataset.view === "backward");
    await page.getByRole("button", { name: "Forward view" }).click();
    await page.waitForFunction(() => document.querySelector(".radar-view-volume")?.dataset.view === "forward");
    await page.keyboard.down("f");
    await page.waitForFunction(() => /LASER (HIT|MISS)/.test(document.querySelector(".combat-shot-result")?.textContent ?? ""), undefined, { timeout: 1200 });
    await page.keyboard.up("f");
    await page.keyboard.press("3");
    assert.equal(await page.locator('.flight-camera-select[data-view="left"]').getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator(".flight-view .flight-controls").count(), 1, "All flight controls must be inside the flight viewport");
    await page.locator(".flight-fullscreen-button").click();
    await page.waitForFunction(() => document.fullscreenElement?.id === "flight-view", undefined, { timeout: 1200 }).catch(() => {});
    const flightFullscreenActive = await page.evaluate(() => document.fullscreenElement?.id === "flight-view");
    if (flightFullscreenActive) {
      const viewport = await page.evaluate(() => {
        const view = document.getElementById("flight-view").getBoundingClientRect();
        const controls = document.querySelector("#flight-view .flight-controls").getBoundingClientRect();
        return { width: view.width, height: view.height, innerWidth: window.innerWidth, innerHeight: window.innerHeight, controlsBottom: controls.bottom, controlsHeight: controls.height };
      });
      assert.ok(Math.abs(viewport.width - viewport.innerWidth) <= 2, "Flight viewport must fill the display width");
      assert.ok(Math.abs(viewport.height - viewport.innerHeight) <= 2, "Flight viewport must fill the display height");
      assert.ok(viewport.controlsBottom >= viewport.innerHeight - 2, "Flight controls must be anchored to the bottom edge");
      assert.ok(viewport.controlsHeight > 0, "Bottom control bar must remain visible in fullscreen");
      await page.locator(".flight-fullscreen-button").click();
      await page.waitForFunction(() => document.fullscreenElement === null);
      await page.locator(".flight-fullscreen-button").click();
      await page.waitForFunction(() => document.fullscreenElement?.id === "flight-view");
      await page.locator(".flight-fullscreen-button").click();
      await page.waitForFunction(() => document.fullscreenElement === null);
    }
    assert.equal(await page.locator("#game-grid").isHidden(), true, "Full-screen changes must not alter flight mode");
    assert.equal(await page.locator(".docking-panel").count(), 1);
    assert.equal(await page.locator(".docking-panel").isVisible(), true, "Docking guidance should be visible near the station");
    assert.match(await page.locator("#dock-status").textContent(), /PORT/);
    assert.equal(await page.locator("#scanner-contact-name").textContent(), "GREENHAVEN STATION");
    if (isTest) {
      await page.keyboard.down("Shift");
      await page.keyboard.down("w");
      await page.waitForTimeout(7000);
      await page.keyboard.up("w");
      await page.keyboard.up("Shift");
      await page.waitForFunction(() => document.querySelector(".docking-panel")?.hidden === true, undefined, { timeout: 2500 });
      assert.equal(await page.locator(".station-direction").isVisible(), true, "Station direction remains available beyond docking-guidance range");
      assert.equal(await canvas.isVisible(), true, "Flying beyond docking-guidance range must not stop flight");
    }
    assert.equal(await page.locator(".flight-destination").textContent(), "PLANNED JUMP: IRONFALL");
    if (isTest) {
      const cameraButton = page.locator("#flight-camera");
      await cameraButton.waitFor({ state: "visible" });
      await cameraButton.click();
      assert.equal(await cameraButton.textContent(), "FIRST-PERSON VIEW");
    } else {
      assert.equal(await page.locator("#flight-camera").count(), 0, "Production page contains test-only chase-camera control");
    }
    await page.keyboard.press("j");
    await page.waitForFunction(() => document.querySelector("#current-location")?.textContent === "Ironfall");
    assert.equal(await page.locator(".flight-destination").textContent(), "PLANNED JUMP: NONE");
    assert.equal(await page.locator("#scanner-contact-name").textContent(), "IRONFALL STATION",
      "Hyperspace arrival should register the destination station with the scanner");
    assert.equal(await canvas.getAttribute("data-system-sun"), "Ironfall", "Hyperspace arrival must switch to the destination system's sun");
    assert.equal(await page.locator("#game-grid").isHidden(), true, "Hyperspace arrival must remain in flight");
    assert.equal(await page.locator("#market-list button").first().isDisabled(), true, "Arrival must not grant station services");
    if (!isTest) {
      const assist = page.locator("#flight-assist");
      await page.keyboard.press("x");
      assert.equal(await assist.getAttribute("aria-pressed"), "false");
      await page.keyboard.press("x");
      assert.equal(await assist.getAttribute("aria-pressed"), "true");
      await page.keyboard.down("w");
      await page.waitForTimeout(700);
      await page.keyboard.up("w");
      const speedText = await page.locator("#flight-speed").textContent();
      const speed = Number(speedText.match(/VELOCITY\s+([0-9.]+)/)?.[1] ?? 0);
      assert.ok(speed > 0, `Thrust did not increase speed: ${speedText}`);
      assert.ok(Number(await canvas.getAttribute("data-travel-speed")) > 0, "Starfield must respond to non-zero ship velocity");
      const backgroundStarSize = Number(await canvas.getAttribute("data-background-star-size"));
      assert.ok(backgroundStarSize >= 8 && backgroundStarSize <= 20,
        "Background stars must remain small, restrained points");
      assert.equal(await canvas.getAttribute("data-travel-star-renderer"), "line-segments",
        "Travel stars must render as single continuous line segments, not doubled point endpoints");
      assert.ok(Number(await canvas.getAttribute("data-travel-star-max-streak")) >= 300,
        "Travel stars must form longer, more visible streaks under thrust");
      const speedBeforeCoast = Number((await page.locator("#flight-speed").textContent()).match(/VELOCITY\s+([0-9.]+)/)?.[1] ?? 0);
      await page.waitForTimeout(1200);
      const speedAfterCoast = Number((await page.locator("#flight-speed").textContent()).match(/VELOCITY\s+([0-9.]+)/)?.[1] ?? 0);
      assert.ok(Math.abs(speedAfterCoast - speedBeforeCoast) <= 0.1,
        `Velocity should remain constant with W/S released: ${speedBeforeCoast} -> ${speedAfterCoast}`);
      await page.keyboard.down("s");
      await page.waitForTimeout(2200);
      await page.keyboard.up("s");
      const reverseSpeedText = await page.locator("#flight-speed").textContent();
      const reverseSpeed = Number(reverseSpeedText.match(/VELOCITY\s+([-+]?[0-9.]+)/)?.[1] ?? 0);
      assert.ok(reverseSpeed < 0, `Reverse travel must display negative velocity: ${reverseSpeedText}`);
    }
    assert.deepEqual(externalRequests, [], `${path}: page made cross-origin requests`);
    assert.deepEqual(errors, [], `${path}: browser errors or CSP violations were reported`);
    await page.close();
  }
  await openAndCheck("/space-trading-game/", false);
  await openAndCheck("/office-suite-test/space-trading-game/test/", true);
  console.log("Browser smoke tests passed: station-only startup, launch, flight, hyperspace arrival, service gating, WebGL, CSP and test-only camera separation.");
} finally {
  if (browser) await browser.close();
  await new Promise(resolveClose => server.close(resolveClose));
}
