<script lang="ts">
  import type * as ThreeTypes from 'three';
  import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
  import { demoZone } from './zones.ts';
  import type { ZonePrototypeProps } from './zones.ts';

  let { selected = null, hovered = $bindable(null), onselect, onhover }: ZonePrototypeProps = $props();

  let hostEl = $state<HTMLDivElement | null>(null);
  let loading = $state(true);
  let failed = $state(false);
  let fps = $state(0);
  let autoSpin = $state(true);
  let facingBack = $state(false);

  interface ZoneMaterialEntry {
    zone: BodyZone;
    apply: (mode: 'idle' | 'hover' | 'selected') => void;
  }

  let registryReady = $state(false);

  $effect(() => {
    const currentSelected = selected;
    const currentHovered = hovered;

    if (!registryReady) {
      return;
    }

    for (const entry of materialRegistry) {
      const mode = currentSelected === entry.zone ? 'selected' : currentHovered === entry.zone ? 'hover' : 'idle';
      entry.apply(mode);
    }
  });

  let materialRegistry: ZoneMaterialEntry[] = [];
  let rotateFigure: ((deltaY: number, deltaX: number) => void) | null = null;
  let setFacing: ((back: boolean) => void) | null = null;

  function flipView(): void {
    facingBack = !facingBack;
    autoSpin = false;
    setFacing?.(facingBack);
  }

  function handleCanvasKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      rotateFigure?.(-0.18, 0);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      rotateFigure?.(0.18, 0);
    }
  }

  $effect(() => {
    if (hostEl == null) {
      return;
    }

    const host = hostEl;
    let disposed = false;
    let cleanup: (() => void) | null = null;

    async function build(): Promise<void> {
      let THREE: typeof import('three');

      try {
        THREE = await import('three');
      } catch {
        if (!disposed) {
          failed = true;
          loading = false;
        }

        return;
      }

      if (disposed) {
        return;
      }

      try {
        cleanup = buildScene(THREE, host);
      } catch {
        if (!disposed) {
          failed = true;
        }
      }

      if (!disposed) {
        loading = false;
      }
    }

    function buildScene(THREE: typeof import('three'), container: HTMLDivElement): () => void {
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      container.appendChild(renderer.domElement);
      renderer.domElement.setAttribute('data-testid', 'prototype-b-canvas');
      renderer.domElement.style.touchAction = 'none';

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
      camera.position.set(0, 1.62, 5.0);
      camera.lookAt(0, 1.5, 0);

      const ambient = new THREE.AmbientLight(0xffffff, 0.75);
      scene.add(ambient);

      const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
      keyLight.position.set(3, 5, 4);
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0xa3e635, 1.1);
      rimLight.position.set(-4, 3, -4);
      scene.add(rimLight);

      const figure = new THREE.Group();
      scene.add(figure);

      const skinMat = new THREE.MeshStandardMaterial({ color: 0xb08968, roughness: 0.65, metalness: 0.05 });
      const kitMat = new THREE.MeshStandardMaterial({ color: 0x2b3a4a, roughness: 0.55, metalness: 0.15 });
      const darkMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.8, metalness: 0.05 });

      const zoneMeshes: ThreeTypes.Mesh[] = [];
      materialRegistry = [];

      function zoneMaterial(zone: BodyZone): ThreeTypes.MeshStandardMaterial {
        const sponsored = demoZone(zone).availability === 'sponsored';
        const base =
          zone === 'LEFT_ARM' || zone === 'RIGHT_ARM' || zone === 'LEFT_THIGH' || zone === 'RIGHT_THIGH'
            ? new THREE.Color(0xb08968)
            : new THREE.Color(0x2b3a4a);
        const material = new THREE.MeshStandardMaterial({
          color: sponsored ? 0xa3e635 : base,
          roughness: 0.55,
          metalness: 0.1,
          emissive: sponsored ? 0x2a3d05 : 0x000000,
          emissiveIntensity: sponsored ? 0.7 : 0,
        });

        materialRegistry.push({
          zone,
          apply: (mode) => {
            if (mode === 'selected') {
              material.color.set(0x38bdf8);
              material.emissive.set(0x0369a1);
              material.emissiveIntensity = 1.4;
            } else if (mode === 'hover') {
              material.color.set(sponsored ? 0xd9f99d : 0xe2c49c);
              material.emissive.set(sponsored ? 0x4d7c0f : 0x3a2a12);
              material.emissiveIntensity = 0.9;
            } else {
              material.color.set(sponsored ? 0xa3e635 : base);
              material.emissive.set(sponsored ? 0x2a3d05 : 0x000000);
              material.emissiveIntensity = sponsored ? 0.7 : 0;
            }
          },
        });

        return material;
      }

      function addZoneMesh(
        zone: BodyZone,
        geometry: ThreeTypes.BufferGeometry,
        position: [number, number, number],
        scale?: [number, number, number],
      ): void {
        const mesh = new THREE.Mesh(geometry, zoneMaterial(zone));
        mesh.position.set(position[0], position[1], position[2]);

        if (scale != null) {
          mesh.scale.set(scale[0], scale[1], scale[2]);
        }

        mesh.userData.zone = zone;
        figure.add(mesh);
        zoneMeshes.push(mesh);
      }

      function addPlainMesh(
        material: ThreeTypes.Material,
        geometry: ThreeTypes.BufferGeometry,
        position: [number, number, number],
        rotation?: [number, number, number],
        scale?: [number, number, number],
      ): void {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(position[0], position[1], position[2]);

        if (rotation != null) {
          mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
        }

        if (scale != null) {
          mesh.scale.set(scale[0], scale[1], scale[2]);
        }

        figure.add(mesh);
      }

      // Head, neck, headband (non-zone)
      addPlainMesh(skinMat, new THREE.SphereGeometry(0.21, 24, 18), [0, 2.86, 0], undefined, [0.92, 1.12, 0.98]);
      addPlainMesh(skinMat, new THREE.CylinderGeometry(0.09, 0.11, 0.22, 16), [0, 2.6, 0]);
      addPlainMesh(
        new THREE.MeshStandardMaterial({ color: 0xa3e635, roughness: 0.4 }),
        new THREE.TorusGeometry(0.2, 0.035, 10, 32),
        [0, 2.97, 0],
        [Math.PI / 2 - 0.25, 0, 0],
      );

      // Torso base (kit), mostly covered by zone meshes front and back
      addPlainMesh(kitMat, new THREE.CapsuleGeometry(0.34, 0.55, 6, 20), [0, 2.05, 0], undefined, [1.25, 1, 0.72]);

      // Zone meshes: pecs (front +z), back zones (back -z)
      addZoneMesh('LEFT_PEC', new THREE.SphereGeometry(0.27, 24, 18), [-0.23, 2.3, 0.17], [1, 0.78, 0.55]);
      addZoneMesh('RIGHT_PEC', new THREE.SphereGeometry(0.27, 24, 18), [0.23, 2.3, 0.17], [1, 0.78, 0.55]);
      addZoneMesh('UPPER_BACK', new THREE.SphereGeometry(0.3, 24, 18), [0, 2.32, -0.16], [1.45, 0.8, 0.55]);
      addZoneMesh('LOWER_BACK', new THREE.SphereGeometry(0.28, 24, 18), [0, 1.92, -0.17], [1.35, 0.72, 0.55]);

      // Glutes (both meshes share the ASS zone)
      addZoneMesh('ASS', new THREE.SphereGeometry(0.2, 24, 18), [-0.18, 1.52, -0.13], [1, 0.9, 0.85]);
      addZoneMesh('ASS', new THREE.SphereGeometry(0.2, 24, 18), [0.18, 1.52, -0.13], [1, 0.9, 0.85]);

      // Pelvis / shorts base front
      addPlainMesh(kitMat, new THREE.SphereGeometry(0.3, 24, 18), [0, 1.52, 0.02], undefined, [1.3, 0.75, 0.8]);

      // Arms: zone = upper arm, plain = forearm + hand blob
      addZoneMesh('LEFT_ARM', new THREE.CapsuleGeometry(0.13, 0.42, 6, 16), [-0.56, 2.02, 0]);
      addZoneMesh('RIGHT_ARM', new THREE.CapsuleGeometry(0.13, 0.42, 6, 16), [0.56, 2.02, 0]);
      addPlainMesh(skinMat, new THREE.SphereGeometry(0.15, 18, 14), [-0.53, 2.44, 0]);
      addPlainMesh(skinMat, new THREE.SphereGeometry(0.15, 18, 14), [0.53, 2.44, 0]);
      addPlainMesh(skinMat, new THREE.CapsuleGeometry(0.1, 0.36, 6, 14), [-0.6, 1.42, 0.03], [0, 0, 0.1]);
      addPlainMesh(skinMat, new THREE.CapsuleGeometry(0.1, 0.36, 6, 14), [0.6, 1.42, 0.03], [0, 0, -0.1]);

      // Thighs (zone) + shins/feet (plain)
      addZoneMesh('LEFT_THIGH', new THREE.CapsuleGeometry(0.17, 0.5, 6, 18), [-0.21, 1.08, 0.01]);
      addZoneMesh('RIGHT_THIGH', new THREE.CapsuleGeometry(0.17, 0.5, 6, 18), [0.21, 1.08, 0.01]);
      addPlainMesh(skinMat, new THREE.CapsuleGeometry(0.12, 0.5, 6, 16), [-0.21, 0.42, 0]);
      addPlainMesh(skinMat, new THREE.CapsuleGeometry(0.12, 0.5, 6, 16), [0.21, 0.42, 0]);
      addPlainMesh(darkMat, new THREE.BoxGeometry(0.16, 0.09, 0.3), [-0.21, 0.06, 0.06]);
      addPlainMesh(darkMat, new THREE.BoxGeometry(0.16, 0.09, 0.3), [0.21, 0.06, 0.06]);

      // Ground disc
      const ground = new THREE.Mesh(
        new THREE.CircleGeometry(1.5, 40),
        new THREE.MeshStandardMaterial({ color: 0x161e27, roughness: 1 }),
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = 0.01;
      scene.add(ground);

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.5, 0.015, 8, 64),
        new THREE.MeshBasicMaterial({ color: 0xa3e635 }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.015;
      scene.add(ring);
      registryReady = true;

      let targetRotY = 0.5;
      let targetRotX = 0.04;

      rotateFigure = (deltaY: number, deltaX: number): void => {
        targetRotY += deltaY;
        targetRotX = THREE.MathUtils.clamp(targetRotX + deltaX, -0.35, 0.45);
        autoSpin = false;
      };

      setFacing = (back: boolean): void => {
        targetRotY = back ? Math.PI + 0.35 : 0.5;
      };

      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      let dragging = false;
      let lastX = 0;
      let lastY = 0;
      let downX = 0;
      let downY = 0;

      function zoneAt(clientX: number, clientY: number): BodyZone | null {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(zoneMeshes, false);

        if (hits.length === 0) {
          return null;
        }

        const zone = hits[0].object.userData.zone as BodyZone | undefined;

        return zone ?? null;
      }

      const canvas = renderer.domElement;

      function onPointerDown(event: PointerEvent): void {
        dragging = true;
        lastX = event.clientX;
        lastY = event.clientY;
        downX = event.clientX;
        downY = event.clientY;
        canvas.setPointerCapture(event.pointerId);
      }

      function onPointerMove(event: PointerEvent): void {
        if (dragging) {
          const dx = event.clientX - lastX;
          const dy = event.clientY - lastY;
          lastX = event.clientX;
          lastY = event.clientY;
          rotateFigure?.(dx * 0.012, dy * 0.006);
          return;
        }

        onhover(zoneAt(event.clientX, event.clientY));
      }

      function onPointerUp(event: PointerEvent): void {
        const moved = Math.hypot(event.clientX - downX, event.clientY - downY);
        dragging = false;

        if (moved < 6) {
          const zone = zoneAt(event.clientX, event.clientY);

          if (zone != null) {
            onselect(zone);
          }
        }
      }

      function onPointerLeave(): void {
        onhover(null);
      }

      canvas.addEventListener('pointerdown', onPointerDown);
      canvas.addEventListener('pointermove', onPointerMove);
      canvas.addEventListener('pointerup', onPointerUp);
      canvas.addEventListener('pointerleave', onPointerLeave);

      function resize(): void {
        const width = container.clientWidth;
        const height = container.clientHeight;

        if (width === 0 || height === 0) {
          return;
        }

        renderer.setSize(width, height);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      }

      resize();
      const observer = new ResizeObserver(resize);
      observer.observe(container);

      let rafId = 0;
      let frames = 0;
      let lastFpsAt = performance.now();

      function tick(): void {
        rafId = requestAnimationFrame(tick);

        if (autoSpin && !dragging) {
          targetRotY += 0.004;
        }

        figure.rotation.y += (targetRotY - figure.rotation.y) * 0.12;
        figure.rotation.x += (targetRotX - figure.rotation.x) * 0.12;
        renderer.render(scene, camera);

        frames += 1;

        const now = performance.now();

        if (now - lastFpsAt >= 500) {
          fps = Math.round((frames * 1000) / (now - lastFpsAt));
          frames = 0;
          lastFpsAt = now;
        }
      }

      tick();

      return () => {
        cancelAnimationFrame(rafId);
        observer.disconnect();
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', onPointerUp);
        canvas.removeEventListener('pointerleave', onPointerLeave);
        rotateFigure = null;
        setFacing = null;
        materialRegistry = [];
        registryReady = false;
        scene.traverse((object) => {
          if (object instanceof THREE.Mesh) {
            object.geometry.dispose();

            const materials = Array.isArray(object.material) ? object.material : [object.material];

            for (const material of materials) {
              material.dispose();
            }
          }
        });
        renderer.dispose();
        canvas.remove();
      };
    }

    void build();

    return () => {
      disposed = true;
      cleanup?.();
      cleanup = null;
    };
  });
