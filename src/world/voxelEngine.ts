import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { QualityTierSetting, ResolvedQualityTier, SkyMode } from '../state/storage';
import { MOSAIC_PALETTE } from '../state/storage';
import type { IslandSpec } from './voxelBuilder';
import { buildFrostcrystalIsland } from './frostcrystalIsland';
import {
  createVoxelPet,
  updateVoxelPetAnimation,
  type PetId,
  type VoxelPetInstance,
} from './voxelPets';

export interface VoxelEngineCallbacks {
  onSelectLandmark: (arenaIndex: number) => void;
  onTapPet: (petId: PetId, petName: string) => void;
}

export interface VoxelEngineTelemetry {
  tier: ResolvedQualityTier;
  skyMode: SkyMode;
  instanceCount: number;
  heroCount: number;
  microCount: number;
  batchCount: number;
}

interface FireworkParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface Canvas2DFirework {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  life: number;
}

export function detectAutoQualityTier(): ResolvedQualityTier {
  if (typeof navigator === 'undefined') return 'ultra-4k';
  const ua = navigator.userAgent || '';
  const isFireOrMobile = /Silk|KF[A-Z0-9]+|Fire OS|Android|iPhone|iPad/i.test(ua);
  const lowCores = typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 4;
  if (isFireOrMobile || lowCores) {
    return 'tablet-cozy';
  }
  return 'ultra-4k';
}

export function resolveQualityTier(setting: QualityTierSetting): ResolvedQualityTier {
  if (setting === 'auto') return detectAutoQualityTier();
  return setting;
}

export class VoxelEngine {
  private container: HTMLElement;
  private callbacks: VoxelEngineCallbacks;

  private qualitySetting: QualityTierSetting = 'auto';
  private activeTier: ResolvedQualityTier = 'ultra-4k';
  private skyMode: SkyMode = 'aurora';
  private completedArenas = new Set<number>();
  private unlockedPets = new Set<string>(['pip']);
  private unlockedDecor = new Set<string>();
  private readyCheckDone = false;
  private mosaicPixels = '';

  // Three.js WebGL state
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private controls: OrbitControls | null = null;
  private island: IslandSpec | null = null;
  private pets: VoxelPetInstance[] = [];

