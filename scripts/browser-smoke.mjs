import assert from "node:assert/strict";
import http from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { chromium } from "playwright";

const root = process.cwd();
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml"
};

function safeFile(directory, relative) {
  const base = resolve(root, directory);
  const file = resolve(base, relative);
  if (file !== base && !file.startsWith(base + sep)) throw new Error("Invalid asset path");
  return file;
}

const server = http.createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, "http://localhost").pathname;
    if (pathname === "/favicon.ico") {
      response.writeHead(204).end();
      return;
    }
    let file;
    if (pathname === "/space-trading-game/") {
      file = safeFile("dist", "index.html");
    } else if (pathname === "/space-trading-game/test/") {
      file = safeFile("dist-test", "test/index.html");
    } else if (pathname.startsWith("/space-trading-game/test/assets/")) {
      file = safeFile("dist-test", pathname.slice("/space-trading-game/test/".length));
    } else if (pathname.startsWith("/space-trading-game/assets/")) {
      file = safeFile("dist", pathname.slice("/space-trading-game/".length));
    } else {
      response.writeHead(404).end("Not found");
      return;
    }
    const content = await readFile(file);
    const extension = file.slice(file.lastIndexOf("."));
    response.writeHead(200, { "content-type": mime[extension] ?? "application/octet-stream" });
    response.end(content);
  } catch {
    response.writeHead(404).end("Not found");
  }
});

await new Promise(resolveListen => server.listen(0, "127.0.0.1", resolveListen));
const address = server.address();
const origin = `http://127.0.0.1:${address.port}`;
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
      "--enable-unsafe-swiftshader"
    ]
  });

  async function openAndCheck(path, isTest) {
    const page = await browser.newPage();
    const errors = [];
    const externalRequests = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("request", request => {
      if (new URL(request.url()).origin !== origin) externalRequests.push(request.url());
    });
    page.on("response", response => {
      if (response.status() >= 400) errors.push(`HTTP ${response.status()}: ${response.url()}`);
    });

    await page.goto(origin + path, { waitUntil: "networkidle" });
    const canvas = page.locator("#flight-view canvas");
    await canvas.waitFor({ state: "visible" });
    const webgl = await canvas.evaluate(element =>
      Boolean(element.getContext("webgl2") || element.getContext("webgl"))
    );
    assert.equal(webgl, true, `${path}: WebGL context did not initialise`);
    assert.ok(await canvas.evaluate(element => element.getBoundingClientRect().width > 0),
      `${path}: canvas has no visible width`);
    assert.equal(await page.locator("#scanner-contact-name").textContent(), "GREENHAVEN STATION");
    assert.equal(await page.locator(".flight-fullscreen-button").count(), 1,
      "Flight view should expose a full-screen control");
    assert.equal(await page.locator(".docking-panel").count(), 1,
      "Flight view should expose rectangular-port alignment guidance");
    assert.match(await page.locator("#dock-status").textContent(), /RECTANGULAR PORT/);
    await page.waitForFunction(() => document.querySelector("#flight-status")?.textContent === "IN FLIGHT");
    assert.equal(await page.locator("#travel-button").isDisabled(), true,
      "Hyperspace travel must be unavailable while undocked");
    assert.equal(await page.locator("#market-list button").first().isDisabled(), true,
      "Station trading must be unavailable while undocked");
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("starfarer:docking-state", {
      detail: { status: "docked" }
    })));
    assert.equal(await page.locator("#travel-button").isDisabled(), false,
      "Docking should restore station services");
    assert.equal(await page.locator("#market-list button").first().isDisabled(), false,
      "Docking should restore trading");
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("starfarer:docking-state", {
      detail: { status: "approach" }
    })));
    assert.equal(await page.locator("#travel-button").isDisabled(), true,
      "Undocking should lock station services again");
    assert.equal(await page.locator(".scanner-panel").evaluate(element => {
      const panel = element.getBoundingClientRect();
      const view = document.querySelector("#flight-view").getBoundingClientRect();
      return panel.left - view.left < 24 && view.bottom - panel.bottom < 24;
    }), true, "Scanner should be anchored to the lower-left of the flight view");
    assert.equal(await canvas.getAttribute("aria-label"), "First-person space flight view",
      "Normal flight view should be first-person and ship-free");
    assert.match(await page.locator("#scanner-bearing").textContent(), /BEARING 0° · RANGE 2,800 u/);
    assert.equal(await page.locator("#station-distance").textContent(), "2,800 u");
    assert.equal(await page.locator("#scanner-contact").evaluate(element => element.style.top), "13%",
      "A station directly ahead should appear at the top of the radar");

    const cameraButton = page.locator("#flight-camera");
    if (isTest) {
      await cameraButton.waitFor({ state: "visible" });
      await cameraButton.click();
      assert.equal(await cameraButton.textContent(), "FIRST-PERSON VIEW");
    } else {
      assert.equal(await cameraButton.count(), 0,
        "Production page contains the test-only chase-camera control");
    }

    if (!isTest) {
      const assist = page.locator("#flight-assist");
      assert.equal(await assist.getAttribute("aria-pressed"), "true");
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
      await page.waitForTimeout(150);
      const coastText = await page.locator("#flight-speed").textContent();
      const coastSpeed = Number(coastText.match(/VELOCITY\s+([0-9.]+)/)?.[1] ?? 0);
      assert.ok(coastSpeed > 0, "Forward inertia was lost immediately after releasing thrust");
    }

    assert.deepEqual(externalRequests, [], `${path}: page made cross-origin requests`);
    assert.deepEqual(errors, [], `${path}: browser errors or CSP violations were reported`);
    await page.close();
  }

  await openAndCheck("/space-trading-game/", false);
  await openAndCheck("/space-trading-game/test/", true);
  console.log("Browser smoke tests passed: WebGL, CSP, scanner/navigation HUD, same-origin assets, controls and test-only camera separation.");
} finally {
  if (browser) await browser.close();
  await new Promise(resolveClose => server.close(resolveClose));
}
