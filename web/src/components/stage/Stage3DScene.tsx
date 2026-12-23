import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Flame,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Users,
  Wind,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AirQualityBundle, CityId } from '../../types/airQuality';
import { CITY_BRAND_COLORS, getAqiStyle } from '../../lib/aqiScale';
import { shouldIgnoreModeShortcut } from '../../lib/navigation';
import {
  buildStoryChapters,
  buildTimelapseFrames,
  CITY_IDS,
  computePopulationRingRadius,
  formatViNumber,
  stepChapterId,
  TIMELAPSE_BOOKMARKS,
  type CityTowerSnapshot,
  type HeroStatItem,
  type ParticleSpectrumMode,
  type StoryChapterId,
} from '../../lib/stageStory';
import {
  ARCHIPELAGO_MARKERS,
  CITY_STAGE_POSITIONS,
  PHU_QUOC_OUTLINE_XZ,
  VIETNAM_OUTLINE_XZ,
} from '../three/vietnamGeo';
import { createGlowParticleTexture } from '../three/textureUtils';

export type { StoryChapterId } from '../../lib/stageStory';

export interface Stage3DSceneProps {
  bundle: AirQualityBundle;
  initialChapter?: StoryChapterId;
  /** True when Webcam AR or Air Ninja overlay is open: halts WebGL RAF loop for 60 FPS stability */
  suspended?: boolean;
}

const PARTICLES_PER_CITY = 840;
const TOTAL_POLLUTION_PARTICLES = PARTICLES_PER_CITY * CITY_IDS.length; // 2,520 city storm particles
const NEAR_FIELD_DUST_COUNT = 480; // Continuous close-up dust visible when zooming in
const DISPERSION_PARTICLE_QUOTA = 240; // Haiphong particles streaming to Hanoi in Ch3 & 05/2023 Timelapse
const MAX_TOWER_HEIGHT = 6.7;
const MIN_TOWER_HEIGHT = 1.15;

type TimelapseSpeed = 1 | 2 | 4;
const TIMELAPSE_SPEED_MS: Record<TimelapseSpeed, number> = {
  1: 780,
  2: 400,
  4: 200,
};

interface ActiveStageVisualState {
  id: string;
  spectrumMode: ParticleSpectrumMode;
  dispersionActive: boolean;
  snapshots: Record<CityId, CityTowerSnapshot>;
  accentHex: string;
}

function heightNormToUnits(norm: number): number {
  return MIN_TOWER_HEIGHT + Math.max(0, Math.min(1, norm)) * (MAX_TOWER_HEIGHT - MIN_TOWER_HEIGHT);
}

function buildLandShape(
  coords: ReadonlyArray<{ x: number; z: number }>,
): THREE.Shape {
  const shape = new THREE.Shape();
  coords.forEach((pt, idx) => {
    if (idx === 0) shape.moveTo(pt.x, pt.z);
    else shape.lineTo(pt.x, pt.z);
  });
  shape.closePath();
  return shape;
}

function getStatToneClass(tone: HeroStatItem['tone']): string {
  switch (tone) {
    case 'emerald':
      return 'text-emerald-300';
    case 'amber':
      return 'text-amber-300';
    case 'orange':
      return 'text-orange-300';
    case 'red':
      return 'text-red-400';
    case 'purple':
      return 'text-purple-300';
    case 'sky':
      return 'text-sky-300';
    default:
      return 'text-slate-100';
  }
}

function disposeThreeSceneResources(scene: THREE.Scene): void {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();
  const disposedTexs = new Set<THREE.Texture>();

  scene.traverse((obj) => {
    const renderable = obj as THREE.Object3D & {
      geometry?: THREE.BufferGeometry;
      material?: THREE.Material | THREE.Material[];
    };

    if (renderable.geometry && !disposedGeos.has(renderable.geometry)) {
      renderable.geometry.dispose();
      disposedGeos.add(renderable.geometry);
    }

    if (renderable.material) {
      const mats = Array.isArray(renderable.material)
        ? renderable.material
        : [renderable.material];
      for (const mat of mats) {
        if (!mat || disposedMats.has(mat)) continue;
        const matRecord = mat as unknown as Record<string, unknown>;
        for (const value of Object.values(matRecord)) {
          if (value instanceof THREE.Texture && !disposedTexs.has(value)) {
            value.dispose();
            disposedTexs.add(value);
          }
        }
        mat.dispose();
        disposedMats.add(mat);
      }
    }
  });

  scene.clear();
}

