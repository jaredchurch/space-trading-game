import { criminalityBand } from "../simulation/criminality-model.js";
import { getSolarHeatWarningLevel } from "../simulation/solar-heat.js";

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function meter(parent, label) {
  const row = element("div", "combat-meter");
  row.dataset.meter = label.toLowerCase();
  const heading = element("div", "combat-meter-heading");
  const name = element("span", "", label);
  const value = element("strong", "", "100%");
  const track = element("div", "combat-meter-track");
  const fill = element("i", "combat-meter-fill");
  track.append(fill);
  heading.append(name, value);
  row.append(heading, track);
  parent.append(row);
  return { value, fill };
}

export function createCombatHud(host) {
  const panel = element("section", "combat-hud");
  panel.setAttribute("aria-label", "Combat status");
  const title = element("div", "combat-hud-title", "SHIP SYSTEMS");
  const solarAlert = element("div", "solar-heat-alert");
  solarAlert.hidden = true;
  solarAlert.setAttribute("role", "alert");
  solarAlert.setAttribute("aria-live", "assertive");
  const solarAlertTitle = element("strong", "", "");
  const solarAlertMessage = element("span", "", "");
  solarAlert.append(solarAlertTitle, solarAlertMessage);
  host.append(solarAlert);
  const shield = meter(panel, "SHIELDS");
  const hull = meter(panel, "HULL");
  const heat = meter(panel, "WEAPON HEAT");
  const temperature = meter(panel, "SHIP TEMPERATURE");
  const status = element("div", "combat-legal-status", "LAW ABIDING");
  status.dataset.band = "lawful";
  const target = element("div", "combat-target-readout", "NO TARGET");
  const contacts = element("div", "combat-contact-list", "SCANNER: NO CONTACTS");
  const shotResult = element("div", "combat-shot-result", "WEAPON STATUS · READY");
  shotResult.dataset.result = "ready";
  shotResult.setAttribute("aria-live", "polite");
  const hint = element("div", "combat-hud-hint", "F OR FIRE BUTTON · HOLD TO SHOOT");
  panel.prepend(title);
  panel.append(status, target, contacts, shotResult, hint);
  const tracerLayer = element("div", "combat-tracer-layer");
  tracerLayer.setAttribute("aria-hidden", "true");
  const bottomHud = host.querySelector(".flight-bottom-hud");
  (bottomHud || host).append(panel);
  host.append(tracerLayer);

  return {
    tracer(colour = "#8ce8ff") {
      while (tracerLayer.children.length >= 8) tracerLayer.firstElementChild?.remove();
      const shot = element("div", "combat-hud-tracer");
      shot.style.setProperty("--tracer-colour", colour);
      shot.append(element("i", "combat-hud-tracer-left"), element("i", "combat-hud-tracer-right"));
      shot.addEventListener("animationend", () => shot.remove(), { once: true });
      tracerLayer.append(shot);
    },
    shotResult(hit) {
      shotResult.dataset.result = hit ? "hit" : "miss";
      shotResult.textContent = hit ? "LASER HIT" : "LASER MISS";
    },
    update(defence, weapon, criminality, actors, acquiredTarget, firing = false, shipTemperature = 0) {
      panel.dataset.firing = String(firing);
      hint.textContent = firing ? "WEAPONS FIRING · RELEASE TO STOP" : "F OR FIRE BUTTON · HOLD TO SHOOT";
      const setMeter = (meterState, value, maximum) => {
        const percent = maximum > 0 ? Math.max(0, Math.min(100, value / maximum * 100)) : 0;
        meterState.value.textContent = `${Math.round(percent)}%`;
        meterState.fill.style.width = `${percent}%`;
      };
      setMeter(shield, defence.shield, defence.maxShield);
      setMeter(hull, defence.hull, defence.maxHull);
      setMeter(heat, weapon.heat, weapon.maxHeat);
      heat.fill.dataset.overheated = String(weapon.overheated);
      setMeter(temperature, shipTemperature, 100);
      temperature.fill.dataset.overheated = String(shipTemperature >= 70);
      temperature.value.textContent = `${Math.round(shipTemperature)}%`;
      temperature.value.dataset.overheated = String(shipTemperature >= 70);
      const solarLevel = getSolarHeatWarningLevel(shipTemperature);
      panel.dataset.solarWarning = String(solarLevel !== "normal");
      panel.dataset.solarLevel = solarLevel;
      solarAlert.hidden = solarLevel === "normal";
      solarAlert.dataset.level = solarLevel;
      if (solarLevel === "warning") {
        solarAlertTitle.textContent = "SOLAR HEAT WARNING";
        solarAlertMessage.textContent = "Temperature rising — turn away from the star.";
      } else if (solarLevel === "danger") {
        solarAlertTitle.textContent = "SOLAR HEAT DANGER";
        solarAlertMessage.textContent = "PULL AWAY NOW — continued exposure will destroy the ship.";
      } else if (solarLevel === "critical") {
        solarAlertTitle.textContent = "CRITICAL OVERHEAT";
        solarAlertMessage.textContent = "ESCAPE THE STAR'S GRAVITY WELL NOW.";
      } else {
        solarAlertTitle.textContent = "";
        solarAlertMessage.textContent = "";
      }
      const band = criminalityBand(criminality.value);
      status.dataset.band = band;
      status.textContent = band.replaceAll("-", " ").toUpperCase();
      target.textContent = acquiredTarget
        ? `TARGET · ${acquiredTarget.actor.kind === "asteroid" ? "ASTEROID" : acquiredTarget.actor.playerDetection === "identified" || acquiredTarget.actor.playerDetection === "classified" ? acquiredTarget.actor.mining ? "MINING CARGO" : acquiredTarget.actor.role.toUpperCase() : "UNKNOWN CONTACT"} · ${Math.round(acquiredTarget.distance)} u`
        : "NO TARGET";
      const visible = actors.filter(actor => actor.kind === "npc" && actor.playerDetection !== "unknown");
      contacts.textContent = visible.length
        ? `CONTACTS · ${visible.slice(0, 5).map(actor => actor.playerDetection === "detected" ? "UNKNOWN CONTACT" : `${actor.mining ? "MINING CARGO" : actor.role.toUpperCase()} ${actor.playerDetection.toUpperCase()}`).join(" · ")}`
        : "SCANNER: NO CONTACTS";
    },
    dispose() { panel.remove(); solarAlert.remove(); tracerLayer.replaceChildren(); tracerLayer.remove(); }
  };
}
