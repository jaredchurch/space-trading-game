import * as THREE from "three";

export function createChaseCamera(scene, cockpitCamera) {
  const camera = new THREE.PerspectiveCamera(70, cockpitCamera.aspect, 0.1, 30000);
  const offset = new THREE.Vector3(0, 4.5, 15);
  const lookOffset = new THREE.Vector3(0, 0, -12);
  let enabled = false;
  return {
    camera,
    setEnabled(value) { enabled = Boolean(value); },
    update(position, orientation) {
      if (!enabled) return;
      const desired = offset.clone().applyQuaternion(orientation).add(position);
      camera.position.lerp(desired, 0.12);
      camera.quaternion.slerp(cockpitCamera.quaternion, 0.12);
      camera.lookAt(lookOffset.clone().applyQuaternion(orientation).add(position));
      // Keep the production camera untouched; the test tool swaps the active
      // camera only in the test build.
      scene.userData.testCamera = camera;
    }
  };
}
