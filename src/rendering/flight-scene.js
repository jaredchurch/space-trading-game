import * as THREE from "three";
import { SYSTEM_OBJECTS } from "../navigation/system-world.js";

function createFreighter() {
  const ship = new THREE.Group();
  const hull = new THREE.MeshStandardMaterial({
    color: 0xc9dce7, metalness: 0.62, roughness: 0.34,
    emissive: 0x18384c, emissiveIntensity: 0.55
  });
  const dark = new THREE.MeshStandardMaterial({
    color: 0x425968, metalness: 0.72, roughness: 0.38,
    emissive: 0x102331, emissiveIntensity: 0.35
  });
  const engine = new THREE.MeshStandardMaterial({
    color: 0x6fdcff, emissive: 0x28bfff, emissiveIntensity: 3.2,
    metalness: 0.1, roughness: 0.25
  });

  // The freighter points along local -Z, the ship's forward flight axis.
  const body = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 4.2, 17, 8), hull);
  body.rotation.x = Math.PI / 2;
  body.position.z = 1;
  ship.add(body);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(3.1, 9, 8), hull);
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = -11;
  ship.add(nose);

  const wingGeometry = new THREE.BoxGeometry(23, 0.75, 5.2);
  const wings = new THREE.Mesh(wingGeometry, dark);
  wings.position.set(0, -0.25, 3.8);
  ship.add(wings);

  const tail = new THREE.Mesh(new THREE.BoxGeometry(7, 0.7, 4), hull);
  tail.position.set(0, 2.2, 7);
  ship.add(tail);

  for (const x of [-2.1, 2.1]) {
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.6, 6, 8), dark);
    pod.rotation.x = Math.PI / 2;
    pod.position.set(x, -0.15, 7);
    ship.add(pod);
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 8), engine);
    glow.position.set(x, -0.15, 10.2);
    ship.add(glow);
  }

  const bridge = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.5, 4), engine);
  bridge.position.set(0, 2.2, -1.5);
  ship.add(bridge);
  ship.traverse(object => {
    if (object.isMesh) {
      object.castShadow = false;
      object.frustumCulled = true;
    }
  });
  ship.name = "Player freighter";
  return ship;
}

function createStation(definition) {
  const station = new THREE.Group();
  const structure = new THREE.MeshStandardMaterial({
    color: 0xaebdca, metalness: 0.72, roughness: 0.42,
    emissive: 0x243d50, emissiveIntensity: 0.42
  });
  const lit = new THREE.MeshStandardMaterial({
    color: 0xffc978, emissive: 0xff8a35, emissiveIntensity: 2.2
  });
  const portLight = new THREE.MeshStandardMaterial({
    color: 0x75f0c0, emissive: 0x24ffad, emissiveIntensity: 3.4
  });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(170, 13, 12, 64), structure);
  station.add(ring);
  const innerRing = new THREE.Mesh(new THREE.TorusGeometry(92, 8, 10, 48), structure);
  station.add(innerRing);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(38, 38, 46, 16), structure);
  hub.rotation.x = Math.PI / 2;
  station.add(hub);
  for (let i = 0; i < 8; i += 1) {
    const angle = i * Math.PI / 4;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(105, 10, 10), structure);
    arm.position.set(Math.cos(angle) * 118, Math.sin(angle) * 118, 0);
    arm.rotation.z = angle;
    station.add(arm);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(7, 8, 8), lit);
    beacon.position.set(Math.cos(angle) * 170, Math.sin(angle) * 170, 0);
    station.add(beacon);
  }

  // Forward-facing docking gantry. Its aperture is a true rectangle, rolled
  // 45 degrees around the approach axis so the freighter must roll to fit.
  const gantry = new THREE.Mesh(new THREE.BoxGeometry(12, 48, 12), structure);
  gantry.position.set(0, 5, 210);
  station.add(gantry);
  const port = new THREE.Group();
  port.position.set(0, 70, 220);
  port.rotation.z = Math.PI / 4;
  const postGeometry = new THREE.BoxGeometry(8, 44, 10);
  for (const x of [-31, 31]) {
    const post = new THREE.Mesh(postGeometry, structure);
    post.position.x = x;
    port.add(post);
  }
  const lintelGeometry = new THREE.BoxGeometry(54, 8, 10);
  for (const y of [-26, 26]) {
    const lintel = new THREE.Mesh(lintelGeometry, structure);
    lintel.position.y = y;
    port.add(lintel);
  }
  const innerWidth = new THREE.Mesh(new THREE.BoxGeometry(2, 36, 2), portLight);
  innerWidth.position.set(-22, 0, 6);
  port.add(innerWidth);
  const innerWidthRight = innerWidth.clone();
  innerWidthRight.position.x = 22;
  port.add(innerWidthRight);
  const innerHeight = new THREE.Mesh(new THREE.BoxGeometry(44, 2, 2), portLight);
  innerHeight.position.set(0, -18, 6);
  port.add(innerHeight);
  const innerHeightTop = innerHeight.clone();
  innerHeightTop.position.y = 18;
  port.add(innerHeightTop);
  port.name = "Rectangular docking aperture";
  station.add(port);

  station.position.set(definition.position.x, definition.position.y, definition.position.z);
  station.name = definition.name;
  station.userData = { id: definition.id, type: definition.type, dockingPort: port };
  return station;
}