  private hemiLight: THREE.HemisphereLight | null = null;
  private dirLight: THREE.DirectionalLight | null = null;
  private rimLight: THREE.DirectionalLight | null = null;
  private beaconLight: THREE.PointLight | null = null;
  private auroraGroup: THREE.Group | null = null;
  private sunbeamGroup: THREE.Group | null = null;
  private underMistLayers: THREE.Group[] = [];
  private snowPoints: THREE.Points | null = null;
  private waterfallPoints: { points: THREE.Points; top: THREE.Vector3; bottom: THREE.Vector3; width: number }[] = [];
  private fireworks: FireworkParticle[] = [];
  private fireworkGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);

  // 2D Safe Fallback Canvas state
  private fallbackCanvas: HTMLCanvasElement | null = null;
  private fallbackCtx: CanvasRenderingContext2D | null = null;
  private fallbackHotspots: { arenaIndex: number; x: number; y: number; r: number; label: string; icon: string; color: string }[] = [];
  private fallbackFireworks: Canvas2DFirework[] = [];

  private rafId: number | null = null;
  private lastTime = 0;
  private elapsed = 0;
  private pointerDownPos = { x: 0, y: 0 };
  private raycaster = new THREE.Raycaster();
  private resizeObserver: ResizeObserver | null = null;
  private disposed = false;

  // Smooth camera transition target
  private camLerpPos: THREE.Vector3 | null = null;
  private camLerpTarget: THREE.Vector3 | null = null;

  constructor(
    container: HTMLElement,
    callbacks: VoxelEngineCallbacks,
    initial: {
      qualityTier: QualityTierSetting;
      skyMode: SkyMode;
      completedArenas: number[];
      unlockedPets: string[];
      unlockedDecor: string[];
      readyCheckDone: boolean;
      mosaicPixels: string;
    },
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.qualitySetting = initial.qualityTier;
    this.skyMode = initial.skyMode;
    this.completedArenas = new Set(initial.completedArenas);
    this.unlockedPets = new Set(initial.unlockedPets);
    this.unlockedDecor = new Set(initial.unlockedDecor);
    this.readyCheckDone = initial.readyCheckDone;
    this.mosaicPixels = initial.mosaicPixels;

    this.bootTier(resolveQualityTier(this.qualitySetting));

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }
    window.addEventListener('resize', this.handleResize);
  }

  public getTelemetry(): VoxelEngineTelemetry {
    const t = this.island?.telemetry;
    return {
      tier: this.activeTier,
      skyMode: this.skyMode,
      instanceCount: t?.instanceCount ?? 0,
      heroCount: t?.heroCount ?? 0,
      microCount: this.activeTier === 'tablet-cozy' ? 0 : (t?.microCount ?? 0),
      batchCount: t?.batchCount ?? 0,
    };
  }

  public setQualityTier(setting: QualityTierSetting): void {
    this.qualitySetting = setting;
    const target = resolveQualityTier(setting);
    if (target !== this.activeTier) {
      this.bootTier(target);
    }
  }

  public setSkyMode(mode: SkyMode): void {
    this.skyMode = mode;
    this.applySkyAppearance();
  }

  public syncProgress(state: {
    completedArenas: number[];
    unlockedPets: string[];
    unlockedDecor: string[];
    readyCheckDone: boolean;
    mosaicPixels: string;
  }): void {
    this.completedArenas = new Set(state.completedArenas);
    this.unlockedPets = new Set(state.unlockedPets);
    this.unlockedDecor = new Set(state.unlockedDecor);
    this.readyCheckDone = state.readyCheckDone;
    this.mosaicPixels = state.mosaicPixels;
    this.applyProgressToScene();
  }

  public updateMosaic(pixels: string): void {
    this.mosaicPixels = pixels;
    this.island?.easelCanvasRef.updateFromGrid(pixels);
  }

  public focusLandmark(arenaIndex: number): void {
    if (!this.island || !this.camera || !this.controls) return;
    const lm = this.island.landmarks.find((l) => l.arenaIndex === arenaIndex);
    if (!lm) return;
    this.camLerpPos = lm.cameraPos.clone();
    this.camLerpTarget = lm.cameraTarget.clone();
  }

  public resetCameraView(): void {
    this.camLerpPos = new THREE.Vector3(0, 10.2, 18.8);
    this.camLerpTarget = new THREE.Vector3(0, 1.5, 0);
  }

  public triggerFireworks(origin = new THREE.Vector3(0, 5.2, 0)): void {
    const colors = [0xf472b6, 0xc084fc, 0xfbbf24, 0x38bdf8, 0x34d399];
    if (this.activeTier === '2d-safe') {
      const w = this.fallbackCanvas?.width || 800;
      const h = this.fallbackCanvas?.height || 500;
      for (let i = 0; i < 36; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 2 + Math.random() * 5;
        this.fallbackFireworks.push({
          x: w * 0.5,
          y: h * 0.34,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 1.5,
          color: ['#f472b6', '#c084fc', '#fbbf24', '#38bdf8', '#34d399'][i % 5],
          life: 1.0,
        });
      }
      return;
    }

    if (!this.scene) return;
    const count = this.activeTier === 'tablet-cozy' ? 22 : 42;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: colors[i % colors.length] });
      const mesh = new THREE.Mesh(this.fireworkGeo, mat);
      mesh.position.copy(origin);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.75;
      const speed = 3.2 + Math.random() * 4.5;
      const vel = new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta) * speed,
        Math.cos(phi) * speed + 2.2,
        Math.sin(phi) * Math.sin(theta) * speed,
      );
      this.scene.add(mesh);
      this.fireworks.push({ mesh, vel, life: 0, maxLife: 1.2 + Math.random() * 0.5 });
    }
  }

  private teardownRenderer(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.controls?.dispose();
    this.controls = null;
    this.island?.dispose();
    this.island = null;
    this.pets = [];
    this.underMistLayers = [];
    this.waterfallPoints = [];
    this.fireworks = [];

    if (this.renderer) {
      this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
      this.renderer.domElement.removeEventListener('pointerup', this.onPointerUp);
      this.renderer.dispose();
      this.renderer = null;
    }
    if (this.fallbackCanvas) {
      this.fallbackCanvas.removeEventListener('click', this.onFallbackClick);
      this.fallbackCanvas = null;
      this.fallbackCtx = null;
    }
    this.scene = null;
    this.camera = null;
    this.container.innerHTML = '';
  }

  private bootTier(tier: ResolvedQualityTier): void {
    this.teardownRenderer();
    this.activeTier = tier;

    if (tier === '2d-safe') {
      this.init2DSafeCanvas();
      this.startLoop();
      return;
    }

    try {
      this.initThreeScene(tier);
    } catch {
      // Automatic fallback if WebGL fails -> NEVER black-screen!
      this.teardownRenderer();
      this.activeTier = '2d-safe';
      this.init2DSafeCanvas();
    }
    this.startLoop();
  }

  private initThreeScene(tier: 'ultra-4k' | 'tablet-cozy'): void {
    const width = Math.max(320, this.container.clientWidth || window.innerWidth);
    const height = Math.max(240, this.container.clientHeight || window.innerHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: tier === 'ultra-4k',
      powerPreference: tier === 'ultra-4k' ? 'high-performance' : 'low-power',
      alpha: false,
    });
    const maxDpr = tier === 'ultra-4k' ? 2 : 1.25;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    if (tier === 'ultra-4k') {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    } else {
      renderer.shadowMap.enabled = false;
    }

    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';

    // Handle context loss gracefully by falling back to 2D Safe
    renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      if (!this.disposed) {
        this.bootTier('2d-safe');
      }
    });

    this.container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    this.scene = scene;

    const aspect = width / height;
    const adaptiveFov = aspect < 1 ? Math.min(68, Math.round(44 / Math.pow(aspect, 0.48))) : 44;
    const camera = new THREE.PerspectiveCamera(adaptiveFov, aspect, 0.25, 160);
    camera.position.set(0, 10.2, 18.8);
    this.camera = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.target.set(0, 1.5, 0);
    controls.minPolarAngle = 0.35;
    controls.maxPolarAngle = Math.PI / 2 - 0.08;
    controls.minDistance = 12;
    controls.maxDistance = 32;
    controls.update();
    this.controls = controls;

    // Lighting rig (strictly <= 10 point lights — using only 1 point light + hemi + 2 directionals!)
    const hemiLight = new THREE.HemisphereLight(0xf3e8ff, 0x3b1f63, 1.15);
    scene.add(hemiLight);
    this.hemiLight = hemiLight;

    const dirLight = new THREE.DirectionalLight(0xfff5e4, 1.75);
    dirLight.position.set(14, 22, 12);
    if (tier === 'ultra-4k') {
      dirLight.castShadow = true;
      dirLight.shadow.mapSize.set(1024, 1024);
      dirLight.shadow.camera.near = 2;
      dirLight.shadow.camera.far = 55;
      dirLight.shadow.camera.left = -12;
      dirLight.shadow.camera.right = 12;
      dirLight.shadow.camera.top = 12;
      dirLight.shadow.camera.bottom = -12;
      dirLight.shadow.bias = -0.0012;
    }
    scene.add(dirLight);
    this.dirLight = dirLight;

    // Crisp lavender-rose rim light for both Ultra 4K and Tablet Cozy
    const rimLight = new THREE.DirectionalLight(0xf472b6, 0.72);
    rimLight.position.set(-14, 10, -14);
    scene.add(rimLight);
    this.rimLight = rimLight;

    const beaconLight = new THREE.PointLight(0xf472b6, 2.0, 14);
    beaconLight.position.set(0, 4.2, 0);
    scene.add(beaconLight);
    this.beaconLight = beaconLight;

    // Build Frostcrystal Island via pure-sculpt module #1
    const island = buildFrostcrystalIsland(this.mosaicPixels);
    island.telemetry.pointLightCount = 1;
    // Tablet Cozy skips micro sub-detail pass for cool 60fps on Amazon Fire Kids tablets
    if (tier === 'tablet-cozy') {
      for (const m of island.microMeshes) {
        m.visible = false;
      }
    }
    scene.add(island.group);
    this.island = island;

    // Build 6 Voxel Companion Pets via pure-sculpt module #2
    this.pets = island.petPads.map((pad) => {
      const pet = createVoxelPet(pad.petId as PetId, pad.position, pad.facingY);
      scene.add(pet.root);
      return pet;
    });

    // Atmospheric layers: 2-layer billowing under-mist cloud sea, Aurora ribbons, Daylight sunbeams, Snow sparkles, Waterfall mist
    this.buildUnderMistSea(scene, tier);
    this.buildAuroraAndSunbeams(scene, tier);
    this.buildSnowSparkles(scene, tier);
    this.buildWaterfallParticles(scene, island, tier);

    this.applySkyAppearance();
    this.applyProgressToScene();

    renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
    renderer.domElement.addEventListener('pointerup', this.onPointerUp);
  }

  private buildUnderMistSea(scene: THREE.Scene, tier: 'ultra-4k' | 'tablet-cozy'): void {
    const cloudGeo = new THREE.BoxGeometry(1, 0.55, 1);
    const layerConfigs = [
      { y: -6.4, count: tier === 'ultra-4k' ? 28 : 14, radius: 18, opacity: 0.45, color: 0xe9d5ff },
      { y: -8.6, count: tier === 'ultra-4k' ? 22 : 10, radius: 24, opacity: 0.28, color: 0xfbcfe8 },
    ];
    for (const cfg of layerConfigs) {
      const layer = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({
        color: cfg.color,
        transparent: true,
        opacity: cfg.opacity,
        depthWrite: false,
      });
      for (let i = 0; i < cfg.count; i++) {
        const ang = (i / cfg.count) * Math.PI * 2 + Math.random() * 0.4;
        const dist = 6 + Math.random() * cfg.radius;
        const puff = new THREE.Mesh(cloudGeo, mat);
        puff.position.set(Math.cos(ang) * dist, cfg.y + (Math.random() - 0.5) * 1.4, Math.sin(ang) * dist);
        const sx = 3.2 + Math.random() * 4.5;
        const sz = 2.8 + Math.random() * 4.2;
        puff.scale.set(sx, 1 + Math.random() * 1.1, sz);
        layer.add(puff);
      }
      scene.add(layer);
      this.underMistLayers.push(layer);
    }
  }

  private buildAuroraAndSunbeams(scene: THREE.Scene, tier: 'ultra-4k' | 'tablet-cozy'): void {
    // Shimmering Starlight Aurora Ribbons (Night mode) framed in sky backdrop behind island
    const aurora = new THREE.Group();
    const ribbonSpecs = [
      { radius: 22, y: 6.4, color: 0xc084fc, height: 4.8, opacity: 0.34, rotY: Math.PI * 0.95 },
      { radius: 25, y: 8.4, color: 0x34d399, height: 4.2, opacity: 0.28, rotY: Math.PI * 1.12 },
      { radius: 20, y: 5.2, color: 0xf472b6, height: 3.4, opacity: 0.26, rotY: Math.PI * 0.82 },
    ];
    const ribbonCount = tier === 'ultra-4k' ? ribbonSpecs.length : 2;
    for (let i = 0; i < ribbonCount; i++) {
      const spec = ribbonSpecs[i];
      const geo = new THREE.CylinderGeometry(
        spec.radius,
        spec.radius,
        spec.height,
        24,
        1,
        true,
        -Math.PI * 0.42,
        Math.PI * 0.84,
      );
      const mat = new THREE.MeshBasicMaterial({
        color: spec.color,
        transparent: true,
        opacity: spec.opacity,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ribbon = new THREE.Mesh(geo, mat);
      ribbon.position.y = spec.y;
      ribbon.rotation.y = spec.rotY;
      aurora.add(ribbon);
    }
    scene.add(aurora);
    this.auroraGroup = aurora;

    // Crisp Ghibli Daylight Sunbeams (Day mode)
    const sunbeams = new THREE.Group();
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xfef3c7,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beamCoords: [number, number, number][] = [
      [-6, 12, -8],
      [4, 13, -10],
      [10, 11, -5],
    ];
    for (const [bx, by, bz] of beamCoords) {
      const beam = new THREE.Mesh(new THREE.ConeGeometry(2.6, 22, 8, 1, true), beamMat);
      beam.position.set(bx, by, bz);
      beam.rotation.z = -0.34;
      beam.rotation.x = 0.18;
      sunbeams.add(beam);
    }
    scene.add(sunbeams);
    this.sunbeamGroup = sunbeams;
  }

  private buildSnowSparkles(scene: THREE.Scene, tier: 'ultra-4k' | 'tablet-cozy'): void {
    const count = tier === 'ultra-4k' ? 240 : 100;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 28;
      positions[i * 3 + 1] = Math.random() * 18 - 3;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 28;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xfff7ff,
      size: tier === 'ultra-4k' ? 0.24 : 0.28,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const points = new THREE.Points(geo, mat);
    scene.add(points);
    this.snowPoints = points;
  }

  private buildWaterfallParticles(
    scene: THREE.Scene,
    island: IslandSpec,
    tier: 'ultra-4k' | 'tablet-cozy',
  ): void {
    const perFall = tier === 'ultra-4k' ? 75 : 35;
    for (const wf of island.waterfalls) {
      const positions = new Float32Array(perFall * 3);
      for (let i = 0; i < perFall; i++) {
        const t = Math.random();
        positions[i * 3] =
          THREE.MathUtils.lerp(wf.topPos.x, wf.bottomPos.x, t) +
          (Math.random() - 0.5) * wf.width;
        positions[i * 3 + 1] = THREE.MathUtils.lerp(wf.topPos.y, wf.bottomPos.y, t);
        positions[i * 3 + 2] =
          THREE.MathUtils.lerp(wf.topPos.z, wf.bottomPos.z, t) +
          (Math.random() - 0.5) * 0.45;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.PointsMaterial({
        color: wf.color,
        size: 0.34,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
      });
      const points = new THREE.Points(geo, mat);
      scene.add(points);
      this.waterfallPoints.push({
        points,
        top: wf.topPos.clone(),
        bottom: wf.bottomPos.clone(),
        width: wf.width,
      });
    }
  }

  private applySkyAppearance(): void {
    if (!this.scene) return;
    const isDay = this.skyMode === 'day';
    const bgHex = isDay ? 0xcbe8ff : 0x1b0f3b;
    this.scene.background = new THREE.Color(bgHex);
    this.scene.fog = new THREE.FogExp2(bgHex, isDay ? 0.014 : 0.018);

    if (this.hemiLight) {
      this.hemiLight.color.setHex(isDay ? 0xffffff : 0xd8b4fe);
      this.hemiLight.groundColor.setHex(isDay ? 0xc4b5fd : 0x2e1065);
      this.hemiLight.intensity = isDay ? 1.38 : 1.05;
    }
    if (this.dirLight) {
      this.dirLight.color.setHex(isDay ? 0xfff4d6 : 0xe9d5ff);
      this.dirLight.intensity = isDay ? 1.95 : 1.25;
    }
    if (this.rimLight) {
      this.rimLight.color.setHex(isDay ? 0x38bdf8 : 0xf472b6);
      this.rimLight.intensity = isDay ? 0.65 : 0.92;
    }
    if (this.auroraGroup) this.auroraGroup.visible = !isDay;
    if (this.sunbeamGroup) this.sunbeamGroup.visible = isDay;
  }

  private applyProgressToScene(): void {
    if (!this.island) return;
    const allFiveDone = this.completedArenas.size >= 5;

    // Update spire beacons (starlight gold when arena star earned!)
    for (const lm of this.island.landmarks) {
      const mat = lm.spireEmissiveMeshRef.material as THREE.MeshStandardMaterial;
      const done =
        lm.arenaIndex === 0
          ? this.readyCheckDone
          : this.completedArenas.has(lm.arenaIndex);
      if (done) {
        mat.color.setHex(0xfbbf24);
        mat.emissive.setHex(0xfbbf24);
        mat.emissiveIntensity = 1.15;
      } else {
        mat.color.set(lm.color);
        mat.emissive.set(lm.color);
        mat.emissiveIntensity = 0.65;
      }
    }

    // Beacon beam intensity
    const beamMat = this.island.beaconBeamRef.material as THREE.MeshBasicMaterial;
    beamMat.opacity = this.readyCheckDone ? 0.44 : 0.16;
    beamMat.color.setHex(this.readyCheckDone ? 0xfbbf24 : 0xf472b6);
    if (this.beaconLight) {
      this.beaconLight.color.setHex(this.readyCheckDone ? 0xfbbf24 : 0xf472b6);
      this.beaconLight.intensity = this.readyCheckDone ? 3.2 : 1.8;
    }

    // Ignite Frostcrystal Crown when 5/5 Arena Stars are earned!
    this.island.crownGroup.visible = allFiveDone;

    // Show unlocked Sanctuary Decorations
    for (const [decorId, grp] of Object.entries(this.island.decorGroups)) {
      grp.visible = this.unlockedDecor.has(decorId);
    }

    // Show unlocked Companion Pets
    for (const pet of this.pets) {
      pet.root.visible = this.unlockedPets.has(pet.id);
    }

    // Update 3D Mosaic Easel
    this.island.easelCanvasRef.updateFromGrid(this.mosaicPixels);
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
    // User manual drag cancels any active camera auto-lerp
    this.camLerpPos = null;
    this.camLerpTarget = null;
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.renderer || !this.camera || !this.island) return;
    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (dist > 8) return; // Dragging orbit, not tapping

    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);

    // 1) Check pets first for instant tap-chirp!
    const petTargets = this.pets.filter((p) => p.root.visible).map((p) => p.hitCollider);
    const petHits = this.raycaster.intersectObjects(petTargets, false);
    if (petHits.length > 0) {
      const petId = petHits[0].object.userData.petId as PetId;
      const pet = this.pets.find((p) => p.id === petId);
      if (pet) {
        pet.triggerChirp();
        this.callbacks.onTapPet(pet.id, pet.name);
        return;
      }
    }

    // 2) Check landmark spires & hit colliders
    const landmarkTargets = this.island.landmarks.flatMap((l) => [
      l.hitCollider,
      l.spireEmissiveMeshRef,
    ]);
    const hits = this.raycaster.intersectObjects(landmarkTargets, false);
    if (hits.length > 0) {
      const arenaIndex = hits[0].object.userData.arenaIndex as number;
      if (typeof arenaIndex === 'number') {
        this.focusLandmark(arenaIndex);
        this.callbacks.onSelectLandmark(arenaIndex);
      }
    }
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const width = Math.max(320, this.container.clientWidth || window.innerWidth);
    const height = Math.max(240, this.container.clientHeight || window.innerHeight);

    if (this.renderer && this.camera) {
      const aspect = width / height;
      this.camera.aspect = aspect;
      this.camera.fov = aspect < 1 ? Math.min(68, Math.round(44 / Math.pow(aspect, 0.48))) : 44;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(width, height);
    }
    if (this.fallbackCanvas) {
      this.fallbackCanvas.width = width;
      this.fallbackCanvas.height = height;
    }
  };

  // =========================================================================
  // 2D SAFE FALLBACK CANVAS — Charming 2.5D Illustrated Floating Island
  // =========================================================================
  private init2DSafeCanvas(): void {
    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.cursor = 'pointer';
    canvas.width = Math.max(320, this.container.clientWidth || window.innerWidth);
    canvas.height = Math.max(240, this.container.clientHeight || window.innerHeight);
    canvas.addEventListener('click', this.onFallbackClick);
    this.container.appendChild(canvas);
    this.fallbackCanvas = canvas;
    this.fallbackCtx = canvas.getContext('2d');
  }

  private onFallbackClick = (e: MouseEvent): void => {
    if (!this.fallbackCanvas) return;
    const rect = this.fallbackCanvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * this.fallbackCanvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * this.fallbackCanvas.height;
    for (const spot of this.fallbackHotspots) {
      if (Math.hypot(x - spot.x, y - spot.y) <= spot.r + 12) {
        this.callbacks.onSelectLandmark(spot.arenaIndex);
        return;
      }
    }
  };

  private render2DSafe(dt: number): void {
    const ctx = this.fallbackCtx;
    const canvas = this.fallbackCanvas;
    if (!ctx || !canvas) return;
    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.54;
    const scale = Math.min(w / 920, h / 600);
    const isDay = this.skyMode === 'day';

    // Sky gradient
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    if (isDay) {
      grad.addColorStop(0, '#7dd3fc');
      grad.addColorStop(0.6, '#e0f2fe');
      grad.addColorStop(1, '#ede9fe');
    } else {
      grad.addColorStop(0, '#170a35');
      grad.addColorStop(0.55, '#311564');
      grad.addColorStop(1, '#4c1d95');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Aurora ribbons or sunbeams
    if (!isDay) {
      ctx.save();
      ctx.globalAlpha = 0.25;
      for (let r = 0; r < 2; r++) {
        ctx.fillStyle = r === 0 ? '#c084fc' : '#34d399';
        ctx.beginPath();
        ctx.moveTo(0, h * 0.22 + r * 35);
        for (let x = 0; x <= w; x += 60) {
          ctx.lineTo(x, h * 0.2 + r * 32 + Math.sin(x * 0.01 + this.elapsed + r) * 26);
        }
        ctx.lineTo(w, 0);
        ctx.lineTo(0, 0);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    } else {
      ctx.fillStyle = 'rgba(254, 240, 138, 0.45)';
      ctx.beginPath();
      ctx.arc(w * 0.84, h * 0.18, 48 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Floating snow sparkles
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    for (let i = 0; i < 36; i++) {
      const sx = ((i * 97 + this.elapsed * 18) % w);
      const sy = ((i * 61 + this.elapsed * 26) % h);
      ctx.fillRect(sx, sy, 3, 3);
    }

    // Island rock underside polygon
    const bob = Math.sin(this.elapsed * 1.4) * 5 * scale;
    const iy = cy + bob;
    ctx.fillStyle = '#4c2c7a';
    ctx.beginPath();
    ctx.moveTo(cx - 290 * scale, iy + 18 * scale);
    ctx.lineTo(cx + 290 * scale, iy + 18 * scale);
    ctx.lineTo(cx + 125 * scale, iy + 145 * scale);
    ctx.lineTo(cx, iy + 195 * scale);
    ctx.lineTo(cx - 125 * scale, iy + 145 * scale);
    ctx.closePath();
    ctx.fill();

    // Cascading waterfall ribbons
    ctx.fillStyle = 'rgba(125, 211, 252, 0.75)';
    ctx.fillRect(cx + 215 * scale, iy + 22 * scale, 22 * scale, 150 * scale);
    ctx.fillRect(cx - 245 * scale, iy + 22 * scale, 18 * scale, 135 * scale);

    // Snow meadow top ellipse
    ctx.fillStyle = '#f4f1ff';
    ctx.beginPath();
    ctx.ellipse(cx, iy + 12 * scale, 300 * scale, 95 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#c4b5fd';
    ctx.lineWidth = 4 * scale;
    ctx.stroke();

    // Mini 16x16 mosaic easel preview on left side
    const ex = cx - 195 * scale;
    const ey = iy + 10 * scale;
    const es = 48 * scale;
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(ex - 4, ey - 4, es + 8, es + 8);
    const cell = es / 16;
    for (let i = 0; i < 256; i++) {
      const pi = parseInt(this.mosaicPixels.charAt(i) || '0', 10);
      ctx.fillStyle = MOSAIC_PALETTE[pi] ?? '#fff';
      ctx.fillRect(ex + (i % 16) * cell, ey + Math.floor(i / 16) * cell, cell + 0.5, cell + 0.5);
    }

    // Clickable landmarks
    const nodes = [
      { arenaIndex: 0, dx: 0, dy: -22, label: 'Beacon', icon: '✨', color: '#f472b6' },
      { arenaIndex: 1, dx: -170, dy: -46, label: '1. Forge', icon: '⚒️', color: '#c084fc' },
      { arenaIndex: 2, dx: 145, dy: -60, label: '2. Clock', icon: '🕰️', color: '#fbbf24' },
      { arenaIndex: 3, dx: 205, dy: 12, label: '3. Quarry', icon: '⛏️', color: '#38bdf8' },
      { arenaIndex: 4, dx: 95, dy: 55, label: '4. Dome', icon: '🦋', color: '#34d399' },
      { arenaIndex: 5, dx: -125, dy: 45, label: '5. Cabin', icon: '🎨', color: '#f472b6' },
    ];
    this.fallbackHotspots = [];
    for (const n of nodes) {
      const nx = cx + n.dx * scale;
      const ny = iy + n.dy * scale;
      const done =
        n.arenaIndex === 0 ? this.readyCheckDone : this.completedArenas.has(n.arenaIndex);
      const r = 30 * scale;
      this.fallbackHotspots.push({
        arenaIndex: n.arenaIndex,
        x: nx,
        y: ny,
        r,
        label: n.label,
        icon: n.icon,
        color: n.color,
      });

      ctx.fillStyle = done ? '#fbbf24' : n.color;
      ctx.beginPath();
      ctx.arc(nx, ny, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.font = `${Math.round(22 * scale)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(n.icon, nx, ny);

      ctx.fillStyle = isDay ? '#2e1065' : '#ffffff';
      ctx.font = `700 ${Math.max(11, Math.round(13 * scale))}px sans-serif`;
      ctx.fillText(done ? `⭐ ${n.label}` : n.label, nx, ny + r + 14 * scale);
    }

    // Hopping unlocked pets
    const petEmojis: Record<string, string> = {
      pip: '🦊',
      mochi: '🦎',
      luna: '🦉',
      waddles: '🐧',
      clover: '🐰',
      sparkle: '🐉',
    };
    const petsArr = Array.from(this.unlockedPets);
    petsArr.forEach((pid, idx) => {
      const px = cx - 90 * scale + idx * 38 * scale;
      const hop = Math.abs(Math.sin(this.elapsed * 3.5 + idx)) * 10 * scale;
      const py = iy + 20 * scale - hop;
      ctx.font = `${Math.round(22 * scale)}px sans-serif`;
      ctx.fillText(petEmojis[pid] ?? '✨', px, py);
    });

    // Frostcrystal Crown at 5/5 stars
    if (this.completedArenas.size >= 5) {
      ctx.font = `${Math.round(44 * scale)}px sans-serif`;
      ctx.fillText('👑', cx, iy - 108 * scale + Math.sin(this.elapsed * 3) * 6);
    }

    // 2D fireworks
    for (let i = this.fallbackFireworks.length - 1; i >= 0; i--) {
      const fw = this.fallbackFireworks[i];
      fw.x += fw.vx;
      fw.y += fw.vy;
      fw.vy += 0.12;
      fw.life -= dt * 0.9;
      if (fw.life <= 0) {
        this.fallbackFireworks.splice(i, 1);
        continue;
      }
      ctx.globalAlpha = Math.max(0, fw.life);
      ctx.fillStyle = fw.color;
      ctx.fillRect(fw.x, fw.y, 6, 6);
      ctx.globalAlpha = 1;
    }
  }

  private startLoop(): void {
    this.lastTime = performance.now();
    const tick = (now: number) => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - this.lastTime) / 1000);
      this.lastTime = now;
      this.elapsed += dt;

      if (this.activeTier === '2d-safe') {
        this.render2DSafe(dt);
        return;
      }

      this.updateThreeScene(dt);
      if (this.renderer && this.scene && this.camera) {
        this.renderer.render(this.scene, this.camera);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private updateThreeScene(dt: number): void {
    // Camera smooth focus lerp
    if (this.camera && this.controls && this.camLerpPos && this.camLerpTarget) {
      const t = Math.min(1, dt * 4.5);
      this.camera.position.lerp(this.camLerpPos, t);
      this.controls.target.lerp(this.camLerpTarget, t);
      if (this.camera.position.distanceTo(this.camLerpPos) < 0.08) {
        this.camLerpPos = null;
        this.camLerpTarget = null;
      }
    }
    this.controls?.update();

    if (this.island) {
      // Gently hover & spin landmark spires
      for (let i = 0; i < this.island.landmarks.length; i++) {
        const lm = this.island.landmarks[i];
        lm.spireEmissiveMeshRef.rotation.y += dt * 1.1;
        lm.spireEmissiveMeshRef.position.y = Math.sin(this.elapsed * 2.4 + i) * 0.16;
      }

      // Real-time animated Frost-Clock hands!
      const now = new Date();
      const mins = now.getMinutes() + now.getSeconds() / 60;
      const hrs = (now.getHours() % 12) + mins / 60;
      this.island.clockHands.minutePivot.rotation.z = -(mins / 60) * Math.PI * 2;
      this.island.clockHands.hourPivot.rotation.z = -(hrs / 12) * Math.PI * 2;

      // Floating Frostcrystal Crown rotation & gentle float
      if (this.island.crownGroup.visible) {
        this.island.crownGroup.rotation.y += dt * 0.75;
        this.island.crownGroup.position.y = 7.2 + Math.sin(this.elapsed * 2.2) * 0.28;
      }
    }

    // Companion Pets idle hop / blink / tap-chirp / synchronized 5-star celebration
    const allFive = this.completedArenas.size >= 5;
    for (const pet of this.pets) {
      updateVoxelPetAnimation(pet, dt, this.elapsed, allFive);
    }

    // Billowing 2-layer under-mist cloud sea
    this.underMistLayers.forEach((layer, idx) => {
      layer.rotation.y += dt * (idx === 0 ? 0.025 : -0.018);
    });

    // Shimmering Aurora ribbons
    if (this.auroraGroup && this.auroraGroup.visible) {
      this.auroraGroup.rotation.y += dt * 0.035;
      this.auroraGroup.children.forEach((ribbon, idx) => {
        ribbon.position.y = 5.6 + idx * 1.5 + Math.sin(this.elapsed * 0.9 + idx) * 0.5;
      });
    }

    // Floating snow sparkles
    if (this.snowPoints) {
      const posAttr = this.snowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        let y = posAttr.getY(i) - dt * 0.75;
        if (y < -4) y = 14;
        posAttr.setY(i, y);
      }
      posAttr.needsUpdate = true;
      this.snowPoints.rotation.y += dt * 0.03;
    }

    // Cascading waterfall mist particles
    for (const wf of this.waterfallPoints) {
      const posAttr = wf.points.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        let y = posAttr.getY(i) - dt * 3.8;
        if (y < wf.bottom.y) {
          y = wf.top.y;
          posAttr.setX(i, wf.top.x + (Math.random() - 0.5) * wf.width);
          posAttr.setZ(i, wf.top.z + (Math.random() - 0.5) * 0.45);
        }
        posAttr.setY(i, y);
      }
      posAttr.needsUpdate = true;
    }

    // Celebration 3D fireworks
    if (this.scene && this.fireworks.length > 0) {
      for (let i = this.fireworks.length - 1; i >= 0; i--) {
        const fw = this.fireworks[i];
        fw.life += dt;
        if (fw.life >= fw.maxLife) {
          this.scene.remove(fw.mesh);
          (fw.mesh.material as THREE.Material).dispose();
          this.fireworks.splice(i, 1);
          continue;
        }
        fw.vel.y -= 6.8 * dt;
        fw.mesh.position.addScaledVector(fw.vel, dt);
        const s = Math.max(0.05, 1 - fw.life / fw.maxLife);
        fw.mesh.scale.setScalar(s);
      }
    }
  }

  public dispose(): void {
    this.disposed = true;
    window.removeEventListener('resize', this.handleResize);
    this.resizeObserver?.disconnect();
    this.teardownRenderer();
    this.fireworkGeo.dispose();
  }
}