export function Stage3DScene({
  bundle,
  initialChapter = 'overview',
  suspended = false,
}: Stage3DSceneProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const stageWrapperRef = useRef<HTMLDivElement>(null);
  const labelRefs = useRef<Record<CityId, HTMLButtonElement | null>>({
    Hanoi: null,
    Haiphong: null,
    'Ho Chi Minh City': null,
  });

  const chapters = useMemo(() => buildStoryChapters(bundle), [bundle]);
  const timelapseFrames = useMemo(() => buildTimelapseFrames(bundle), [bundle]);

  const [chapterId, setChapterId] = useState<StoryChapterId>(initialChapter);
  // 360° camera auto-orbit (default ON); particle/dust animations ALWAYS run continuously!
  const [autoRotate, setAutoRotate] = useState(true);
  const [timelapseMode, setTimelapseMode] = useState(false);
  const [timelapsePlaying, setTimelapsePlaying] = useState(false);
  const [timelapseIdx, setTimelapseIdx] = useState(0);
  const [timelapseSpeed, setTimelapseSpeed] = useState<TimelapseSpeed>(1);
  const [webglError, setWebglError] = useState(false);
  const [cameraNonce, setCameraNonce] = useState(0);
  const [chapterAnnouncement, setChapterAnnouncement] = useState('');
  const [mobileInfoExpanded, setMobileInfoExpanded] = useState(false);

  // Sync external chapter jumps (e.g. from Data Lab or Command Palette)
  useEffect(() => {
    setTimelapseMode(false);
    setTimelapsePlaying(false);
    setChapterId(initialChapter);
    setCameraNonce((n) => n + 1);
  }, [initialChapter]);

  const activeChapter = useMemo(
    () => chapters.find((chap) => chap.id === chapterId) ?? chapters[0],
    [chapters, chapterId],
  );

  const safeTimelapseIdx =
    timelapseFrames.length > 0
      ? Math.max(0, Math.min(timelapseIdx, timelapseFrames.length - 1))
      : 0;
  const activeTimelapseFrame = timelapseFrames[safeTimelapseIdx] ?? null;

  // Unified visual state driving 3D towers, dust storms, and floating pins (Chapter OR Time-Lapse)
  const activeVisualState = useMemo<ActiveStageVisualState>(() => {
    if (timelapseMode && activeTimelapseFrame) {
      return {
        id: `timelapse-${activeTimelapseFrame.ym}`,
        spectrumMode: activeTimelapseFrame.dispersionActive
          ? 'dispersion'
          : 'aqi',
        dispersionActive: activeTimelapseFrame.dispersionActive,
        snapshots: activeTimelapseFrame.snapshots,
        accentHex: getAqiStyle(activeTimelapseFrame.dominantAqi).hex,
      };
    }
    return {
      id: activeChapter.id,
      spectrumMode: activeChapter.spectrumMode,
      dispersionActive: activeChapter.dispersionActive,
      snapshots: activeChapter.snapshots,
      accentHex: activeChapter.heroAccentHex,
    };
  }, [timelapseMode, activeTimelapseFrame, activeChapter]);

  // Timelapse 43-month continuous playback loop
  useEffect(() => {
    if (
      !timelapseMode ||
      !timelapsePlaying ||
      suspended ||
      timelapseFrames.length <= 1
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      setTimelapseIdx((prev) => (prev + 1) % timelapseFrames.length);
    }, TIMELAPSE_SPEED_MS[timelapseSpeed]);

    return () => window.clearInterval(timer);
  }, [
    timelapseMode,
    timelapsePlaying,
    timelapseSpeed,
    suspended,
    timelapseFrames.length,
  ]);

  const selectChapter = useCallback(
    (nextId: StoryChapterId) => {
      setTimelapseMode(false);
      setTimelapsePlaying(false);
      setChapterId(nextId);
      setCameraNonce((n) => n + 1);
      const next = chapters.find((c) => c.id === nextId);
      if (next) {
        setChapterAnnouncement(`Chương ${next.index + 1}: ${next.title}`);
      }
    },
    [chapters],
  );

  const toggleTimelapsePlayback = useCallback(() => {
    if (timelapseFrames.length === 0) return;
    if (!timelapseMode) {
      setTimelapseMode(true);
      setTimelapsePlaying(true);
      setChapterAnnouncement('Đã bật trình phát Time-Lapse 3D 2022–2026.');
      return;
    }
    setTimelapsePlaying((prev) => {
      const next = !prev;
      setChapterAnnouncement(
        next ? 'Đang phát Time-Lapse 3D.' : 'Đã tạm dừng Time-Lapse 3D.',
      );
      return next;
    });
  }, [timelapseFrames.length, timelapseMode]);

  const jumpTimelapseYm = useCallback(
    (ym: string) => {
      const foundIdx = timelapseFrames.findIndex((f) => f.ym === ym);
      if (foundIdx >= 0) {
        setTimelapseMode(true);
        setTimelapsePlaying(false);
        setTimelapseIdx(foundIdx);
        setChapterAnnouncement(
          `Time-Lapse 3D: ${timelapseFrames[foundIdx].monthLabelVi}`,
        );
      }
    },
    [timelapseFrames],
  );

  const stepTimelapseMonth = useCallback(
    (delta: -1 | 1) => {
      if (timelapseFrames.length === 0) return;
      setTimelapseMode(true);
      setTimelapsePlaying(false);
      setTimelapseIdx((prev) => {
        const next =
          (prev + delta + timelapseFrames.length) % timelapseFrames.length;
        setChapterAnnouncement(
          `Time-Lapse 3D: ${timelapseFrames[next].monthLabelVi}`,
        );
        return next;
      });
    },
    [timelapseFrames],
  );

  // Keyboard navigation: ArrowLeft / ArrowRight (Chapters or Timelapse months), Space/T (Timelapse)
  useEffect(() => {
    if (suspended) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        shouldIgnoreModeShortcut(event.target) ||
        document.querySelector('dialog[open]')
      ) {
        return;
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        if (timelapseMode) {
          stepTimelapseMonth(1);
        } else {
          setChapterId((prev) => {
            const nextId = stepChapterId(prev, 1);
            const next = chapters.find((c) => c.id === nextId);
            if (next) {
              setChapterAnnouncement(`Chương ${next.index + 1}: ${next.title}`);
            }
            return nextId;
          });
          setCameraNonce((n) => n + 1);
        }
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        if (timelapseMode) {
          stepTimelapseMonth(-1);
        } else {
          setChapterId((prev) => {
            const nextId = stepChapterId(prev, -1);
            const next = chapters.find((c) => c.id === nextId);
            if (next) {
              setChapterAnnouncement(`Chương ${next.index + 1}: ${next.title}`);
            }
            return nextId;
          });
          setCameraNonce((n) => n + 1);
        }
      } else if (event.key.toLowerCase() === 't') {
        event.preventDefault();
        toggleTimelapsePlayback();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    chapters,
    stepTimelapseMonth,
    suspended,
    timelapseMode,
    toggleTimelapsePlayback,
  ]);

  // Mutable refs read inside WebGL animation loop without recreating Three.js
  const activeVisualRef = useRef(activeVisualState);
  const autoRotateRef = useRef(autoRotate);
  const suspendedRef = useRef(suspended);
  const zoomActionRef = useRef<((factor: number) => void) | null>(null);
  const renderLoopControlRef = useRef<{
    pause: () => void;
    resume: () => void;
  } | null>(null);
  const flyRequestRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: true,
    pos: new THREE.Vector3(...activeChapter.cameraPos),
    target: new THREE.Vector3(...activeChapter.cameraTarget),
  });

  activeVisualRef.current = activeVisualState;
  autoRotateRef.current = autoRotate;
  suspendedRef.current = suspended;

  // Hard pause / resume the Three.js RAF loop whenever Webcam AR or Air Ninja overlay opens/closes
  useEffect(() => {
    if (suspended) {
      renderLoopControlRef.current?.pause();
    } else {
      renderLoopControlRef.current?.resume();
    }
  }, [suspended]);

  useEffect(() => {
    if (timelapseMode) {
      return;
    }
    flyRequestRef.current = {
      active: true,
      pos: new THREE.Vector3(...activeChapter.cameraPos),
      target: new THREE.Vector3(...activeChapter.cameraTarget),
    };
  }, [activeChapter, cameraNonce, timelapseMode]);

  // Main Three.js 3D Hologram Engine with absolute cleanup on unmount
  useEffect(() => {
    const container = mountRef.current;
    const wrapper = stageWrapperRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(true);
      return;
    }

    const width = container.clientWidth || 1024;
    const height = container.clientHeight || 620;
    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, window.innerWidth < 768 ? 1.5 : 2),
    );
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#050914');
    scene.fog = new THREE.FogExp2(0x050914, 0.0165);

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 160);
    camera.position.set(...flyRequestRef.current.pos.toArray());

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.055;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minPolarAngle = 0.14;
    controls.minDistance = 2.6;
    controls.maxDistance = 30;
    controls.target.set(...flyRequestRef.current.target.toArray());
    controls.update();

    const onControlStart = () => {
      flyRequestRef.current.active = false;
    };
    controls.addEventListener('start', onControlStart);

    // Smooth programmatic zoom in/out helper keeping dust swirling vividly around the focus target
    zoomActionRef.current = (factor: number) => {
      const offset = camera.position.clone().sub(controls.target);
      const nextDist = Math.max(
        controls.minDistance,
        Math.min(controls.maxDistance, offset.length() * factor),
      );
      offset.setLength(nextDist);
      flyRequestRef.current = {
        active: true,
        pos: controls.target.clone().add(offset),
        target: controls.target.clone(),
      };
    };

    // Atmospheric Lighting
    const hemiLight = new THREE.HemisphereLight('#7dd3fc', '#0b1120', 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#e2e8f0', 1.05);
    keyLight.position.set(12, 18, 10);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#38bdf8', 0.65);
    rimLight.position.set(-14, 9, -12);
    scene.add(rimLight);

    // Holographic Ground Grid + Concentric Radar Rings + North–South Axis Spine
    const gridHelper = new THREE.GridHelper(46, 46, '#1e3a5f', '#0d1b33');
    gridHelper.position.y = -0.02;
    scene.add(gridHelper);

    const radarRingMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.12,
      side: THREE.DoubleSide,
    });
    for (const r of [6.5, 11.2, 16.0]) {
      const ringGeo = new THREE.RingGeometry(r - 0.03, r + 0.03, 96);
      ringGeo.rotateX(-Math.PI / 2);
      const ring = new THREE.Mesh(ringGeo, radarRingMat);
      ring.position.y = 0.01;
      scene.add(ring);
    }

    // North-South Axis Spine Line (runs from North -Z to South +Z)
    const nsAxisGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0.1, 0.05, -9.8),
      new THREE.Vector3(0.1, 0.05, 9.8),
    ]);
    const nsAxisMat = new THREE.LineDashedMaterial({
      color: '#38bdf8',
      dashSize: 0.45,
      gapSize: 0.3,
      transparent: true,
      opacity: 0.36,
    });
    const nsAxisLine = new THREE.Line(nsAxisGeo, nsAxisMat);
    nsAxisLine.computeLineDistances();
    scene.add(nsAxisLine);

    // Extruded Stylized Vietnam Mainland & Phu Quoc Relief
    const landMat = new THREE.MeshStandardMaterial({
      color: '#0f1c34',
      emissive: '#081529',
      emissiveIntensity: 0.55,
      roughness: 0.52,
      metalness: 0.38,
    });
    const outlineMat = new THREE.LineBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.72,
    });

    const addLandmass = (coords: ReadonlyArray<{ x: number; z: number }>) => {
      const shape = buildLandShape(coords);
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.24,
        bevelEnabled: true,
        bevelThickness: 0.045,
        bevelSize: 0.045,
        bevelSegments: 2,
      });
      geo.rotateX(Math.PI / 2);
      geo.translate(0, 0.24, 0);
      scene.add(new THREE.Mesh(geo, landMat));

      const linePts = coords.map((p) => new THREE.Vector3(p.x, 0.3, p.z));
      const lineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
      scene.add(new THREE.LineLoop(lineGeo, outlineMat));
    };

    addLandmass(VIETNAM_OUTLINE_XZ);
    addLandmass(PHU_QUOC_OUTLINE_XZ);

    // Subtle Archipelago Markers (Hoàng Sa, Trường Sa)
    const islandMarkerGeo = new THREE.OctahedronGeometry(0.14, 0);
    const islandMarkerMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.72,
    });
    for (const marker of ARCHIPELAGO_MARKERS) {
      const m = new THREE.Mesh(islandMarkerGeo, islandMarkerMat);
      m.position.set(marker.pos.x, 0.28, marker.pos.z);
      scene.add(m);
    }

    // Shared procedural glow particle texture (no external file path required)
    const glowTex = createGlowParticleTexture();

    // Subtle Ambient Deep Sky Dust
    const skyStarCount = 420;
    const skyStarPos = new Float32Array(skyStarCount * 3);
    for (let i = 0; i < skyStarCount; i++) {
      skyStarPos[i * 3] = (Math.random() - 0.5) * 76;
      skyStarPos[i * 3 + 1] = 2.5 + Math.random() * 26;
      skyStarPos[i * 3 + 2] = (Math.random() - 0.5) * 76;
    }
    const skyStarGeo = new THREE.BufferGeometry();
    skyStarGeo.setAttribute('position', new THREE.BufferAttribute(skyStarPos, 3));
    const skyStarMat = new THREE.PointsMaterial({
      size: 0.2,
      map: glowTex,
      color: '#93c5fd',
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const skyStars = new THREE.Points(skyStarGeo, skyStarMat);
    skyStars.frustumCulled = false;
    scene.add(skyStars);

    // Build 3 North-South Hologram City Towers + Area-Proportional Population Rings
    interface CityRig {
      id: CityId;
      group: THREE.Group;
      coreMesh: THREE.Mesh;
      coreMat: THREE.MeshStandardMaterial;
      shellMesh: THREE.Mesh;
      shellMat: THREE.MeshPhysicalMaterial;
      wireMesh: THREE.LineSegments;
      wireMat: THREE.LineBasicMaterial;
      haloRing: THREE.Mesh;
      haloMat: THREE.MeshBasicMaterial;
      pulseRing: THREE.Mesh;
      pulseMat: THREE.MeshBasicMaterial;
      popDiscMat: THREE.MeshBasicMaterial;
      popRingMat: THREE.MeshBasicMaterial;
      popTicksGroup: THREE.Group;
      baselineRing: THREE.Mesh;
      baselineMat: THREE.MeshBasicMaterial;
      light: THREE.PointLight;
      currentHeight: number;
      currentBaselineHeight: number;
      currentColor: THREE.Color;
      currentIntensity: number;
      currentBaselineOpacity: number;
      popRadius: number;
    }

    const cityRigs = {} as Record<CityId, CityRig>;
    const initialSnaps = activeVisualRef.current.snapshots;

    for (const id of CITY_IDS) {
      const anchor = CITY_STAGE_POSITIONS[id];
      const snap = initialSnaps[id];
      const brandHex = CITY_BRAND_COLORS[id].stroke;
      const initialColor = new THREE.Color(snap.accentHex);
      const popRadius = computePopulationRingRadius(snap.population);

      const group = new THREE.Group();
      group.position.set(anchor.x, 0.3, anchor.z);
      scene.add(group);

      // 1. Population-scaled concentric holographic rings under pedestal (8.05M / 2.63M / 14.00M)
      const popDiscGeo = new THREE.CircleGeometry(popRadius, 64);
      popDiscGeo.rotateX(-Math.PI / 2);
      const popDiscMat = new THREE.MeshBasicMaterial({
        color: brandHex,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const popDisc = new THREE.Mesh(popDiscGeo, popDiscMat);
      popDisc.position.y = 0.02;
      group.add(popDisc);

      const popRingGeo = new THREE.RingGeometry(
        popRadius - 0.05,
        popRadius + 0.025,
        72,
      );
      popRingGeo.rotateX(-Math.PI / 2);
      const popRingMat = new THREE.MeshBasicMaterial({
        color: brandHex,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const popRing = new THREE.Mesh(popRingGeo, popRingMat);
      popRing.position.y = 0.035;
      group.add(popRing);

      // Subtle inner dashed tick circle rotating gently around population ring
      const popTicksGroup = new THREE.Group();
      const tickSegs = 24;
      const tickPoints: THREE.Vector3[] = [];
      const tickR = popRadius + 0.09;
      for (let i = 0; i < tickSegs; i++) {
        const a0 = (i / tickSegs) * Math.PI * 2;
        const a1 = a0 + (Math.PI * 2) / (tickSegs * 2.4);
        tickPoints.push(
          new THREE.Vector3(Math.cos(a0) * tickR, 0.04, Math.sin(a0) * tickR),
          new THREE.Vector3(Math.cos(a1) * tickR, 0.04, Math.sin(a1) * tickR),
        );
      }
      const tickGeo = new THREE.BufferGeometry().setFromPoints(tickPoints);
      const tickMat = new THREE.LineBasicMaterial({
        color: brandHex,
        transparent: true,
        opacity: 0.45,
      });
      popTicksGroup.add(new THREE.LineSegments(tickGeo, tickMat));
      group.add(popTicksGroup);

      // 2. Metallic Hexagonal Pedestal
      const pedGeo = new THREE.CylinderGeometry(0.56, 0.72, 0.16, 6);
      const pedMat = new THREE.MeshStandardMaterial({
        color: '#1e293b',
        metalness: 0.72,
        roughness: 0.28,
      });
      const pedestal = new THREE.Mesh(pedGeo, pedMat);
      pedestal.position.y = 0.08;
      group.add(pedestal);

      // 3. Inner Luminous Hologram Plasma Core
      const coreGeo = new THREE.CylinderGeometry(0.22, 0.28, 1, 16);
      coreGeo.translate(0, 0.5, 0);
      const coreMat = new THREE.MeshStandardMaterial({
        color: initialColor,
        emissive: initialColor,
        emissiveIntensity: 1.55,
        roughness: 0.22,
        metalness: 0.12,
      });
      const coreMesh = new THREE.Mesh(coreGeo, coreMat);
      coreMesh.position.y = 0.16;
      group.add(coreMesh);

      // 4. Outer Translucent Hexagonal Hologram Shell + Crisp Wireframe Edges
      const shellGeo = new THREE.CylinderGeometry(0.48, 0.56, 1, 6, 1, false);
      shellGeo.translate(0, 0.5, 0);
      const shellMat = new THREE.MeshPhysicalMaterial({
        color: initialColor,
        emissive: initialColor,
        emissiveIntensity: 0.24,
        transparent: true,
        opacity: 0.26,
        roughness: 0.15,
        metalness: 0.1,
        transmission: 0.28,
        depthWrite: false,
      });
      const shellMesh = new THREE.Mesh(shellGeo, shellMat);
      shellMesh.position.y = 0.16;
      group.add(shellMesh);

      const wireGeo = new THREE.EdgesGeometry(shellGeo);
      const wireMat = new THREE.LineBasicMaterial({
        color: initialColor,
        transparent: true,
        opacity: 0.52,
      });
      const wireMesh = new THREE.LineSegments(wireGeo, wireMat);
      wireMesh.position.y = 0.16;
      group.add(wireMesh);

      // 5. Crown Orbiting Telemetry Ring
      const haloGeo = new THREE.TorusGeometry(0.68, 0.03, 12, 48);
      const haloMat = new THREE.MeshBasicMaterial({
        color: initialColor,
        transparent: true,
        opacity: 0.85,
      });
      const haloRing = new THREE.Mesh(haloGeo, haloMat);
      haloRing.rotation.x = Math.PI / 2 - 0.26;
      group.add(haloRing);

      // 6. Ground Expanding AQI Pulse Ring
      const pulseGeo = new THREE.RingGeometry(0.76, 0.86, 48);
      pulseGeo.rotateX(-Math.PI / 2);
      const pulseMat = new THREE.MeshBasicMaterial({
        color: initialColor,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const pulseRing = new THREE.Mesh(pulseGeo, pulseMat);
      pulseRing.position.y = 0.06;
      group.add(pulseRing);

      // 7. 2024 Ghost Baseline Reference Ring (illuminates in Chapter 5 to highlight 2025 surge)
      const baselineGeo = new THREE.TorusGeometry(0.62, 0.025, 10, 48);
      baselineGeo.rotateX(Math.PI / 2);
      const baselineMat = new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        transparent: true,
        opacity: 0,
      });
      const baselineRing = new THREE.Mesh(baselineGeo, baselineMat);
      baselineRing.position.y = 1.8;
      group.add(baselineRing);

      // 8. Local Colored Glow PointLight
      const light = new THREE.PointLight(initialColor, 5.2, 11.5, 1.8);
      light.position.set(0, 2.8, 0);
      group.add(light);

      const startH = heightNormToUnits(snap.heightNorm);
      coreMesh.scale.y = startH;
      shellMesh.scale.y = startH + 0.22;
      wireMesh.scale.y = startH + 0.22;

      cityRigs[id] = {
        id,
        group,
        coreMesh,
        coreMat,
        shellMesh,
        shellMat,
        wireMesh,
        wireMat,
        haloRing,
        haloMat,
        pulseRing,
        pulseMat,
        popDiscMat,
        popRingMat,
        popTicksGroup,
        baselineRing,
        baselineMat,
        light,
        currentHeight: startH,
        currentBaselineHeight: startH * 0.85,
        currentColor: initialColor.clone(),
        currentIntensity: snap.particleIntensity,
        currentBaselineOpacity: 0,
        popRadius,
      };
    }

    // Atmospheric Wind Corridor Arcs + Dedicated HP -> HN Dispersion Plume Arc (Chapter 3)
    const hpPos = CITY_STAGE_POSITIONS.Haiphong;
    const hnPos = CITY_STAGE_POSITIONS.Hanoi;
    const hcmPos = CITY_STAGE_POSITIONS['Ho Chi Minh City'];

    const dispersionCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(hpPos.x, 3.6, hpPos.z),
      new THREE.Vector3((hpPos.x + hnPos.x) / 2 + 0.15, 5.1, (hpPos.z + hnPos.z) / 2 - 0.35),
      new THREE.Vector3(hnPos.x, 3.1, hnPos.z),
    ]);
    const dispersionLineGeo = new THREE.BufferGeometry().setFromPoints(
      dispersionCurve.getPoints(48),
    );
    const dispersionLineMat = new THREE.LineBasicMaterial({
      color: '#c084fc',
      transparent: true,
      opacity: 0.18,
    });
    scene.add(new THREE.Line(dispersionLineGeo, dispersionLineMat));

    const northSouthArc = new THREE.CatmullRomCurve3([
      new THREE.Vector3(hnPos.x, 0.85, hnPos.z),
      new THREE.Vector3(0.2, 4.3, 0.1),
      new THREE.Vector3(hcmPos.x, 0.85, hcmPos.z),
    ]);
    const nsArcLineGeo = new THREE.BufferGeometry().setFromPoints(
      northSouthArc.getPoints(56),
    );
    const nsArcLineMat = new THREE.LineBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.24,
    });
    scene.add(new THREE.Line(nsArcLineGeo, nsArcLineMat));

    // Unified 2,520-Particle Dynamic Pollution System (THREE.Points with per-vertex colors)
    const particlePositions = new Float32Array(TOTAL_POLLUTION_PARTICLES * 3);
    const particleColors = new Float32Array(TOTAL_POLLUTION_PARTICLES * 3);

    // Seed metadata per particle
    const pCityIdx = new Uint8Array(TOTAL_POLLUTION_PARTICLES);
    const pSlotNorm = new Float32Array(TOTAL_POLLUTION_PARTICLES);
    const pBaseAngle = new Float32Array(TOTAL_POLLUTION_PARTICLES);
    const pRadiusNorm = new Float32Array(TOTAL_POLLUTION_PARTICLES);
    const pHeightNorm = new Float32Array(TOTAL_POLLUTION_PARTICLES);
    const pSpeedSeed = new Float32Array(TOTAL_POLLUTION_PARTICLES);
    const pShadeSeed = new Float32Array(TOTAL_POLLUTION_PARTICLES);
    const pPlumeOffset = new Float32Array(TOTAL_POLLUTION_PARTICLES * 2); // lateral/vertical spread for HP->HN plume

    for (let c = 0; c < CITY_IDS.length; c++) {
      const cityId = CITY_IDS[c];
      const anchor = CITY_STAGE_POSITIONS[cityId];
      for (let local = 0; local < PARTICLES_PER_CITY; local++) {
        const idx = c * PARTICLES_PER_CITY + local;
        const slotNorm = local / PARTICLES_PER_CITY;
        const angle = Math.random() * Math.PI * 2;
        const radiusNorm = 0.28 + Math.random() * 1.25;
        const hNorm = Math.random();

        pCityIdx[idx] = c;
        pSlotNorm[idx] = slotNorm;
        pBaseAngle[idx] = angle;
        pRadiusNorm[idx] = radiusNorm;
        pHeightNorm[idx] = hNorm;
        pSpeedSeed[idx] = 0.65 + Math.random() * 0.75;
        pShadeSeed[idx] = 0.78 + Math.random() * 0.34;
        pPlumeOffset[idx * 2] = (Math.random() - 0.5) * 0.95;
        pPlumeOffset[idx * 2 + 1] = (Math.random() - 0.5) * 0.85;

        particlePositions[idx * 3] = anchor.x + Math.cos(angle) * radiusNorm;
        particlePositions[idx * 3 + 1] = 0.4 + hNorm * 3.5;
        particlePositions[idx * 3 + 2] = anchor.z + Math.sin(angle) * radiusNorm;

        const baseCol = new THREE.Color(initialSnaps[cityId].accentHex);
        particleColors[idx * 3] = baseCol.r;
        particleColors[idx * 3 + 1] = baseCol.g;
        particleColors[idx * 3 + 2] = baseCol.b;
      }
    }

    const pollutionGeo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(particlePositions, 3);
    const colAttr = new THREE.BufferAttribute(particleColors, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    colAttr.setUsage(THREE.DynamicDrawUsage);
    pollutionGeo.setAttribute('position', posAttr);
    pollutionGeo.setAttribute('color', colAttr);

    const pollutionMat = new THREE.PointsMaterial({
      size: 0.25,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const pollutionPoints = new THREE.Points(pollutionGeo, pollutionMat);
    pollutionPoints.frustumCulled = false;
    scene.add(pollutionPoints);

    // Close-up Near-Field Atmospheric Dust Cloud anchored around camera target so zooming in
    // always reveals vivid, luminous dust motes drifting across the foreground and city towers
    const nearDustPositions = new Float32Array(NEAR_FIELD_DUST_COUNT * 3);
    const nearDustOffsets = new Float32Array(NEAR_FIELD_DUST_COUNT * 3);
    const nearDustSpeeds = new Float32Array(NEAR_FIELD_DUST_COUNT);
    const nearDustPhases = new Float32Array(NEAR_FIELD_DUST_COUNT);
    for (let i = 0; i < NEAR_FIELD_DUST_COUNT; i++) {
      const ox = (Math.random() - 0.5) * 11.5;
      const oy = (Math.random() - 0.25) * 6.5;
      const oz = (Math.random() - 0.5) * 11.5;
      nearDustOffsets[i * 3] = ox;
      nearDustOffsets[i * 3 + 1] = oy;
      nearDustOffsets[i * 3 + 2] = oz;
      nearDustPositions[i * 3] = ox;
      nearDustPositions[i * 3 + 1] = oy;
      nearDustPositions[i * 3 + 2] = oz;
      nearDustSpeeds[i] = 0.45 + Math.random() * 0.95;
      nearDustPhases[i] = Math.random() * Math.PI * 2;
    }
    const nearDustGeo = new THREE.BufferGeometry();
    const nearDustPosAttr = new THREE.BufferAttribute(nearDustPositions, 3);
    nearDustPosAttr.setUsage(THREE.DynamicDrawUsage);
    nearDustGeo.setAttribute('position', nearDustPosAttr);
    const nearDustMat = new THREE.PointsMaterial({
      size: 0.14,
      map: glowTex,
      color: new THREE.Color(activeVisualRef.current.accentHex),
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const nearDustPoints = new THREE.Points(nearDustGeo, nearDustMat);
    nearDustPoints.frustumCulled = false;
    scene.add(nearDustPoints);
    const nearDustTargetCol = new THREE.Color(activeVisualRef.current.accentHex);

    // Responsive ResizeObserver
    const resizeObserver = new ResizeObserver(() => {
      const nextW = container.clientWidth;
      const nextH = container.clientHeight;
      if (nextW > 0 && nextH > 0) {
        camera.aspect = nextW / nextH;
        camera.updateProjectionMatrix();
        renderer.setSize(nextW, nextH);
      }
    });
    resizeObserver.observe(container);

    // Background processing conservation (Modern Web Guidance: content-visibility + tab visibility)
    let isSkippedByBrowser = false;
    const handleContentVisibility = (event: Event) => {
      const cvEvent = event as Event & { skipped?: boolean };
      isSkippedByBrowser = Boolean(cvEvent.skipped);
    };
    wrapper?.addEventListener(
      'contentvisibilityautostatechange',
      handleContentVisibility,
    );

    const tempVec = new THREE.Vector3();
    const plumeVec = new THREE.Vector3();
    const targetCol = new THREE.Color();
    const hpPlumeStartCol = new THREE.Color('#c084fc');
    const hpPlumeEndCol = new THREE.Color('#ef4444');
    const no2WarmAmber = new THREE.Color('#fb923c');
    const no2HotCrimson = new THREE.Color('#dc2626');
    const scratchCol = new THREE.Color();

    let rafId = 0;
    let elapsed = 0;
    let lastNow = performance.now();
    let dispersionBlend = 0;

    const animate = (now: number) => {
      if (suspendedRef.current) {
        rafId = 0;
        return;
      }
      rafId = window.requestAnimationFrame(animate);
      if (document.hidden || isSkippedByBrowser) {
        lastNow = now;
        return;
      }

      const dt = Math.min((now - lastNow) / 1000, 0.05);
      lastNow = now;

      // Dust, rings, towers & streamlines ALWAYS animate continuously by default
      elapsed += dt;

      const visual = activeVisualRef.current;

      // Smooth camera interpolation (lerp) on chapter switch / zoom / city pin focus
      if (flyRequestRef.current.active) {
        camera.position.lerp(flyRequestRef.current.pos, 0.075);
        controls.target.lerp(flyRequestRef.current.target, 0.075);
        if (
          camera.position.distanceTo(flyRequestRef.current.pos) < 0.05 &&
          controls.target.distanceTo(flyRequestRef.current.target) < 0.05
        ) {
          flyRequestRef.current.active = false;
        }
      } else if (autoRotateRef.current) {
        controls.autoRotate = true;
        controls.autoRotateSpeed = visual.id === 'overview' ? 0.62 : 0.42;
      } else {
        controls.autoRotate = false;
      }

      controls.update();

      // Smoothly blend Hải Phòng -> Hà Nội dispersion plume (Ch3 or 2023-05 Timelapse)
      const targetDispersion = visual.dispersionActive ? 1 : 0;
      dispersionBlend += (targetDispersion - dispersionBlend) * 0.08;
      dispersionLineMat.opacity =
        0.1 + dispersionBlend * (0.58 + Math.sin(elapsed * 4.2) * 0.16);
      nsArcLineMat.opacity =
        visual.spectrumMode === 'no2-amber-red' ? 0.34 : 0.22;
      nsArcLineMat.color.set(
        visual.spectrumMode === 'no2-amber-red' ? '#fb923c' : '#38bdf8',
      );

      const viewW = container.clientWidth;
      const viewH = container.clientHeight;

      // Update 3 hologram city towers & population rings
      for (const id of CITY_IDS) {
        const rig = cityRigs[id];
        const snap = visual.snapshots[id];
        const targetH = heightNormToUnits(snap.heightNorm);
        targetCol.set(snap.accentHex);

        rig.currentHeight += (targetH - rig.currentHeight) * 0.095;
        rig.currentColor.lerp(targetCol, 0.1);
        rig.currentIntensity +=
          (snap.particleIntensity - rig.currentIntensity) * 0.09;

        rig.coreMesh.scale.y = rig.currentHeight;
        rig.shellMesh.scale.y = rig.currentHeight + 0.22;
        rig.wireMesh.scale.y = rig.currentHeight + 0.22;

        const focusBoost = snap.focused ? 1.0 : 0.65;
        rig.coreMat.color.copy(rig.currentColor);
        rig.coreMat.emissive.copy(rig.currentColor);
        rig.coreMat.emissiveIntensity =
          1.12 +
          focusBoost * 0.72 +
          Math.sin(elapsed * 2.4 + (id === 'Haiphong' ? 1.2 : 0)) * 0.2;

        rig.shellMat.color.copy(rig.currentColor);
        rig.shellMat.emissive.copy(rig.currentColor);
        rig.shellMat.opacity = 0.16 + focusBoost * 0.14;

        rig.wireMat.color.copy(rig.currentColor);
        rig.wireMat.opacity = 0.28 + focusBoost * 0.32;

        rig.haloMat.color.copy(rig.currentColor);
        rig.pulseMat.color.copy(rig.currentColor);
        rig.light.color.copy(rig.currentColor);
        rig.light.position.y = rig.currentHeight + 0.9;
        rig.light.intensity = 3.4 + rig.currentIntensity * 6.4 * focusBoost;

        // Population rings emphasize clearly in Chapter 1 (Nghịch lý dân số)
        const popEmphasis = visual.id === 'overview' ? 1.0 : 0.58;
        rig.popDiscMat.opacity = 0.09 + popEmphasis * 0.11;
        rig.popRingMat.opacity = 0.45 + popEmphasis * 0.45;

        // 2024 Ghost Baseline Ring in Chapter 5
        const targetBaseOpacity = snap.baselineHeightNorm !== null ? 0.92 : 0;
        rig.currentBaselineOpacity +=
          (targetBaseOpacity - rig.currentBaselineOpacity) * 0.1;
        rig.baselineMat.opacity = rig.currentBaselineOpacity;
        if (snap.baselineHeightNorm !== null) {
          const targetBaseH = heightNormToUnits(snap.baselineHeightNorm) + 0.16;
          rig.currentBaselineHeight +=
            (targetBaseH - rig.currentBaselineHeight) * 0.1;
          rig.baselineRing.position.y = rig.currentBaselineHeight;
        }
        rig.baselineRing.visible = rig.currentBaselineOpacity > 0.02;

        rig.haloRing.position.y = rig.currentHeight + 0.52;
        rig.haloRing.rotation.z = elapsed * (0.55 + rig.currentIntensity * 0.6);
        rig.popTicksGroup.rotation.y =
          elapsed * (id === 'Ho Chi Minh City' ? -0.14 : 0.18);

        const phaseOffset =
          id === 'Haiphong' ? 0.33 : id === 'Ho Chi Minh City' ? 0.66 : 0;
        const pulseCycle =
          (elapsed * (0.45 + rig.currentIntensity * 0.45) + phaseOffset) % 1;
        const pulseScale = 1 + pulseCycle * (0.7 + rig.currentIntensity * 1.15);
        rig.pulseRing.scale.set(pulseScale, pulseScale, 1);
        rig.pulseMat.opacity = (1 - pulseCycle) * (0.4 + focusBoost * 0.25);

        // Project 3D crown position to 2D floating HUD pin
        const el = labelRefs.current[id];
        if (el && viewW > 0 && viewH > 0) {
          tempVec.set(
            rig.group.position.x,
            rig.group.position.y + rig.currentHeight + 1.12,
            rig.group.position.z,
          );
          tempVec.project(camera);
          const visible = tempVec.z < 1 && tempVec.z > -1;
          if (visible) {
            const isMobileStage = viewW < 640;
            const isShortStage = viewH < 460;
            const isCompactStage = viewW < 1480;
            const pinShiftX =
              id === 'Hanoi'
                ? isMobileStage
                  ? -28
                  : isCompactStage
                    ? -54
                    : -48
                : id === 'Haiphong'
                  ? isMobileStage
                    ? 26
                    : isCompactStage
                      ? 34
                      : 48
                  : isMobileStage
                    ? 6
                    : isCompactStage
                      ? 16
                      : 8;
            const pinShiftY =
              id === 'Hanoi'
                ? isMobileStage || isShortStage
                  ? -14
                  : -22
                : id === 'Haiphong'
                  ? isMobileStage || isShortStage
                    ? 8
                    : 12
                  : 0;
            const rawX = (tempVec.x * 0.5 + 0.5) * viewW + pinShiftX;
            const rawY = (-tempVec.y * 0.5 + 0.5) * viewH + pinShiftY;
            const padX = isMobileStage ? 84 : 92;
            const padTop = isShortStage ? 58 : isMobileStage ? 84 : 70;
            const padBottom = isShortStage ? 64 : isMobileStage ? 128 : 88;
            const safeMaxY = Math.max(padTop, viewH - padBottom);
            const x = Math.max(padX, Math.min(viewW - padX, rawX));
            const y = Math.max(padTop, Math.min(safeMaxY, rawY));
            el.style.opacity = '1';
            el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
          } else {
            el.style.opacity = '0';
          }
        }
      }

      // Update unified 2,520 pollution particles (density, flight speed, color & HP->HN plume)
      const isNo2Spectrum = visual.spectrumMode === 'no2-amber-red';
      const maxCityIntensity = Math.max(
        cityRigs.Hanoi.currentIntensity,
        cityRigs.Haiphong.currentIntensity,
        cityRigs['Ho Chi Minh City'].currentIntensity,
      );
      const camDist = camera.position.distanceTo(controls.target);
      const closeZoomFactor = Math.max(0, Math.min(1, (11 - camDist) / 7.5));
      pollutionMat.size =
        0.22 + maxCityIntensity * 0.14 - closeZoomFactor * 0.04;

      for (let i = 0; i < TOTAL_POLLUTION_PARTICLES; i++) {
        const cIdx = pCityIdx[i];
        const cityId = CITY_IDS[cIdx];
        const rig = cityRigs[cityId];
        const anchor = CITY_STAGE_POSITIONS[cityId];
        const intensity = rig.currentIntensity;
        const slot = pSlotNorm[i];
        const localIdx = i - cIdx * PARTICLES_PER_CITY;

        // Concentration-driven particle density (keep crisp floor so zoomed towers always look alive)
        const activeDensityCutoff = 0.34 + intensity * 0.66;
        const densityFade =
          slot <= activeDensityCutoff
            ? 1.0
            : Math.max(0, 1 - (slot - activeDensityCutoff) * 7.5);

        // Concentration-driven flight velocity
        const speedFactor = (0.45 + intensity * 1.95) * pSpeedSeed[i];

        // Dedicated Hải Phòng -> Hà Nội dispersion plume particles (Ch3 & 05/2023 Timelapse)
        const isDispersionParticle =
          cIdx === 1 && localIdx < DISPERSION_PARTICLE_QUOTA && dispersionBlend > 0.04;

        if (isDispersionParticle) {
          let t = pHeightNorm[i];
          t = (t + dt * (0.28 + pSpeedSeed[i] * 0.18)) % 1;
          pHeightNorm[i] = t;

          dispersionCurve.getPointAt(t, plumeVec);
          const swirlX =
            Math.cos(elapsed * 2.4 + pBaseAngle[i]) * 0.28 * pPlumeOffset[i * 2];
          const swirlY =
            Math.sin(elapsed * 2.1 + pBaseAngle[i]) * 0.25 * pPlumeOffset[i * 2 + 1];

          const plumeX = plumeVec.x + pPlumeOffset[i * 2] * 0.55 + swirlX;
          const plumeY = plumeVec.y + pPlumeOffset[i * 2 + 1] * 0.5 + swirlY;
          const plumeZ = plumeVec.z + pPlumeOffset[i * 2] * 0.35;

          const orbitAngle = pBaseAngle[i] + elapsed * speedFactor;
          const orbitR = 0.65 + pRadiusNorm[i] * 1.2;
          const orbitX = anchor.x + Math.cos(orbitAngle) * orbitR;
          const orbitY = 0.5 + t * (rig.currentHeight + 1.2);
          const orbitZ = anchor.z + Math.sin(orbitAngle) * orbitR;

          particlePositions[i * 3] =
            orbitX + (plumeX - orbitX) * dispersionBlend;
          particlePositions[i * 3 + 1] =
            orbitY + (plumeY - orbitY) * dispersionBlend;
          particlePositions[i * 3 + 2] =
            orbitZ + (plumeZ - orbitZ) * dispersionBlend;

          scratchCol
            .copy(hpPlumeStartCol)
            .lerp(hpPlumeEndCol, t)
            .multiplyScalar(pShadeSeed[i]);
          particleColors[i * 3] = scratchCol.r;
          particleColors[i * 3 + 1] = scratchCol.g;
          particleColors[i * 3 + 2] = scratchCol.b;
          continue;
        }

        // Standard orbital & updraft pollution cloud around each city hologram (always flying!)
        let hNorm = pHeightNorm[i] + dt * (0.1 + intensity * 0.24) * pSpeedSeed[i];
        if (hNorm > 1) hNorm -= 1;
        pHeightNorm[i] = hNorm;

        const angle =
          pBaseAngle[i] +
          elapsed * speedFactor * (0.55 + (1 - Math.min(pRadiusNorm[i], 1.2) * 0.45));
        const spreadScale = 0.72 + intensity * 0.95;
        const r =
          (0.45 + pRadiusNorm[i] * (0.65 + rig.popRadius * 0.42)) * spreadScale;

        particlePositions[i * 3] = anchor.x + Math.cos(angle) * r;
        particlePositions[i * 3 + 1] =
          0.42 + hNorm * (rig.currentHeight + 1.35);
        particlePositions[i * 3 + 2] = anchor.z + Math.sin(angle) * r;

        if (isNo2Spectrum) {
          const heatMix = Math.min(1, intensity * 0.85 + hNorm * 0.25);
          scratchCol.copy(no2WarmAmber).lerp(no2HotCrimson, heatMix);
        } else {
          scratchCol.copy(rig.currentColor);
        }

        const brightness = densityFade * pShadeSeed[i];
        particleColors[i * 3] = scratchCol.r * brightness;
        particleColors[i * 3 + 1] = scratchCol.g * brightness;
        particleColors[i * 3 + 2] = scratchCol.b * brightness;
      }

      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;

      // Continuous Close-Up Near-Field Floating Dust orbiting around controls.target
      // Guarantees rich floating dust visible right across the lens whenever user zooms in!
      nearDustTargetCol.set(visual.accentHex);
      nearDustMat.color.lerp(nearDustTargetCol, 0.06);
      nearDustMat.opacity = 0.42 + closeZoomFactor * 0.42;
      nearDustMat.size = 0.12 + closeZoomFactor * 0.08;
      const tx = controls.target.x;
      const ty = controls.target.y;
      const tz = controls.target.z;
      for (let i = 0; i < NEAR_FIELD_DUST_COUNT; i++) {
        let ox = nearDustOffsets[i * 3] + dt * nearDustSpeeds[i] * 0.75;
        let oy =
          nearDustOffsets[i * 3 + 1] +
          Math.sin(elapsed * 1.35 + nearDustPhases[i]) * dt * 0.42;
        let oz =
          nearDustOffsets[i * 3 + 2] +
          Math.cos(elapsed * 0.95 + nearDustPhases[i]) * dt * 0.3;
        if (ox > 5.75) ox = -5.75;
        if (oy > 4.9) oy = -1.6;
        else if (oy < -1.6) oy = 4.9;
        if (oz > 5.75) oz = -5.75;
        else if (oz < -5.75) oz = 5.75;
        nearDustOffsets[i * 3] = ox;
        nearDustOffsets[i * 3 + 1] = oy;
        nearDustOffsets[i * 3 + 2] = oz;
        nearDustPositions[i * 3] = tx + ox;
        nearDustPositions[i * 3 + 1] = Math.max(0.35, ty + oy);
        nearDustPositions[i * 3 + 2] = tz + oz;
      }
      nearDustPosAttr.needsUpdate = true;

      skyStars.rotation.y = elapsed * 0.008;

      renderer.render(scene, camera);
    };

    const startRenderLoop = () => {
      if (!rafId && !suspendedRef.current) {
        lastNow = performance.now();
        rafId = window.requestAnimationFrame(animate);
      }
    };

    const stopRenderLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    renderLoopControlRef.current = {
      pause: stopRenderLoop,
      resume: startRenderLoop,
    };

    startRenderLoop();

    return () => {
      renderLoopControlRef.current = null;
      stopRenderLoop();
      wrapper?.removeEventListener(
        'contentvisibilityautostatechange',
        handleContentVisibility,
      );
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      resizeObserver.disconnect();
      disposeThreeSceneResources(scene);
      glowTex.dispose();
      renderer.dispose();
      try {
        const gl = renderer.getContext();
        if (gl && !gl.isContextLost()) {
          renderer.forceContextLoss();
        }
      } catch {
        // Ignore context-loss cleanup errors in non-standard WebGL environments
      }
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const handleCityPinClick = (id: CityId) => {
    if (timelapseMode) {
      // Zoom smoothly onto the selected city tower while keeping Time-Lapse & dust running!
      const anchor = CITY_STAGE_POSITIONS[id];
      flyRequestRef.current = {
        active: true,
        pos: new THREE.Vector3(anchor.x + 3.6, 4.3, anchor.z + 5.2),
        target: new THREE.Vector3(anchor.x, 2.2, anchor.z),
      };
      return;
    }
    const targetChapter: StoryChapterId =
      id === 'Hanoi' ? 'hanoi' : id === 'Haiphong' ? 'haiphong' : 'hcmc';
    selectChapter(targetChapter);
  };

  const handleResetCamera = () => {
    const camPos = timelapseMode
      ? ([12.4, 9.6, 12.6] as const)
      : activeChapter.cameraPos;
    const camTarget = timelapseMode
      ? ([0.2, 2.0, -0.2] as const)
      : activeChapter.cameraTarget;
    flyRequestRef.current = {
      active: true,
      pos: new THREE.Vector3(...camPos),
      target: new THREE.Vector3(...camTarget),
    };
    setCameraNonce((n) => n + 1);
  };

  return (
    <div
      ref={stageWrapperRef}
      style={{
        contentVisibility: 'auto',
        containIntrinsicSize: 'auto 680px',
      }}
      className="relative h-full w-full overflow-hidden bg-canvas"
    >
      {/* Full-viewport Three.js WebGL Canvas */}
      <div
        ref={mountRef}
        className="h-full w-full cursor-grab active:cursor-grabbing"
        aria-label="Sân khấu 3D Hologram chất lượng không khí 3 đô thị Việt Nam"
      />

      {webglError && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/92 p-6 text-center">
          <div className="glass-panel max-w-md rounded-2xl p-6">
            <p className="text-base font-semibold text-slate-100">
              Trình duyệt không hỗ trợ WebGL
            </p>
            <p className="mt-2 text-sm text-slate-400">
              Vui lòng bật tăng tốc phần cứng (Hardware Acceleration) hoặc chuyển
              sang Data Lab (phím 1) để xem toàn bộ biểu đồ và mô hình ML.
            </p>
          </div>
        </div>
      )}

      {/* Projected 3D-to-2D Floating City Hologram Pins */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {CITY_IDS.map((id) => {
          const snap = activeVisualState.snapshots[id];
          const pinGlow =
            activeVisualState.spectrumMode === 'no2-amber-red'
              ? 'rgba(249, 115, 22, 0.42)'
              : getAqiStyle(snap.aqi).glowRgba;

          return (
            <button
              key={id}
              ref={(el) => {
                labelRefs.current[id] = el;
              }}
              type="button"
              onClick={() => handleCityPinClick(id)}
              style={{
                opacity: 0,
                willChange: 'transform',
                boxShadow: `0 0 26px -8px ${pinGlow}`,
              }}
              className={`pointer-events-auto absolute top-0 left-0 cursor-pointer rounded-xl border px-2 py-1 text-left backdrop-blur-md transition-colors hover:border-slate-300 focus-visible:outline-2 focus-visible:outline-sky-400 sm:px-2.5 sm:py-1.5 2xl:px-3 2xl:py-2 ${
                snap.focused
                  ? 'border-slate-500/80 bg-slate-950/88'
                  : 'border-slate-800/80 bg-slate-950/75'
              }`}
            >
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: snap.accentHex }}
                  aria-hidden="true"
                />
                <span className="text-[11px] font-bold tracking-tight text-slate-50 sm:text-xs">
                  {snap.nameVi}
                </span>
                <span
                  className="rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold tabular-nums sm:text-[10px]"
                  style={{
                    color: snap.accentHex,
                    borderColor: `${snap.accentHex}66`,
                    backgroundColor: `${snap.accentHex}1f`,
                  }}
                >
                  {snap.pinMetricLabel}
                </span>
              </div>
              <div className="mt-1 hidden font-mono text-[10px] text-slate-300 sm:block short-landscape:hidden">
                {snap.pinSubLabel}
              </div>
            </button>
          );
        })}
      </div>

      {/* Mobile & Landscape-Phone Zen Top Row (< md OR short-landscape): Keeps 75%+ of the 3D viewport open */}
      <div className="pointer-events-none absolute top-2 right-2.5 left-2.5 z-10 flex items-start justify-between gap-2 md:hidden short-landscape:flex">
        <div className="glass-panel pointer-events-auto w-full rounded-2xl px-3 py-1.5 sm:py-2 short-landscape:w-auto short-landscape:max-w-[360px]">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold">
                {timelapseMode && activeTimelapseFrame ? (
                  <span className="rounded bg-[#7EE0A3]/15 px-1.5 py-0.5 text-[#7EE0A3]">
                    TL {safeTimelapseIdx + 1}/{timelapseFrames.length}
                  </span>
                ) : (
                  <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-200">
                    CHƯƠNG {activeChapter.chapterCode}
                  </span>
                )}
                <span
                  className="font-extrabold tabular-nums"
                  style={{
                    color:
                      timelapseMode && activeTimelapseFrame
                        ? activeVisualState.accentHex
                        : activeChapter.heroAccentHex,
                  }}
                >
                  {timelapseMode && activeTimelapseFrame
                    ? `AQI ${formatViNumber(activeTimelapseFrame.dominantAqi, 1)}`
                    : activeChapter.heroValue}
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs font-bold text-white">
                {timelapseMode && activeTimelapseFrame
                  ? `${activeTimelapseFrame.monthLabelVi} · ${CITY_BRAND_COLORS[activeTimelapseFrame.dominantCity].nameVi}`
                  : activeChapter.title}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setMobileInfoExpanded((v) => !v)}
              aria-expanded={mobileInfoExpanded}
              className="inline-flex min-h-[34px] shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-white/[0.12] bg-[#0B0D0F]/80 px-2.5 py-1 text-[11px] font-semibold text-neutral-200"
            >
              <span>{mobileInfoExpanded ? 'Thu gọn' : 'Chi tiết'}</span>
              {mobileInfoExpanded ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>

          {mobileInfoExpanded && (
            <div className="mt-2 border-t border-white/[0.08] pt-2">
              {timelapseMode && activeTimelapseFrame ? (
                <>
                  {activeTimelapseFrame.eventHighlight && (
                    <p className="mb-2 text-[11px] leading-relaxed text-amber-200/90">
                      {activeTimelapseFrame.eventHighlight}
                    </p>
                  )}
                  <div className="grid grid-cols-3 gap-1.5">
                    {CITY_IDS.map((id) => {
                      const snap = activeTimelapseFrame.snapshots[id];
                      return (
                        <button
                          key={`mob-tl-${id}`}
                          type="button"
                          onClick={() => {
                            handleCityPinClick(id);
                            setMobileInfoExpanded(false);
                          }}
                          className="cursor-pointer rounded-xl border border-white/[0.08] bg-[#0B0D0F]/70 px-2 py-1.5 text-left"
                        >
                          <div className="truncate text-[10px] text-slate-400">
                            {snap.nameVi}
                          </div>
                          <div
                            className="mt-0.5 font-mono text-[11px] font-bold tabular-nums"
                            style={{ color: snap.accentHex }}
                          >
                            {formatViNumber(snap.aqi, 1)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <>
                  <p className="text-[11px] leading-relaxed text-slate-300">
                    {activeChapter.summary}
                  </p>
                  <div className="mt-2 grid grid-cols-3 gap-1.5">
                    {activeChapter.stats.map((stat) => (
                      <div
                        key={`mob-st-${stat.label}`}
                        className="rounded-xl border border-slate-800/80 bg-slate-950/70 px-2 py-1.5"
                      >
                        <div className="truncate text-[9px] text-slate-400">
                          {stat.label}
                        </div>
                        <div
                          className={`mt-0.5 font-mono text-[10px] font-bold tabular-nums ${getStatToneClass(stat.tone)}`}
                        >
                          {stat.value}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Landscape-Phone-Only Top-Right Action Pill (keeps bottom completely open for panorama) */}
        <div className="glass-panel pointer-events-auto hidden shrink-0 items-center gap-1 rounded-full p-1 short-landscape:flex">
          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            aria-pressed={autoRotate}
            className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-bold ${
              autoRotate
                ? 'border-[#7EE0A3]/60 bg-[#7EE0A3]/20 text-[#7EE0A3]'
                : 'border-white/[0.1] bg-[#0B0D0F]/75 text-neutral-200'
            }`}
          >
            <Orbit
              className={`h-3.5 w-3.5 ${autoRotate ? 'animate-spin' : ''}`}
              style={autoRotate ? { animationDuration: '6s' } : undefined}
              aria-hidden="true"
            />
            <span>360°</span>
          </button>
          <button
            type="button"
            onClick={() => zoomActionRef.current?.(0.72)}
            aria-label="Phóng to 3D"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/[0.1] bg-[#0B0D0F]/75 text-neutral-200"
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => zoomActionRef.current?.(1.35)}
            aria-label="Thu nhỏ 3D"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/[0.1] bg-[#0B0D0F]/75 text-neutral-200"
          >
            <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleResetCamera}
            aria-label="Đặt lại góc camera"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/[0.1] bg-[#0B0D0F]/75 text-neutral-200"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={toggleTimelapsePlayback}
            className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-bold ${
              timelapseMode
                ? 'border-[#7EE0A3]/60 bg-[#7EE0A3] text-[#0B0D0F]'
                : 'border-[#38BDF8]/45 bg-[#38BDF8]/15 text-sky-200'
            }`}
          >
            {timelapseMode && timelapsePlaying ? (
              <Pause className="h-3 w-3" aria-hidden="true" />
            ) : (
              <Clock className="h-3 w-3" aria-hidden="true" />
            )}
            <span>Time-Lapse</span>
          </button>
        </div>
      </div>

      {/* Tablet & Desktop Top HUD Overlay (md+, hidden on short landscape phones): Left Narrative Card + Right 360° Controls & Timelapse Dock */}
      <div className="pointer-events-none absolute top-3 right-3 left-3 z-10 hidden items-start justify-between gap-2.5 md:flex short-landscape:hidden 2xl:top-5 2xl:right-6 2xl:left-6 2xl:gap-3">
        {/* Top-Left: Chapter Narrative OR Live 43-Month Timelapse Summary Card */}
        <article
          aria-label={
            timelapseMode && activeTimelapseFrame
              ? `Time-Lapse 3D ${activeTimelapseFrame.monthLabelVi}`
              : `Chương ${activeChapter.index + 1}: ${activeChapter.title}`
          }
          className="glass-panel pointer-events-auto w-full md:max-w-[268px] rounded-2xl p-3 lg:max-w-[320px] lg:p-3.5 xl:max-w-[388px] 2xl:max-w-[444px] 2xl:p-5"
        >
          {timelapseMode && activeTimelapseFrame ? (
            <>
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] font-semibold tracking-wide">
                <span className="inline-flex items-center gap-1 rounded-md border border-[#7EE0A3]/45 bg-[#7EE0A3]/15 px-2 py-0.5 text-[#7EE0A3]">
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  TIME-LAPSE · {safeTimelapseIdx + 1}/{timelapseFrames.length}
                </span>
                <span
                  className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5"
                  style={{
                    color: activeVisualState.accentHex,
                    borderColor: `${activeVisualState.accentHex}55`,
                    backgroundColor: `${activeVisualState.accentHex}18`,
                  }}
                >
                  {activeTimelapseFrame.dispersionActive && (
                    <Flame className="h-3 w-3" aria-hidden="true" />
                  )}
                  {timelapsePlaying ? 'ĐANG PHÁT' : 'TẠM DỪNG'} · {timelapseSpeed}×
                </span>
              </div>

              <h2 className="mt-1.5 text-sm font-bold tracking-tight text-slate-50 2xl:mt-2 2xl:text-lg">
                Diễn biến 3D {activeTimelapseFrame.monthLabelVi}
              </h2>

              <div className="mt-2 flex items-baseline gap-2 rounded-xl border border-white/[0.09] bg-[#0B0D0F]/75 px-3 py-2 2xl:mt-2.5 2xl:gap-2.5 2xl:px-3.5 2xl:py-2.5">
                <span
                  className="font-mono text-2xl font-extrabold tracking-tight tabular-nums 2xl:text-3xl"
                  style={{ color: activeVisualState.accentHex }}
                >
                  {formatViNumber(activeTimelapseFrame.dominantAqi, 1)}
                </span>
                <div className="min-w-0">
                  <div className="font-mono text-[11px] font-semibold text-slate-200">
                    Đỉnh tháng ·{' '}
                    {CITY_BRAND_COLORS[activeTimelapseFrame.dominantCity].nameVi}
                  </div>
                  <div className="text-[10px] leading-snug text-slate-400 2xl:text-[11px]">
                    {getAqiStyle(activeTimelapseFrame.dominantAqi).labelVi} · Bấm ghim đô thị để zoom cận cảnh
                  </div>
                </div>
              </div>

              {activeTimelapseFrame.eventHighlight && (
                <p className="mt-2 hidden text-[11px] leading-relaxed text-amber-200/90 lg:block 2xl:mt-2.5 2xl:text-xs">
                  {activeTimelapseFrame.eventHighlight}
                </p>
              )}

              <div className="mt-2.5 hidden grid-cols-3 gap-1.5 border-t border-white/[0.08] pt-2.5 lg:grid 2xl:mt-3 2xl:gap-2 2xl:pt-3">
                {CITY_IDS.map((id) => {
                  const snap = activeTimelapseFrame.snapshots[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleCityPinClick(id)}
                      className="cursor-pointer rounded-xl border border-white/[0.08] bg-[#0B0D0F]/65 px-2 py-1.5 text-left transition-colors hover:border-white/25 2xl:px-2.5"
                    >
                      <div className="truncate text-[10px] text-slate-400">
                        {snap.nameVi}
                      </div>
                      <div
                        className="mt-0.5 font-mono text-[11px] font-bold tabular-nums"
                        style={{ color: snap.accentHex }}
                      >
                        AQI {formatViNumber(snap.aqi, 1)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] font-semibold tracking-wide">
                <span className="inline-flex items-center gap-1 rounded-md border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-sky-200">
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  CHƯƠNG {activeChapter.chapterCode}
                </span>
                <span
                  className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5"
                  style={{
                    color: activeChapter.heroAccentHex,
                    borderColor: `${activeChapter.heroAccentHex}55`,
                    backgroundColor: `${activeChapter.heroAccentHex}18`,
                  }}
                >
                  {activeChapter.dispersionActive && (
                    <Flame className="h-3 w-3" aria-hidden="true" />
                  )}
                  {activeChapter.badgeLabel}
                </span>
              </div>

              <h2 className="mt-1.5 text-sm font-bold tracking-tight text-slate-50 2xl:mt-2 2xl:text-lg">
                {activeChapter.title}
              </h2>

              {/* Hero Number Display */}
              <div className="mt-2 flex items-baseline gap-2 rounded-xl border border-slate-800/90 bg-slate-950/75 px-3 py-2 2xl:mt-2.5 2xl:gap-2.5 2xl:px-3.5 2xl:py-2.5">
                <span
                  className="font-mono text-2xl font-extrabold tracking-tight tabular-nums 2xl:text-3xl"
                  style={{ color: activeChapter.heroAccentHex }}
                >
                  {activeChapter.heroValue}
                </span>
                <div className="min-w-0">
                  <div className="font-mono text-[11px] font-semibold text-slate-200">
                    {activeChapter.heroUnit}
                  </div>
                  <div className="text-[10px] leading-snug text-slate-400 2xl:text-[11px]">
                    {activeChapter.heroCaption}
                  </div>
                </div>
              </div>

              <p className="mt-2 hidden text-[11px] leading-relaxed text-slate-300 lg:block 2xl:mt-2.5 2xl:text-xs">
                {activeChapter.summary}
              </p>

              {/* 3 Chapter Data KPIs read directly from air_quality_bundle.json */}
              <div className="mt-2.5 hidden grid-cols-3 gap-1.5 border-t border-slate-800/80 pt-2.5 lg:grid 2xl:mt-3 2xl:gap-2 2xl:pt-3">
                {activeChapter.stats.map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-xl border border-slate-800/80 bg-slate-950/65 px-2 py-1.5 2xl:px-2.5"
                  >
                    <div className="truncate text-[10px] text-slate-400">
                      {stat.label}
                    </div>
                    <div
                      className={`mt-0.5 font-mono text-[10px] font-bold tabular-nums 2xl:text-[11px] ${getStatToneClass(stat.tone)}`}
                    >
                      {stat.value}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* Population Scale Legend (8.05M - 2.63M - 14.00M) */}
          <div className="mt-2.5 hidden flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-2 text-[10px] text-slate-400 lg:flex">
            <span className="inline-flex items-center gap-1 font-medium text-slate-300">
              <Users className="h-3 w-3 text-sky-400" aria-hidden="true" />
              Vòng dân số:
            </span>
            <div className="flex items-center gap-2.5 font-mono tabular-nums">
              {CITY_IDS.map((id) => {
                const snap = activeVisualState.snapshots[id];
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleCityPinClick(id)}
                    className="inline-flex cursor-pointer items-center gap-1 text-slate-300 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: CITY_BRAND_COLORS[id].stroke }}
                      aria-hidden="true"
                    />
                    <span>
                      {CITY_BRAND_COLORS[id].shortVi}{' '}
                      {snap.populationMillionsLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </article>

        {/* Top-Right Stack: 360° Spin + Zoom Controls + 43-Month 3D Time-Lapse Dock */}
        <div className="flex flex-col items-end gap-2.5">
          <div className="glass-panel pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-xl p-1.5">
            <span className="hidden items-center gap-1 px-2 font-mono text-[10px] text-slate-400 lg:inline-flex">
              <Wind className="h-3 w-3 text-[#7EE0A3]" aria-hidden="true" />
              {formatViNumber(
                TOTAL_POLLUTION_PARTICLES + NEAR_FIELD_DUST_COUNT,
                0,
              )}{' '}
              hạt bụi
            </span>

            {/* 360° Auto-Orbit Toggle (replaces old Pause 3D — dust & models ALWAYS stay animated!) */}
            <button
              type="button"
              onClick={() => setAutoRotate((v) => !v)}
              aria-pressed={autoRotate}
              className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-[#7EE0A3] ${
                autoRotate
                  ? 'border-[#7EE0A3]/60 bg-[#7EE0A3]/20 text-[#7EE0A3]'
                  : 'border-white/[0.12] bg-[#0B0D0F]/85 text-slate-200 hover:border-white/30 hover:text-white'
              }`}
            >
              <Orbit
                className={`h-3.5 w-3.5 ${autoRotate ? 'animate-spin' : ''}`}
                style={autoRotate ? { animationDuration: '6s' } : undefined}
                aria-hidden="true"
              />
              <span>Xoay 360°</span>
            </button>

            {/* Quick Zoom In / Zoom Out buttons (keeps close-up dust flying vividly!) */}
            <div className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.1] bg-[#0B0D0F]/80 p-0.5">
              <button
                type="button"
                onClick={() => zoomActionRef.current?.(0.72)}
                aria-label="Phóng to vào mô hình 3D"
                title="Zoom vào (hiệu ứng bụi bay cận cảnh)"
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-slate-200 transition-colors hover:bg-white/[0.1] hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => zoomActionRef.current?.(1.35)}
                aria-label="Thu nhỏ mô hình 3D"
                title="Zoom ra"
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-slate-200 transition-colors hover:bg-white/[0.1] hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleResetCamera}
              title="Đặt lại góc quay camera"
              className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#0B0D0F]/85 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden lg:inline">Đặt lại góc</span>
            </button>
          </div>

          {/* 3D Time-Lapse 2022–2026 Control Card (narrowed on Tablet md & lg, full on xl+) */}
          <section
            aria-label="Trình phát Time-Lapse 3D 43 tháng (2022–2026)"
            className="glass-panel pointer-events-auto hidden w-[264px] rounded-2xl p-3 md:block lg:w-[296px] lg:p-3.5 xl:w-[328px] 2xl:w-[356px]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#7EE0A3]/40 bg-[#7EE0A3]/15 text-[#7EE0A3]">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h3 className="whitespace-nowrap text-xs font-extrabold tracking-tight text-white">
                    Time-Lapse 3D · 2022–2026
                  </h3>
                  <p className="font-mono text-[10px] text-neutral-400">
                    {activeTimelapseFrame
                      ? `${activeTimelapseFrame.monthLabelVi} · ${safeTimelapseIdx + 1}/${timelapseFrames.length} tháng`
                      : '43 tháng quan trắc'}
                  </p>
                </div>
              </div>

              {timelapseMode && (
                <button
                  type="button"
                  onClick={() => selectChapter(chapterId)}
                  className="shrink-0 cursor-pointer whitespace-nowrap rounded-lg border border-white/[0.12] bg-white/[0.05] px-2 py-1 text-[10px] font-semibold text-neutral-300 transition-colors hover:border-white/25 hover:text-white"
                >
                  5 Chương
                </button>
              )}
            </div>

            {/* Play/Pause + Step + Speed controls */}
            <div className="mt-3 flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleTimelapsePlayback}
                className={`inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-extrabold transition-colors focus-visible:outline-2 focus-visible:outline-[#7EE0A3] ${
                  timelapseMode && timelapsePlaying
                    ? 'bg-[#F59E5B] text-[#0B0D0F] hover:bg-amber-300'
                    : 'bg-[#7EE0A3] text-[#0B0D0F] hover:bg-emerald-300'
                }`}
              >
                {timelapseMode && timelapsePlaying ? (
                  <>
                    <Pause className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Tạm dừng</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{timelapseMode ? 'Tiếp tục' : 'Phát 43 tháng'}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => stepTimelapseMonth(-1)}
                aria-label="Lùi 1 tháng Time-Lapse"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-white/[0.1] bg-[#0B0D0F]/75 text-neutral-300 hover:border-white/25 hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => stepTimelapseMonth(1)}
                aria-label="Tiến 1 tháng Time-Lapse"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-white/[0.1] bg-[#0B0D0F]/75 text-neutral-300 hover:border-white/25 hover:text-white"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>

              <div className="inline-flex items-center rounded-xl border border-white/[0.1] bg-[#0B0D0F]/75 p-0.5 font-mono text-[10px]">
                {([1, 2, 4] as const).map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setTimelapseSpeed(spd)}
                    aria-pressed={timelapseSpeed === spd}
                    className={`cursor-pointer rounded-lg px-1.5 py-1 font-bold transition-colors ${
                      timelapseSpeed === spd
                        ? 'bg-[#38BDF8] text-[#0B0D0F]'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    {spd}×
                  </button>
                ))}
              </div>
            </div>

            {/* 43-Month Scrubber Slider */}
            <div className="mt-3">
              <input
                type="range"
                min={0}
                max={Math.max(0, timelapseFrames.length - 1)}
                step={1}
                value={safeTimelapseIdx}
                aria-label="Thanh tua Time-Lapse 3D từ tháng 08/2022 đến tháng 02/2026"
                onChange={(event) => {
                  const nextIdx = Number(event.target.value);
                  setTimelapseMode(true);
                  setTimelapseIdx(nextIdx);
                }}
                className="air-slider w-full cursor-pointer"
              />
              <div className="mt-1 flex justify-between font-mono text-[10px] text-neutral-500">
                <span>08/2022</span>
                <span>2024</span>
                <span>02/2026</span>
              </div>
            </div>

            {/* 4 Quick Landmark Month Bookmarks */}
            <div className="mt-2.5 grid grid-cols-2 gap-1.5 border-t border-white/[0.08] pt-2.5">
              {TIMELAPSE_BOOKMARKS.map((bm) => {
                const isSelected =
                  timelapseMode && activeTimelapseFrame?.ym === bm.ym;
                return (
                  <button
                    key={bm.ym}
                    type="button"
                    onClick={() => jumpTimelapseYm(bm.ym)}
                    title={bm.detail}
                    aria-pressed={isSelected}
                    className={`cursor-pointer rounded-lg border px-2 py-1 text-left font-mono text-[10px] font-semibold transition-colors ${
                      isSelected
                        ? 'border-[#7EE0A3]/60 bg-[#7EE0A3]/15 text-[#7EE0A3]'
                        : 'border-white/[0.08] bg-[#0B0D0F]/65 text-neutral-300 hover:border-white/25 hover:text-white'
                    }`}
                  >
                    {bm.shortLabel}
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>

      {/* Bottom Dock: Mobile Thumb-Zone Controls + Mobile Time-Lapse Strip + 5-Chapter Toolbar */}
      <div className="pointer-events-none absolute right-2.5 bottom-2 left-2.5 z-10 flex flex-col items-center gap-1.5 sm:right-3 sm:bottom-2.5 sm:left-3 2xl:right-6 2xl:bottom-5 2xl:left-6 2xl:gap-2">
        {/* Mobile Portrait & Landscape-Phone 43-Month Time-Lapse Scrubber Strip (compact 1-row on short-landscape) */}
        {timelapseMode && activeTimelapseFrame && (
          <div className="glass-panel pointer-events-auto w-full max-w-md rounded-2xl px-3 py-2 md:hidden short-landscape:flex short-landscape:max-w-2xl short-landscape:items-center short-landscape:gap-2.5 short-landscape:py-1.5">
            <div className="flex items-center justify-between gap-2 short-landscape:shrink-0">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleTimelapsePlayback}
                  className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl px-2.5 text-[11px] font-extrabold short-landscape:h-7 ${
                    timelapsePlaying
                      ? 'bg-[#F59E5B] text-[#0B0D0F]'
                      : 'bg-[#7EE0A3] text-[#0B0D0F]'
                  }`}
                >
                  {timelapsePlaying ? (
                    <Pause className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <Play className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>{timelapsePlaying ? 'Dừng' : 'Phát'}</span>
                </button>
                <span className="whitespace-nowrap font-mono text-[11px] font-bold text-white tabular-nums">
                  {activeTimelapseFrame.monthLabelVi}
                </span>
              </div>

              <div className="flex items-center gap-1 short-landscape:hidden">
                <button
                  type="button"
                  onClick={() =>
                    setTimelapseSpeed((s) => (s === 1 ? 2 : s === 2 ? 4 : 1))
                  }
                  className="inline-flex h-7 cursor-pointer items-center rounded-lg border border-white/[0.12] bg-[#0B0D0F]/80 px-2 font-mono text-[10px] font-bold text-[#38BDF8]"
                >
                  {timelapseSpeed}×
                </button>
                <button
                  type="button"
                  onClick={() => selectChapter(chapterId)}
                  className="inline-flex h-7 cursor-pointer items-center rounded-lg border border-white/[0.12] bg-white/[0.06] px-2 text-[10px] font-semibold text-neutral-300"
                >
                  5 Chương
                </button>
              </div>
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(0, timelapseFrames.length - 1)}
              step={1}
              value={safeTimelapseIdx}
              aria-label="Thanh tua Time-Lapse 3D trên điện thoại"
              onChange={(event) => {
                setTimelapseMode(true);
                setTimelapseIdx(Number(event.target.value));
              }}
              className="air-slider mt-2 w-full cursor-pointer short-landscape:mt-0 short-landscape:flex-1"
            />
            <div className="hidden shrink-0 items-center gap-1 short-landscape:flex">
              <button
                type="button"
                onClick={() =>
                  setTimelapseSpeed((s) => (s === 1 ? 2 : s === 2 ? 4 : 1))
                }
                className="inline-flex h-7 cursor-pointer items-center rounded-lg border border-white/[0.12] bg-[#0B0D0F]/80 px-2 font-mono text-[10px] font-bold text-[#38BDF8]"
              >
                {timelapseSpeed}×
              </button>
              <button
                type="button"
                onClick={() => selectChapter(chapterId)}
                className="inline-flex h-7 cursor-pointer items-center rounded-lg border border-white/[0.12] bg-white/[0.06] px-2 text-[10px] font-semibold text-neutral-300"
              >
                5 Chương
              </button>
            </div>
          </div>
        )}

        {/* Mobile-Portrait-Only Thumb-Zone 3D Action Pill (hidden on short-landscape since it sits top-right) */}
        <div className="glass-panel pointer-events-auto flex items-center gap-1 rounded-full p-1 md:hidden short-landscape:hidden">
          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            aria-pressed={autoRotate}
            className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-bold ${
              autoRotate
                ? 'border-[#7EE0A3]/60 bg-[#7EE0A3]/20 text-[#7EE0A3]'
                : 'border-white/[0.1] bg-[#0B0D0F]/75 text-neutral-200'
            }`}
          >
            <Orbit
              className={`h-3.5 w-3.5 ${autoRotate ? 'animate-spin' : ''}`}
              style={autoRotate ? { animationDuration: '6s' } : undefined}
              aria-hidden="true"
            />
            <span>360°</span>
          </button>

          <button
            type="button"
            onClick={() => zoomActionRef.current?.(0.72)}
            aria-label="Phóng to 3D"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/[0.1] bg-[#0B0D0F]/75 text-neutral-200"
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => zoomActionRef.current?.(1.35)}
            aria-label="Thu nhỏ 3D"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/[0.1] bg-[#0B0D0F]/75 text-neutral-200"
          >
            <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleResetCamera}
            aria-label="Đặt lại góc camera"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/[0.1] bg-[#0B0D0F]/75 text-neutral-200"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={toggleTimelapsePlayback}
            className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-bold ${
              timelapseMode
                ? 'border-[#7EE0A3]/60 bg-[#7EE0A3] text-[#0B0D0F]'
                : 'border-[#38BDF8]/45 bg-[#38BDF8]/15 text-sky-200'
            }`}
          >
            {timelapseMode && timelapsePlaying ? (
              <Pause className="h-3 w-3" aria-hidden="true" />
            ) : (
              <Clock className="h-3 w-3" aria-hidden="true" />
            )}
            <span>Time-Lapse</span>
          </button>
        </div>

        <div
          role="toolbar"
          aria-label="Thanh chuyển 5 chương dẫn chuyện 3D"
          className={`glass-panel pointer-events-auto flex max-w-full flex-nowrap items-center gap-1.5 rounded-2xl p-1.5 short-landscape:p-1 ${
            timelapseMode ? 'short-landscape:hidden' : ''
          }`}
        >
          <button
            type="button"
            onClick={() => selectChapter(stepChapterId(chapterId, -1))}
            aria-label="Chương trước (Phím mũi tên trái)"
            title="Chương trước (←)"
            className="inline-flex min-h-9 min-w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-800 bg-slate-900/80 text-slate-200 transition-colors hover:border-slate-600 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>

          <div
            role="group"
            aria-label="Danh sách 5 chương"
            className="studio-tablist-scroller flex flex-nowrap items-center gap-1"
          >
            {chapters.map((chap) => {
              const active = !timelapseMode && chap.id === chapterId;
              return (
                <button
                  key={chap.id}
                  type="button"
                  onClick={() => selectChapter(chap.id)}
                  aria-pressed={active}
                  className={`inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                    active
                      ? 'bg-sky-500/25 text-sky-50 ring-1 ring-sky-400/60'
                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                  }`}
                >
                  <span
                    className={`font-mono text-[10px] ${
                      active ? 'text-sky-300' : 'text-slate-500'
                    }`}
                  >
                    0{chap.index + 1}
                  </span>
                  <span>{chap.shortLabel}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => selectChapter(stepChapterId(chapterId, 1))}
            aria-label="Chương tiếp theo (Phím mũi tên phải)"
            title="Chương tiếp theo (→)"
            className="inline-flex min-h-9 min-w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-800 bg-slate-900/80 text-slate-200 transition-colors hover:border-slate-600 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="hidden font-mono text-[11px] text-slate-400/90 lg:block short-landscape:hidden">
          Phím ← / → chuyển chương hoặc tháng · Phím T bật/tắt Time-Lapse · Phím
          G mở Air Ninja (Chém bụi mịn) · Cuộn chuột zoom cận cảnh bụi 3D
        </p>
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {chapterAnnouncement}
      </p>
    </div>
  );
}
