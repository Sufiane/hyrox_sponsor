import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  AmbientLight,
  CircleGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PMREMGenerator,
  Quaternion,
  Matrix4,
  NormalBlending,
  Raycaster,
  Scene,
  ShaderMaterial,
  SkinnedMesh,
  SRGBColorSpace,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
} from 'three';
import type { BufferGeometry, Material, Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
import { FrameProbe } from './frame-probe.ts';
import type { BodyView, SpotlightZone } from './zone-data.ts';
import { ZONE_GEOMETRY } from './zone-geometry.ts';
import type { Vec3 } from './zone-geometry.ts';

const VOLT = 0xa3e635;
const AVAILABLE_GLOW = 0xe2e8f0;
const HELD_GLOW = 0xf59e0b;
const SOLID_GREY = 0x8d9096;
const SCAN_BASE = 0x0d1712;
const MAX_PROXIES = 10;
const ARM_DROP_RADIANS = 1.25;
const DRAG_RADIANS_PER_PIXEL = 0.011;
const TAP_SLOP_PIXELS = 6;
const IDLE_RESUME_MS = 3_500;
const DEFAULT_CAMERA_Y = 0.9;
const DEFAULT_DISTANCE = 3.95;
const FOCUS_DISTANCE = 2.3;
const LABEL_OFFSET_PIXELS = 22;

function baseGlowIntensity(availability: SpotlightZone['availability'], pulse: number): number {
  if (availability === 'sponsored') {
    return 0.78 + 0.1 * pulse;
  }

  if (availability === 'held') {
    return 0.55;
  }

  return 0.2 + 0.3 * pulse;
}

function nearestAngle(current: number, target: number): number {
  const full = Math.PI * 2;
  const wrapped = ((((target - current) % full) + full + Math.PI) % full) - Math.PI;

  return current + wrapped;
}

export type SpotlightLook = 'scan' | 'solid';

export interface SpotlightSceneOptions {
  container: HTMLElement;
  labelLayer: HTMLElement;
  modelUrl: string;
  reducedMotion: boolean;
  look: SpotlightLook;
  onSelect: (zone: BodyZone | null) => void;
  onHover: (zone: BodyZone | null) => void;
  onSlow: (fps: number) => void;
  onLost: () => void;
}

interface ZoneVisual {
  zone: BodyZone;
  nodes: Object3D[];
  slots: number[];
  label: HTMLElement | null;
  entry: SpotlightZone;
}

function createGlowMaterial(): ShaderMaterial {
  const inverses: Matrix4[] = [];
  const glows: Vector4[] = [];

  for (let i = 0; i < MAX_PROXIES; i += 1) {
    inverses.push(new Matrix4());
    glows.push(new Vector4(0, 0, 0, 0));
  }

  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: { uInverse: { value: inverses }, uGlow: { value: glows } },
    vertexShader: `
      #include <common>
      #include <skinning_pars_vertex>
      varying vec3 vWorld;
      void main() {
        #include <skinbase_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        vec4 worldPosition = modelMatrix * vec4(transformed, 1.0);
        vWorld = worldPosition.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: `
      uniform mat4 uInverse[${MAX_PROXIES}];
      uniform vec4 uGlow[${MAX_PROXIES}];
      varying vec3 vWorld;
      void main() {
        vec3 weightedColor = vec3(0.0);
        float totalWeight = 0.0;
        for (int i = 0; i < ${MAX_PROXIES}; i++) {
          if (uGlow[i].a > 0.0) {
            float distanceToCenter = length((uInverse[i] * vec4(vWorld, 1.0)).xyz);
            float falloff = 1.0 - smoothstep(0.3, 1.0, distanceToCenter);
            float weight = falloff * uGlow[i].a;
            weightedColor += uGlow[i].rgb * weight;
            totalWeight += weight;
          }
        }
        gl_FragColor = vec4(weightedColor / max(totalWeight, 0.0001), min(totalWeight, 0.8));
      }
    `,
  });
}

function createSolidMaterial(): MeshStandardMaterial {
  return new MeshStandardMaterial({ color: SOLID_GREY, roughness: 0.74, metalness: 0 });
}

function createScanMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uVolt: { value: new Color(VOLT) },
      uBase: { value: new Color(SCAN_BASE) },
      uTime: { value: 0 },
    },
    vertexShader: `
      #include <common>
      #include <skinning_pars_vertex>
      varying vec3 vBind;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <defaultnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        vBind = position;
        vec4 viewPosition = modelViewMatrix * vec4(transformed, 1.0);
        vNormalView = normalize(transformedNormal);
        vViewDir = normalize(-viewPosition.xyz);
        gl_Position = projectionMatrix * viewPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 uVolt;
      uniform vec3 uBase;
      uniform float uTime;
      varying vec3 vBind;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      float gridLine(float coord) {
        float width = max(length(vec2(dFdx(coord), dFdy(coord))), 0.0001);
        float distanceToLine = abs(fract(coord - 0.5) - 0.5);
        return 1.0 - smoothstep(0.35 * width, 1.15 * width, distanceToLine);
      }

      float angleCoord(vec2 offset, float count) {
        float direct = atan(offset.y, offset.x) / 6.2831853 * count;
        return direct;
      }

      void main() {
        vec3 p = vBind;
        float isArm = step(0.2, abs(p.x)) * step(1.3, p.y);
        float isLeg = (1.0 - isArm) * step(p.y, 0.93);
        float side = p.x < 0.0 ? -1.0 : 1.0;

        float ring = mix(p.y / 0.042, abs(p.x) / 0.075, isArm);
        vec2 around = mix(
          mix(vec2(p.x, p.z + 0.02), vec2(p.z + 0.02, p.y - 1.455), isArm),
          vec2(p.x - side * 0.1, p.z + 0.02),
          isLeg
        );
        float meridians = mix(mix(44.0, 8.0, isArm), 18.0, isLeg);
        float angle = angleCoord(around, meridians);
        float angleShifted = angleCoord(vec2(-around.x, -around.y), meridians);
        float seamSafe = min(
          length(vec2(dFdx(angle), dFdy(angle))),
          length(vec2(dFdx(angleShifted), dFdy(angleShifted)))
        );
        float meridianWidth = max(seamSafe, 0.0001);
        float meridian = 1.0 - smoothstep(0.35 * meridianWidth, 1.15 * meridianWidth, abs(fract(angle - 0.5) - 0.5));
        float lines = max(gridLine(ring), meridian);

        float facing = clamp(dot(normalize(vNormalView), normalize(vViewDir)), 0.0, 1.0);
        float rim = pow(1.0 - facing, 2.4);
        float shade = 0.12 + 0.1 * dot(normalize(vNormalView), normalize(vec3(0.3, 0.6, 0.7)));

        float sweep = exp(-pow((p.y - (0.1 + fract(uTime * 0.16) * 1.8)) / 0.045, 2.0)) * 0.5;
        vec3 color = uBase * (0.6 + shade);
        color += uVolt * lines * (0.22 + 0.5 * rim + sweep);
        color += uVolt * rim * 0.75;
        color += uVolt * sweep * 0.12;
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
}

function createFloorTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext('2d');

  if (context != null) {
    const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(163,230,53,0.28)');
    gradient.addColorStop(0.55, 'rgba(163,230,53,0.07)');
    gradient.addColorStop(1, 'rgba(163,230,53,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
  }

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;

  return texture;
}

export class SpotlightScene {
  private readonly options: SpotlightSceneOptions;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(30, 1, 0.1, 40);
  private readonly figure = new Group();
  private readonly raycaster = new Raycaster();
  private readonly pointer = new Vector2();
  private readonly probe = new FrameProbe();
  private readonly glowMaterial = createGlowMaterial();
  private readonly solidMaterial = createSolidMaterial();
  private readonly scanMaterial = createScanMaterial();
  private look: SpotlightLook = 'scan';
  private readonly proxyInverse = new Matrix4();
  private readonly localPoint = new Vector3();
  private readonly visuals = new Map<BodyZone, ZoneVisual>();
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly resizeObserver: ResizeObserver;
  private readonly visibilityObserver: IntersectionObserver;
  private readonly projected = new Vector3();
  private readonly outward = new Vector3();
  private readonly cameraDirection = new Vector3();

  private bodyMeshes: Mesh[] = [];
  private proxyNodes: Array<{ zone: BodyZone; node: Object3D }> = [];
  private frameHandle = 0;
  private lastFrameMs = 0;
  private elapsed = 0;
  private disposed = false;
  private inViewport = true;
  private slowReported = false;

  private azimuth = 0.2;
  private targetAzimuth = 0.2;
  private cameraY = DEFAULT_CAMERA_Y;
  private targetCameraY = DEFAULT_CAMERA_Y;
  private distance = DEFAULT_DISTANCE;
  private targetDistance = DEFAULT_DISTANCE;
  private selected: BodyZone | null = null;
  private hovered: BodyZone | null = null;
  private lastInteractionMs = -IDLE_RESUME_MS;

  private dragging = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private lastPointerX = 0;
  private hoverPending = false;
  private hoverClientX = 0;
  private hoverClientY = 0;

  constructor(options: SpotlightSceneOptions) {
    this.options = options;
    this.look = options.look;
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    this.renderer.domElement.style.touchAction = 'pan-y';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    options.container.appendChild(this.renderer.domElement);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(options.container);
    this.visibilityObserver = new IntersectionObserver((entries) => {
      this.inViewport = entries.some((entry) => entry.isIntersecting);

      if (this.inViewport) {
        this.requestFrame();
      }
    });
    this.visibilityObserver.observe(options.container);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerCancel);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    canvas.addEventListener('webglcontextlost', this.onContextLost);
  }

  async load(zones: readonly SpotlightZone[]): Promise<void> {
    this.buildLighting();
    this.buildFloor();

    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(this.options.modelUrl);

    if (this.disposed) {
      return;
    }

    this.buildFigure(gltf.scene);
    this.scene.add(this.figure);
    this.buildZones(zones);
    this.resize();
    this.snapCamera();
    this.requestFrame();
  }

  setZones(zones: readonly SpotlightZone[]): void {
    for (const entry of zones) {
      const visual = this.visuals.get(entry.zone);

      if (visual != null) {
        visual.entry = entry;
        this.syncLabel(visual);
      }
    }

    this.requestFrame();
  }

  setSelected(zone: BodyZone | null): void {
    this.selected = zone;
    this.markInteraction();

    if (zone == null) {
      this.targetCameraY = DEFAULT_CAMERA_Y;
      this.targetDistance = DEFAULT_DISTANCE;
    } else {
      const geometry = ZONE_GEOMETRY[zone];
      this.targetAzimuth = nearestAngle(this.targetAzimuth, geometry.focusAzimuth);
      this.targetCameraY = geometry.focusY;
      this.targetDistance = FOCUS_DISTANCE;
    }

    this.afterTargetChange();
  }

  setLook(look: SpotlightLook): void {
    this.look = look;
    this.applyLook();
    this.requestFrame();
  }

  setView(view: BodyView): void {
    this.markInteraction();
    this.selected = null;
    this.targetAzimuth = nearestAngle(this.targetAzimuth, view === 'back' ? Math.PI : 0);
    this.targetCameraY = DEFAULT_CAMERA_Y;
    this.targetDistance = DEFAULT_DISTANCE;
    this.afterTargetChange();
  }

  rotateBy(radians: number): void {
    this.markInteraction();
    this.targetAzimuth += radians;
    this.afterTargetChange();
  }

  averageFps(): number | null {
    return this.probe.averageFps();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    cancelAnimationFrame(this.frameHandle);
    this.resizeObserver.disconnect();
    this.visibilityObserver.disconnect();

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    canvas.removeEventListener('pointermove', this.onPointerMove);
    canvas.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('pointercancel', this.onPointerCancel);
    canvas.removeEventListener('pointerleave', this.onPointerLeave);
    canvas.removeEventListener('webglcontextlost', this.onContextLost);

    for (const visual of this.visuals.values()) {
      visual.label?.remove();
    }

    this.scene.traverse((object) => {
      if (object instanceof Mesh) {
        const geometry: BufferGeometry = object.geometry;
        geometry.dispose();
        const materials: Material[] = Array.isArray(object.material) ? object.material : [object.material];

        for (const material of materials) {
          material.dispose();
        }
      }
    });

    for (const disposable of this.disposables) {
      disposable.dispose();
    }

    this.glowMaterial.dispose();
    this.solidMaterial.dispose();
    this.scanMaterial.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    canvas.remove();
  }

  private buildLighting(): void {
    const pmrem = new PMREMGenerator(this.renderer);
    const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = environment;
    this.scene.environmentIntensity = 0.4;

    this.scene.add(new AmbientLight(0xffffff, 0.35));

    const key = new DirectionalLight(0xfff4e8, 1.7);
    key.position.set(2.4, 3.6, 4.2);
    this.scene.add(key);

    const fill = new DirectionalLight(0xcfe0ff, 0.55);
    fill.position.set(-3.2, 1.6, 2.6);
    this.scene.add(fill);

    const rim = new DirectionalLight(VOLT, 2.6);
    rim.position.set(-2.6, 2.4, -3.6);
    this.scene.add(rim);

    const rimOpposite = new DirectionalLight(VOLT, 1.6);
    rimOpposite.position.set(3.2, 1.8, -3.2);
    this.scene.add(rimOpposite);
  }

  private buildFloor(): void {
    const texture: Texture = createFloorTexture();
    this.disposables.push(texture);
    const floor = new Mesh(
      new CircleGeometry(1.6, 48),
      new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.002;
    this.scene.add(floor);
  }

  private buildFigure(model: Object3D): void {
    this.bodyMeshes = [];

    model.traverse((object) => {
      if (object instanceof Mesh) {
        object.frustumCulled = false;
        this.bodyMeshes.push(object);
      }
    });

    this.figure.add(model);
    this.figure.updateMatrixWorld(true);
    this.applyLook();
  }

  private applyLook(): void {
    const scan = this.look === 'scan';

    for (const body of this.bodyMeshes) {
      body.material = scan ? this.scanMaterial : this.solidMaterial;
    }

    this.glowMaterial.blending = scan ? AdditiveBlending : NormalBlending;
    this.glowMaterial.needsUpdate = true;
  }

  private buildZones(zones: readonly SpotlightZone[]): void {
    let slot = 0;

    for (const entry of zones) {
      const visual: ZoneVisual = { zone: entry.zone, nodes: [], slots: [], label: null, entry };

      for (const proxy of ZONE_GEOMETRY[entry.zone].proxies) {
        const bone = this.figure.getObjectByName(proxy.bone);

        if (bone == null || slot >= MAX_PROXIES) {
          throw new Error(`proxy_invalid:${proxy.bone}`);
        }

        const node = new Object3D();
        node.position.set(...proxy.center);
        node.scale.set(...proxy.radii);
        this.figure.add(node);
        bone.attach(node);
        visual.nodes.push(node);
        visual.slots.push(slot);
        this.proxyNodes.push({ zone: entry.zone, node });
        slot += 1;
      }

      this.visuals.set(entry.zone, visual);
      this.syncLabel(visual);
    }

    this.poseArms();
    this.addGlowOverlays();
  }

  private addGlowOverlays(): void {
    for (const body of this.bodyMeshes) {
      if (!(body instanceof SkinnedMesh) || body.parent == null) {
        continue;
      }

      const overlay = new SkinnedMesh(body.geometry, this.glowMaterial);
      overlay.bind(body.skeleton, body.bindMatrix);
      overlay.frustumCulled = false;
      overlay.renderOrder = 2;
      body.parent.add(overlay);
    }
  }

  private poseArms(): void {
    const left = this.figure.getObjectByName('upperarm_l');
    const right = this.figure.getObjectByName('upperarm_r');
    const forward = new Vector3(0, 0, 1);

    if (left != null) {
      this.rotateBoneInWorld(left, forward, -ARM_DROP_RADIANS);
    }

    if (right != null) {
      this.rotateBoneInWorld(right, forward, ARM_DROP_RADIANS);
    }

    this.figure.updateMatrixWorld(true);
  }

  private rotateBoneInWorld(bone: Object3D, axis: Vector3, angle: number): void {
    bone.updateWorldMatrix(true, false);
    const parentRotation = new Quaternion();
    bone.parent?.getWorldQuaternion(parentRotation);
    const delta = new Quaternion().setFromAxisAngle(axis, angle);
    bone.quaternion.premultiply(parentRotation).premultiply(delta).premultiply(parentRotation.clone().invert());
  }

  private syncLabel(visual: ZoneVisual): void {
    const needsLabel = visual.entry.availability === 'sponsored' && visual.entry.sponsorName != null;

    if (!needsLabel) {
      visual.label?.remove();
      visual.label = null;

      return;
    }

    if (visual.label == null) {
      const label = document.createElement('div');
      label.setAttribute('aria-hidden', 'true');
      label.className = 'pointer-events-none absolute top-0 left-0';
      label.innerHTML =
        '<span class="absolute top-0 left-0 block size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-volt ring-2 ring-pitch"></span>' +
        '<span data-leader class="absolute top-0 left-0 block h-px -translate-y-1/2 bg-volt" style="width:' +
        LABEL_OFFSET_PIXELS +
        'px"></span>' +
        '<span data-text class="absolute top-0 -translate-y-1/2 bg-volt max-w-24 truncate px-1.5 py-0.5 text-[9px] leading-none font-black tracking-wide whitespace-nowrap text-pitch uppercase"></span>';
      this.options.labelLayer.appendChild(label);
      visual.label = label;
    }

    const text = visual.label.querySelector<HTMLElement>('[data-text]');

    if (text != null) {
      text.textContent = visual.entry.sponsorName;
    }
  }

  private resize(): void {
    const { clientWidth, clientHeight } = this.options.container;

    if (clientWidth === 0 || clientHeight === 0) {
      return;
    }

    this.renderer.setSize(clientWidth, clientHeight, false);
    this.camera.aspect = clientWidth / clientHeight;
    this.camera.updateProjectionMatrix();
    this.requestFrame();
  }

  private markInteraction(): void {
    this.lastInteractionMs = performance.now();
  }

  private afterTargetChange(): void {
    if (this.options.reducedMotion) {
      this.snapCamera();
    }

    this.requestFrame();
  }

  private snapCamera(): void {
    this.azimuth = this.targetAzimuth;
    this.cameraY = this.targetCameraY;
    this.distance = this.targetDistance;
  }

  private requestFrame(): void {
    if (this.disposed || this.frameHandle !== 0) {
      return;
    }

    this.frameHandle = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    this.frameHandle = 0;

    if (this.disposed) {
      return;
    }

    const deltaMs = this.lastFrameMs === 0 ? 16 : Math.min(now - this.lastFrameMs, 100);
    this.lastFrameMs = now;
    const deltaSeconds = deltaMs / 1000;
    this.elapsed += deltaSeconds;
    this.scanMaterial.uniforms.uTime.value = this.options.reducedMotion ? 0.4 : this.elapsed;

    const animating = this.updateMotion(deltaSeconds, now);
    this.updateZoneGlow();
    this.renderer.render(this.scene, this.camera);
    this.updateLabels();
    this.reportPerformance(deltaMs);

    const wantsLoop = !this.options.reducedMotion && this.inViewport && !document.hidden;

    if (wantsLoop || animating) {
      this.lastFrameMs = wantsLoop ? this.lastFrameMs : 0;
      this.requestFrame();
    } else {
      this.lastFrameMs = 0;
    }
  };

  private updateMotion(deltaSeconds: number, now: number): boolean {
    const damping = 1 - Math.exp(-deltaSeconds * 5.5);
    const idle =
      !this.options.reducedMotion &&
      this.selected == null &&
      !this.dragging &&
      now - this.lastInteractionMs > IDLE_RESUME_MS;
    const sway = idle ? Math.sin(this.elapsed * 0.45) * 0.32 : 0;

    const goalAzimuth = this.targetAzimuth + sway;
    this.azimuth += (goalAzimuth - this.azimuth) * damping;
    this.cameraY += (this.targetCameraY - this.cameraY) * damping;
    this.distance += (this.targetDistance - this.distance) * damping;

    const breath = this.options.reducedMotion ? 0 : Math.sin(this.elapsed * 1.7) * 0.0035;
    this.figure.scale.set(1 + breath * 0.6, 1 + breath, 1 + breath * 0.6);
    this.figure.rotation.y = this.azimuth;

    this.camera.position.set(0, this.cameraY + 0.12, this.distance);
    this.camera.lookAt(0, this.cameraY, 0);

    const settled =
      Math.abs(goalAzimuth - this.azimuth) < 0.002 &&
      Math.abs(this.targetCameraY - this.cameraY) < 0.002 &&
      Math.abs(this.targetDistance - this.distance) < 0.005;

    return !settled;
  }

  private updateZoneGlow(): void {
    const inverses = this.glowMaterial.uniforms.uInverse.value as Matrix4[];
    const glows = this.glowMaterial.uniforms.uGlow.value as Vector4[];
    this.figure.updateMatrixWorld(true);

    for (const visual of this.visuals.values()) {
      const sponsored = visual.entry.availability === 'sponsored';
      const isSelected = this.selected === visual.zone;
      const isHovered = this.hovered === visual.zone;
      const pulse = this.options.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(this.elapsed * (isSelected ? 4.2 : 2.1));
      const held = visual.entry.availability === 'held';
      let intensity = baseGlowIntensity(visual.entry.availability, pulse);

      if (isHovered) {
        intensity += 0.3;
      }

      if (isSelected) {
        intensity = 1 + 0.15 * pulse;
      }

      const baseColor = held ? HELD_GLOW : AVAILABLE_GLOW;
      const color = new Color(sponsored || isSelected ? VOLT : baseColor);

      for (let index = 0; index < visual.nodes.length; index += 1) {
        const slot = visual.slots[index];
        inverses[slot].copy(visual.nodes[index].matrixWorld).invert();
        glows[slot].set(color.r, color.g, color.b, intensity);
      }
    }
  }

  private updateLabels(): void {
    const { clientWidth, clientHeight } = this.options.container;
    this.camera.getWorldDirection(this.cameraDirection);

    for (const visual of this.visuals.values()) {
      if (visual.label == null) {
        continue;
      }

      const geometry = ZONE_GEOMETRY[visual.zone];
      this.outward.set(...(geometry.outward as Vec3)).applyAxisAngle(new Vector3(0, 1, 0), this.figure.rotation.y);
      const facing = -this.outward.dot(this.cameraDirection) > 0.15;

      if (!facing) {
        visual.label.style.opacity = '0';
        continue;
      }

      visual.nodes[0].getWorldPosition(this.projected);
      this.projected.project(this.camera);
      const x = (this.projected.x * 0.5 + 0.5) * clientWidth;
      const y = (-this.projected.y * 0.5 + 0.5) * clientHeight;
      visual.label.style.opacity = '1';
      visual.label.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      this.placeLabelSide(visual.label, this.prefersLeft(visual.label, x, clientWidth));
    }
  }

  private prefersLeft(label: HTMLElement, x: number, width: number): boolean {
    const textWidth = label.querySelector<HTMLElement>('[data-text]')?.offsetWidth ?? 80;
    const room = LABEL_OFFSET_PIXELS + textWidth + 4;
    const fitsLeft = x - room > 0;
    const fitsRight = x + room < width;

    if (x < width / 2) {
      return fitsLeft || !fitsRight;
    }

    return !fitsRight && fitsLeft;
  }

  private placeLabelSide(label: HTMLElement, leftSide: boolean): void {
    const side = leftSide ? 'left' : 'right';

    if (label.dataset.side === side) {
      return;
    }

    label.dataset.side = side;
    const leader = label.querySelector<HTMLElement>('[data-leader]');
    const text = label.querySelector<HTMLElement>('[data-text]');

    if (leader != null) {
      leader.style.left = leftSide ? `-${LABEL_OFFSET_PIXELS}px` : '0';
    }

    if (text != null) {
      text.style.left = leftSide ? 'auto' : `${LABEL_OFFSET_PIXELS}px`;
      text.style.right = leftSide ? `${LABEL_OFFSET_PIXELS}px` : 'auto';
    }
  }

  private reportPerformance(deltaMs: number): void {
    if (this.options.reducedMotion || this.slowReported || this.probe.isComplete()) {
      return;
    }

    this.probe.record(deltaMs);

    if (this.probe.isTooSlow()) {
      this.slowReported = true;
      this.options.onSlow(this.probe.averageFps() ?? 0);
    }
  }

  private zoneAt(clientX: number, clientY: number): BodyZone | null {
    const rect = this.renderer.domElement.getBoundingClientRect();

    if (rect.width === 0 || rect.height === 0) {
      return null;
    }

    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.bodyMeshes, false)[0];

    if (hit == null) {
      return null;
    }

    return this.zoneAtPoint(hit.point);
  }

  private zoneAtPoint(point: Vector3): BodyZone | null {
    let best: BodyZone | null = null;
    let bestDistance = 1;
    this.figure.updateMatrixWorld(true);

    for (const { zone, node } of this.proxyNodes) {
      this.proxyInverse.copy(node.matrixWorld).invert();
      const distance = this.localPoint.copy(point).applyMatrix4(this.proxyInverse).length();

      if (distance < bestDistance) {
        bestDistance = distance;
        best = zone;
      }
    }

    return best;
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    this.dragging = true;
    this.dragStartX = event.clientX;
    this.dragStartY = event.clientY;
    this.lastPointerX = event.clientX;
    this.renderer.domElement.setPointerCapture(event.pointerId);
    this.markInteraction();
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (this.dragging) {
      const deltaX = event.clientX - this.lastPointerX;
      this.lastPointerX = event.clientX;
      this.targetAzimuth += deltaX * DRAG_RADIANS_PER_PIXEL;
      this.markInteraction();
      this.afterTargetChange();

      return;
    }

    if (event.pointerType !== 'mouse') {
      return;
    }

    this.hoverClientX = event.clientX;
    this.hoverClientY = event.clientY;

    if (!this.hoverPending) {
      this.hoverPending = true;
      requestAnimationFrame(this.applyHover);
    }
  };

  private readonly applyHover = (): void => {
    this.hoverPending = false;

    if (this.disposed || this.dragging) {
      return;
    }

    const zone = this.zoneAt(this.hoverClientX, this.hoverClientY);

    if (zone !== this.hovered) {
      this.hovered = zone;
      this.renderer.domElement.style.cursor = zone == null ? '' : 'pointer';
      this.options.onHover(zone);
      this.requestFrame();
    }
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    const moved = Math.hypot(event.clientX - this.dragStartX, event.clientY - this.dragStartY);
    this.dragging = false;

    if (moved > TAP_SLOP_PIXELS) {
      return;
    }

    this.options.onSelect(this.zoneAt(event.clientX, event.clientY));
  };

  private readonly onPointerCancel = (): void => {
    this.dragging = false;
  };

  private readonly onPointerLeave = (): void => {
    if (this.hovered != null) {
      this.hovered = null;
      this.options.onHover(null);
      this.requestFrame();
    }
  };

  private readonly onContextLost = (event: Event): void => {
    event.preventDefault();
    this.options.onLost();
  };
}