export function createFlightScene(container, systemId = "Greenhaven") {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x030912);
  scene.fog = new THREE.FogExp2(0x030912, 0.000025);

  const camera = new THREE.PerspectiveCamera(72, 1, 0.1, 30000);
  camera.position.set(0, 0.15, 0);
  let activeCamera = camera;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.setAttribute("aria-label", "First-person space flight view");
  renderer.domElement.tabIndex = 0;
  container.replaceChildren(renderer.domElement);

  scene.add(new THREE.HemisphereLight(0x9eb9d8, 0x101521, 2.0));
  const sunLight = new THREE.PointLight(0xffe0b0, 2400, 0, 2);
  sunLight.position.set(1200, 600, -4000);
  scene.add(sunLight);

  const stars = new THREE.BufferGeometry();
  const positions = new Float32Array(1800 * 3);
  let seed = 8675309;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 1800; i += 1) {
    const radius = 9000 + random() * 16000;
    const theta = random() * Math.PI * 2;
    const phi = Math.acos(2 * random() - 1);
    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.cos(phi);
    positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
  }
  stars.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  scene.add(new THREE.Points(stars, new THREE.PointsMaterial({ color: 0xd5e7ff, size: 9, sizeAttenuation: true })));

  const planet = new THREE.Mesh(
    new THREE.SphereGeometry(720, 48, 32),
    new THREE.MeshStandardMaterial({ color: 0x315e69, roughness: 0.92, metalness: 0.02 })
  );
  planet.position.set(2200, -650, -7600);
  scene.add(planet);

  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(190, 32, 24),
    new THREE.MeshStandardMaterial({ color: 0x9a8d78, roughness: 1 })
  );
  moon.position.set(3300, 150, -6900);
  scene.add(moon);

  const ship = createFreighter();
  scene.add(ship);
  let stationDefinition = SYSTEM_OBJECTS.find(object => object.systemId === systemId) ?? SYSTEM_OBJECTS[0];
  const station = createStation(stationDefinition);
  scene.add(station);

  // Clean first-person view: no cockpit geometry is attached to the camera.
  scene.add(camera);

  const resize = () => {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (activeCamera !== camera) {
      activeCamera.aspect = width / height;
      activeCamera.updateProjectionMatrix();
    }
    renderer.setSize(width, height, false);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  return {
    scene, camera, renderer, ship, station,
    setActiveCamera(nextCamera) { activeCamera = nextCamera; },
    setSystem(nextSystemId) {
      stationDefinition = SYSTEM_OBJECTS.find(object => object.systemId === nextSystemId) ?? SYSTEM_OBJECTS[0];
      station.position.set(stationDefinition.position.x, stationDefinition.position.y, stationDefinition.position.z);
      station.name = stationDefinition.name;
      station.userData = { id: stationDefinition.id, type: stationDefinition.type, dockingPort: station.userData.dockingPort };
    },
    render() { renderer.render(scene, activeCamera); },
    dispose() { observer.disconnect(); renderer.dispose(); container.replaceChildren(); }
  };
}
