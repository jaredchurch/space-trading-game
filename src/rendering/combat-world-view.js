import * as THREE from "three";

const ROLE_COLOURS = Object.freeze({ cargo: 0x79c9a5, police: 0x7db7ff, pirate: 0xe87969 });

export function createCombatWorldView(scene) {
  const meshes = new Map();
  const stationMeshes = new Map();
  const effects = [];
  const maxEffects = 64;
  const retainEffect = effect => {
    if (effects.length >= maxEffects) {
      const oldest = effects.shift();
      scene.remove(oldest.object);
      oldest.geometry.dispose();
      oldest.material.dispose();
    }
    effects.push(effect);
  };
  const geometries = {
    asteroid: new THREE.IcosahedronGeometry(1, 0),
    npc: new THREE.ConeGeometry(1, 2.8, 6),
    npcEngine: new THREE.CylinderGeometry(0.08, 0.24, 1.5, 6)
  };
  geometries.npc.rotateX(-Math.PI / 2);
  geometries.npcEngine.rotateX(Math.PI / 2);
  const npcEngineMaterial = new THREE.MeshBasicMaterial({ color: 0x65dcff, transparent: true, opacity: 0.9 });

  function makeActorMesh(actor) {
    if (actor.kind === "asteroid") {
      const material = new THREE.MeshStandardMaterial({ color: 0x8b929a, roughness: 0.94, metalness: 0.08 });
      const mesh = new THREE.Mesh(geometries.asteroid, material);
      mesh.scale.setScalar(actor.radius);
      mesh.userData.actorId = actor.id;
      mesh.userData.kind = actor.kind;
      return mesh;
    }
    const material = new THREE.MeshStandardMaterial({
      color: ROLE_COLOURS[actor.role] ?? 0xffffff,
      emissive: ROLE_COLOURS[actor.role] ?? 0xffffff,
      emissiveIntensity: actor.role === "pirate" ? 0.72 : actor.role === "police" ? 0.55 : 0.42,
      roughness: 0.48, metalness: 0.5
    });
    const mesh = new THREE.Mesh(geometries.npc, material);
    for (const x of [-0.38, 0.38]) {
      const engineTrail = new THREE.Mesh(geometries.npcEngine, npcEngineMaterial);
      engineTrail.position.set(x, 0, 2.15);
      mesh.add(engineTrail);
    }
    mesh.scale.set(12, 18, 12);
    mesh.userData.actorId = actor.id;
    mesh.userData.kind = actor.kind;
    mesh.userData.role = actor.role;
    return mesh;
  }

  function makeStationMesh(station) {
    const group = new THREE.Group();
    const bodyMaterial = new THREE.MeshStandardMaterial({ color: 0x8796a8, metalness: 0.72, roughness: 0.42 });
    const accentMaterial = new THREE.MeshStandardMaterial({ color: 0x6bbbd0, emissive: 0x1b5968, emissiveIntensity: 0.6, metalness: 0.55 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(150, 54, 100), bodyMaterial);
    const spine = new THREE.Mesh(new THREE.BoxGeometry(34, 34, 230), bodyMaterial);
    const dock = new THREE.Mesh(new THREE.BoxGeometry(58, 42, 48), accentMaterial);
    dock.position.z = -135;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(52, 5, 6, 18), accentMaterial);
    ring.rotation.x = Math.PI / 2;
    ring.position.z = -165;
    group.add(body, spine, dock, ring);
    group.position.set(station.position.x, station.position.y, station.position.z);
    group.userData.stationId = station.id;
    return group;
  }

  function disposeGroup(group) {
    group.traverse(object => {
      if (!object.isMesh) return;
      object.geometry?.dispose();
      if (Array.isArray(object.material)) object.material.forEach(material => material.dispose());
      else object.material?.dispose();
    });
  }

  function makeStationMesh(station) {
    const group = new THREE.Group();
    const bodyMaterial = new THREE.MeshStandardMaterial({ color: 0x8796a8, metalness: 0.72, roughness: 0.42 });
    const accentMaterial = new THREE.MeshStandardMaterial({ color: 0x6bbbd0, emissive: 0x1b5968, emissiveIntensity: 0.6, metalness: 0.55 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(150, 54, 100), bodyMaterial);
    const spine = new THREE.Mesh(new THREE.BoxGeometry(34, 34, 230), bodyMaterial);
    const dock = new THREE.Mesh(new THREE.BoxGeometry(58, 42, 48), accentMaterial);
    dock.position.z = -135;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(52, 5, 6, 18), accentMaterial);
    ring.rotation.x = Math.PI / 2;
    ring.position.z = -165;
    group.add(body, spine, dock, ring);
    group.position.set(station.position.x, station.position.y, station.position.z);
    group.userData.stationId = station.id;
    return group;
  }

  function disposeGroup(group) {
    group.traverse(object => {
      if (!object.isMesh) return;
      object.geometry?.dispose();
      if (Array.isArray(object.material)) object.material.forEach(material => material.dispose());
      else object.material?.dispose();
    });
  }

  function addBeam(start, end, colour = 0x8ce8ff) {
    const geometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(start.x, start.y, start.z),
      new THREE.Vector3(end.x, end.y, end.z)
    ]);
    const material = new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity: 0.95 });
    const line = new THREE.Line(geometry, material);
    scene.add(line);
    retainEffect({ object: line, geometry, material, life: 0.18, maxLife: 0.18 });
  }

  function addExplosion(position, colour = 0xffb36a) {
    const geometry = new THREE.SphereGeometry(1, 8, 6);
    const material = new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.8 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(position.x, position.y, position.z);
    scene.add(mesh);
    retainEffect({ object: mesh, geometry, material, life: 0.55, maxLife: 0.55, explosion: true });
  }

  return {
    sync(world) {
      const stationList = (world.stations ?? []).filter(station => station && station.primary !== true && station.id && station.position);
      const activeStations = new Set(stationList.map(station => station.id));
      for (const station of stationList) {
        let mesh = stationMeshes.get(station.id);
        if (!mesh) { mesh = makeStationMesh(station); stationMeshes.set(station.id, mesh); scene.add(mesh); }
        mesh.position.set(station.position.x, station.position.y, station.position.z);
      }
      for (const [id, mesh] of stationMeshes) if (!activeStations.has(id)) { scene.remove(mesh); disposeGroup(mesh); stationMeshes.delete(id); }
      const actors = [...world.npcs, ...world.asteroids];
      const active = new Set(actors.map(actor => actor.id));
      for (const actor of actors) {
        let mesh = meshes.get(actor.id);
        if (!mesh) {
          mesh = makeActorMesh(actor);
          meshes.set(actor.id, mesh);
          scene.add(mesh);
        }
        mesh.position.set(actor.position.x, actor.position.y, actor.position.z);
        if (actor.kind === "npc" && actor.velocity) {
          const velocity = new THREE.Vector3(actor.velocity.x, actor.velocity.y, actor.velocity.z);
          if (velocity.lengthSq() > 0.01) mesh.lookAt(mesh.position.clone().sub(velocity));
          mesh.visible = actor.visualContact === true; // Ships render only inside visual range; scanner contacts remain independent.
          if (mesh.material?.color) {
            const colour = actor.mining ? 0xd2aa68 : ROLE_COLOURS[actor.role] ?? 0xffffff;
            mesh.material.color.setHex(colour);
          }
        } else if (actor.kind === "asteroid") {
          mesh.rotation.x += 0.0008;
          mesh.rotation.y += 0.0012;
        }
      }
      for (const [id, mesh] of meshes) {
        if (!active.has(id)) {
          scene.remove(mesh);
          mesh.material.dispose();
          meshes.delete(id);
        }
      }
    },
    beam(start, end, colour) { addBeam(start, end, colour); },
    explosion(position, colour) { addExplosion(position, colour); },
    stepEffects(dt) {
      for (let index = effects.length - 1; index >= 0; index -= 1) {
        const effect = effects[index];
        effect.life -= dt;
        const progress = Math.max(0, effect.life / effect.maxLife);
        effect.material.opacity = progress * 0.9;
        if (effect.explosion) effect.object.scale.setScalar((1 - progress) * 38 + 1);
        if (effect.life <= 0) {
          scene.remove(effect.object);
          effect.geometry.dispose();
          effect.material.dispose();
          effects.splice(index, 1);
        }
      }
    },
    dispose() {
      for (const mesh of meshes.values()) {
        scene.remove(mesh);
        mesh.material.dispose();
      }
      meshes.clear();
      for (const mesh of stationMeshes.values()) { scene.remove(mesh); disposeGroup(mesh); }
      stationMeshes.clear();
      for (const effect of effects) {
        scene.remove(effect.object);
        effect.geometry.dispose();
        effect.material.dispose();
      }
      effects.length = 0;
      geometries.asteroid.dispose();
      geometries.npc.dispose();
      geometries.npcEngine.dispose();
      npcEngineMaterial.dispose();
    }
  };
}