</script>

<div class="flex w-full flex-col items-center gap-2" data-testid="prototype-b">
  <div
    class="canvas-host"
    bind:this={hostEl}
    role="group"
    tabindex="0"
    aria-label="Prototype B, real 3D figure. Drag to rotate, click a body zone to select it. Use the zone buttons below the figure for keyboard selection. Arrow keys rotate the figure."
    onkeydown={handleCanvasKeydown}
    data-testid="prototype-b-host"
  >
    {#if loading}
      <p class="loading-text">Loading 3D engine (three.js, lazy chunk)…</p>
    {/if}
    {#if failed}
      <p class="loading-text">WebGL unavailable here. The zone buttons below still select every zone.</p>
    {/if}
  </div>

  <div class="controls">
    <button type="button" class="control-btn" onclick={flipView}>
      {facingBack ? 'Show front' : 'Show back'}
    </button>
    <button type="button" class="control-btn" aria-pressed={autoSpin} onclick={() => (autoSpin = !autoSpin)}>
      Auto-spin: {autoSpin ? 'on' : 'off'}
    </button>
    <span class="fps" data-testid="fps-b">{fps} fps</span>
  </div>
  <p class="hint">
    Procedural low-poly figure built in code (no model file). Drag to rotate, click a zone. Keyboard: arrow keys rotate;
    select via the list below.
  </p>
</div>

<style>
  .canvas-host {
    position: relative;
    width: 100%;
    max-width: 520px;
    height: 430px;
    border-radius: 1rem;
    background: radial-gradient(ellipse at 50% 30%, #1e293b, #0b0f14 75%);
    overflow: hidden;
    outline: none;
    touch-action: none;
    cursor: grab;
  }

  .canvas-host:active {
    cursor: grabbing;
  }

  .canvas-host:focus-visible {
    box-shadow: 0 0 0 3px #f8fafc;
  }

  .loading-text {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #cbd5e1;
    font-size: 0.85rem;
    padding: 1rem;
    text-align: center;
  }

  .controls {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    justify-content: center;
  }

  .control-btn {
    border: 1px solid #475569;
    border-radius: 9999px;
    padding: 0.3rem 0.8rem;
    font-size: 0.8rem;
    color: #e2e8f0;
    background: #161e27;
  }

  .control-btn:hover {
    border-color: #a3e635;
  }

  .fps {
    font-size: 0.75rem;
    color: #94a3b8;
    font-variant-numeric: tabular-nums;
  }

  .hint {
    font-size: 0.75rem;
    color: #94a3b8;
    text-align: center;
    max-width: 32rem;
  }
</style>
