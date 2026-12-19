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
    else if (pathname === "/space-trading-game/test/") file = safeFile("dist-test", "test/index.html");
    else if (pathname.startsWith("/space-trading-game/test/assets/")) file = safeFile("dist-test", pathname.slice("/space-trading-game/test/".length));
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
    assert.equal(await page.locator("#flight-panel").isHidden(), true, "Flight view must be hidden while docked");
    assert.equal(await page.locator("#game-grid").isVisible(), true, "Station services must be visible while docked");
    assert.equal(await page.locator("#travel-button").textContent(), "LAUNCH");
    await page.locator("#travel-button").click();
    const canvas = page.locator("#flight-view canvas");
    await canvas.waitFor({ state: "visible" });
    await page.waitForFunction(() => !document.querySelector("#flight-panel")?.hidden);
    assert.equal(await page.locator("#game-grid").isHidden(), true, "Station services must be hidden in flight");
    assert.equal(await page.locator("#travel-button").isDisabled(), true);
    assert.equal(await page.locator("#market-list button").first().isDisabled(), true);
    assert.equal(await canvas.getAttribute("aria-label"), "First-person space flight view");
    assert.equal(await page.locator(".flight-fullscreen-button").count(), 1);
    assert.equal(await page.locator(".docking-panel").count(), 1);
    assert.match(await page.locator("#dock-status").textContent(), /RECTANGULAR DOCKING PORT/);
    assert.equal(await page.locator("#scanner-contact-name").textContent(), "GREENHAVEN STATION");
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
    }
    assert.deepEqual(externalRequests, [], `${path}: page made cross-origin requests`);
    assert.deepEqual(errors, [], `${path}: browser errors or CSP violations were reported`);
    await page.close();
  }
  await openAndCheck("/space-trading-game/", false);
  await openAndCheck("/space-trading-game/test/", true);
  console.log("Browser smoke tests passed: station-only startup, launch, flight, hyperspace arrival, service gating, WebGL, CSP and test-only camera separation.");
} finally {
  if (browser) await browser.close();
  await new Promise(resolveClose => server.close(resolveClose));
}
