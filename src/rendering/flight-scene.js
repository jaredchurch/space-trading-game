import * as THREE from "three";

export function createFlightScene(container) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x030912);
  scene.fog = new THREE.FogExp2(0x030912, 0.000025);

  const camera = new THREE.PerspectiveCamera(72, 1, 0.1, 30000);
  camera.position.set(0, 0.15, 0);
  let activeCamera = camera;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.setAttribute("aria-label", "Cockpit flight view");
  renderer.domElement.tabIndex = 0;
  container.replaceChildren(renderer.domElement);

  scene.add(new THREE.HemisphereLight(0x9eb9d8, 0x101521, 1.6));
  const sunLight = new THREE.PointLight(0xffe0b0, 1800, 0, 2);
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

  // A simple original cockpit frame gives the player a fixed first-person
  // reference without obscuring the central flight view.
  const cockpit = new THREE.Group();
  const frameMaterial = new THREE.MeshStandardMaterial({ color: 0x182a35, metalness: 0.7, roughness: 0.42 });
  const barGeometry = new THREE.BoxGeometry(0.12, 0.12, 2.4);
  for (const x of [-1.1, 1.1]) {
    const bar = new THREE.Mesh(barGeometry, frameMaterial);
    bar.position.set(x, -0.55, -1.2);
    cockpit.add(bar);
  }
  const dash = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.34, 0.7), frameMaterial);
  dash.position.set(0, -0.9, -1.1);
  cockpit.add(dash);
  camera.add(cockpit);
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
    scene, camera, renderer,
    setActiveCamera(nextCamera) { activeCamera = nextCamera; },
    render() { renderer.render(scene, activeCamera); },
    dispose() { observer.disconnect(); renderer.dispose(); container.replaceChildren(); }
  };
}
