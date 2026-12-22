import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  Camera,
  Flame,
  Gauge,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Wind,
} from 'lucide-react';
import type { AirQualityBundle, CityId } from '../../types/airQuality';
import { getAqiStyle } from '../../lib/aqiScale';
import {
  ARCHIPELAGO_MARKERS,
  CITY_STAGE_POSITIONS,
  PHU_QUOC_OUTLINE_XZ,
  VIETNAM_OUTLINE_XZ,
} from './vietnamGeo';
import {
  createGlowParticleTexture,
  prefersReducedMotion,
} from './textureUtils';

export type StoryChapterId =
  | 'overview'
  | 'hanoi'
  | 'haiphong'
  | 'hcmc'
  | 'timeline';

interface CitySnapshot {
  id: CityId;
  nameVi: string;
  aqi: number;
  pm25: number;
  no2: number;
  highlightNote: string;
}

interface ChapterConfig {
  id: StoryChapterId;
  shortLabel: string;
  title: string;
  subtitle: string;
  cameraPos: [number, number, number];
  target: [number, number, number];
}

const CHAPTERS: readonly ChapterConfig[] = [
  {
    id: 'overview',
    shortLabel: 'Toàn cảnh',
    title: 'Trục Khí quyển 3 Đô thị (2022–2026)',
    subtitle:
      'So sánh trung bình 3.882 ngày: Hà Nội dẫn đầu ô nhiễm nền (118,1 AQI), Hải Phòng cực đoan theo đợt, TP.HCM thấp nhất nhưng nổi bật NO2.',
    cameraPos: [10.8, 10.6, 13.8],
    target: [0.3, 1.4, -0.4],
  },
  {
    id: 'hanoi',
    shortLabel: 'Hà Nội',
    title: 'Hà Nội — Ô nhiễm nền dai dẳng quanh năm',
    subtitle:
      'US AQI TB 118,06 · PM2.5 TB 44,80 µg/m³ (gấp 3 lần chuẩn WHO 2021) · 311 ngày (24,03%) vượt ngưỡng Xấu >150.',
    cameraPos: [-6.8, 5.2, -1.2],
    target: [-1.15, 2.3, -6.35],
  },
  {
    id: 'haiphong',
    shortLabel: 'Hải Phòng 19/05',
    title: 'Hải Phòng — Cơn bão bụi mịn 19/05/2023',
    subtitle:
      'Ngày ô nhiễm nghiêm trọng nhất toàn chuỗi 4 năm: US AQI vọt lên 280,54 · PM2.5 đạt 228,02 µg/m³ (gấp 15,2 lần chuẩn WHO).',
    cameraPos: [10.4, 8.2, 2.2],
    target: [1.35, 3.1, -5.85],
  },
  {
    id: 'hcmc',
    shortLabel: 'TP.HCM NO2',
    title: 'TP.HCM — Nghịch lý NO2 giao thông đô thị',
    subtitle:
      'Dù US AQI TB thấp nhất (81,56), nồng độ NO2 đạt 31,88 µg/m³ — cao nhất cả 3 đô thị, phản ánh áp lực phát thải giao thông dày đặc.',
    cameraPos: [6.8, 4.8, 12.2],
    target: [0.65, 1.6, 6.45],
  },
  {
    id: 'timeline',
    shortLabel: 'Tua 43 tháng',
    title: 'Dòng thời gian Khí quyển 2022–2026',
    subtitle:
      'Quan sát 3 tháp đô thị thở theo mùa: miền Bắc dâng cao mùa Đông–Xuân, đỉnh bất thường tháng 05/2023 và dịu xuống vào mùa mưa.',
    cameraPos: [12.4, 9.6, 11.4],
    target: [0.3, 1.8, -0.4],
  },
];

interface VietnamAirStageProps {
  bundle: AirQualityBundle;
  initialChapter?: StoryChapterId;
}

const CITY_IDS: readonly CityId[] = ['Hanoi', 'Haiphong', 'Ho Chi Minh City'];

function buildLandShape(coords: ReadonlyArray<{ x: number; z: number }>): THREE.Shape {
  const shape = new THREE.Shape();
  coords.forEach((pt, idx) => {
    // Shape2D lies on XY before rotateX(+PI/2) maps (x, y) -> (x, 0, y)
    if (idx === 0) shape.moveTo(pt.x, pt.z);
    else shape.lineTo(pt.x, pt.z);
  });
  shape.closePath();
  return shape;
}

export function VietnamAirStage({
  bundle,
  initialChapter = 'overview',
}: VietnamAirStageProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const labelRefs = useRef<Record<CityId, HTMLButtonElement | null>>({
    Hanoi: null,
    Haiphong: null,
    'Ho Chi Minh City': null,
  });

  const [chapterId, setChapterId] = useState<StoryChapterId>(initialChapter);
  const [motionPaused, setMotionPaused] = useState(() =>
    prefersReducedMotion(),
  );
  const [timelinePlaying, setTimelinePlaying] = useState(false);
  const [monthIdx, setMonthIdx] = useState(0);
  const [webglError, setWebglError] = useState(false);
  const [cameraNonce, setCameraNonce] = useState(0);

  // Sync external chapter jumps (e.g. from Command Palette)
  useEffect(() => {
    setChapterId(initialChapter);
    setCameraNonce((n) => n + 1);
    if (initialChapter === 'timeline') {
      setTimelinePlaying(!prefersReducedMotion());
    } else {
      setTimelinePlaying(false);
    }
  }, [initialChapter]);

  // Build sorted 43-month frames from aggregates.monthly_series
  const timelineFrames = useMemo(() => {
    const map = new Map<
      string,
      Partial<Record<CityId, { aqi: number; pm25: number; no2: number }>>
    >();
    for (const pt of bundle.aggregates.monthly_series) {
      let entry = map.get(pt.ym);
      if (!entry) {
        entry = {};
        map.set(pt.ym, entry);
      }
      entry[pt.city] = { aqi: pt.us_aqi, pm25: pt.pm2_5, no2: pt.no2 };
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([ym, cities]) => ({ ym, cities }));
  }, [bundle]);

  // Auto-advance timeline when playing
  useEffect(() => {
    if (chapterId !== 'timeline' || !timelinePlaying || motionPaused) {
      return;
    }
    const timer = window.setInterval(() => {
      setMonthIdx((prev) => (prev + 1) % Math.max(timelineFrames.length, 1));
    }, 650);
    return () => window.clearInterval(timer);
  }, [chapterId, timelinePlaying, motionPaused, timelineFrames.length]);

  // Compute live 3-city telemetry snapshot for the active chapter / month
  const snapshots = useMemo<Record<CityId, CitySnapshot>>(() => {
    const cityMap = new Map(bundle.cities.map((c) => [c.id, c]));

    if (chapterId === 'haiphong') {
      // Exact 2023-05-19 extreme day from daily records
      const peakDay = bundle.daily.filter((r) => r.d === '2023-05-19');
      const byCityIdx = new Map(peakDay.map((r) => [r.c, r]));
      const hanoiRow = byCityIdx.get(0);
      const hpRow = byCityIdx.get(1);
      const hcmRow = byCityIdx.get(2);
      const hpTop = bundle.aggregates.top10_worst[0];

      return {
        Hanoi: {
          id: 'Hanoi',
          nameVi: 'Hà Nội',
          aqi: hanoiRow?.aqi ?? 164.0,
          pm25: hanoiRow?.pm25 ?? 88.2,
          no2: hanoiRow?.no2 ?? 26.8,
          highlightNote: 'Ngày 19/05/2023 · Chịu ảnh hưởng lan tỏa',
        },
        Haiphong: {
          id: 'Haiphong',
          nameVi: 'Hải Phòng',
          aqi: hpTop?.us_aqi ?? hpRow?.aqi ?? 280.54,
          pm25: hpTop?.pm2_5 ?? hpRow?.pm25 ?? 228.02,
          no2: hpTop?.no2 ?? hpRow?.no2 ?? 35.73,
          highlightNote: 'ĐỈNH 19/05/2023 · PM10 330 µg/m³',
        },
        'Ho Chi Minh City': {
          id: 'Ho Chi Minh City',
          nameVi: 'TP.HCM',
          aqi: hcmRow?.aqi ?? 84.7,
          pm25: hcmRow?.pm25 ?? 28.4,
          no2: hcmRow?.no2 ?? 24.5,
          highlightNote: 'Ngày 19/05/2023 · Ổn định phía Nam',
        },
      };
    }

    if (chapterId === 'timeline' && timelineFrames[monthIdx]) {
      const frame = timelineFrames[monthIdx];
      return {
        Hanoi: {
          id: 'Hanoi',
          nameVi: 'Hà Nội',
          aqi: frame.cities.Hanoi?.aqi ?? 118.06,
          pm25: frame.cities.Hanoi?.pm25 ?? 44.8,
          no2: frame.cities.Hanoi?.no2 ?? 27.14,
          highlightNote: `Tháng ${frame.ym}`,
        },
        Haiphong: {
          id: 'Haiphong',
          nameVi: 'Hải Phòng',
          aqi: frame.cities.Haiphong?.aqi ?? 92.36,
          pm25: frame.cities.Haiphong?.pm25 ?? 32.33,
          no2: frame.cities.Haiphong?.no2 ?? 19.34,
          highlightNote: `Tháng ${frame.ym}`,
        },
        'Ho Chi Minh City': {
          id: 'Ho Chi Minh City',
          nameVi: 'TP.HCM',
          aqi: frame.cities['Ho Chi Minh City']?.aqi ?? 81.56,
          pm25: frame.cities['Ho Chi Minh City']?.pm25 ?? 26.33,
          no2: frame.cities['Ho Chi Minh City']?.no2 ?? 30.23,
          highlightNote: `Tháng ${frame.ym}`,
        },
      };
    }

    // Overview, Hanoi, HCMC chapters use real multi-year city summaries
    const hanoi = cityMap.get('Hanoi');
    const hp = cityMap.get('Haiphong');
    const hcm = cityMap.get('Ho Chi Minh City');

    return {
      Hanoi: {
        id: 'Hanoi',
        nameVi: 'Hà Nội',
        aqi: hanoi?.aqi_mean ?? 118.06,
        pm25: hanoi?.means.pm2_5 ?? 44.8,
        no2: hanoi?.means.nitrogen_dioxide ?? 27.14,
        highlightNote: `${hanoi?.pct_over_150.toFixed(1) ?? '24.0'}% ngày AQI > 150`,
      },
      Haiphong: {
        id: 'Haiphong',
        nameVi: 'Hải Phòng',
        aqi: hp?.aqi_mean ?? 92.36,
        pm25: hp?.means.pm2_5 ?? 32.33,
        no2: hp?.means.nitrogen_dioxide ?? 14.64,
        highlightNote: `Đỉnh ${hp?.aqi_max.toFixed(1) ?? '280.5'} (${hp?.aqi_max_date ?? '2023-05-19'})`,
      },
      'Ho Chi Minh City': {
        id: 'Ho Chi Minh City',
        nameVi: 'TP.HCM',
        aqi: hcm?.aqi_mean ?? 81.56,
        pm25: hcm?.means.pm2_5 ?? 26.33,
        no2: hcm?.means.nitrogen_dioxide ?? 31.88,
        highlightNote: `NO2 TB ${hcm?.means.nitrogen_dioxide.toFixed(2) ?? '31.88'} µg/m³ (#1)`,
      },
    };
  }, [bundle, chapterId, monthIdx, timelineFrames]);

  const activeChapter = useMemo(
    () => CHAPTERS.find((c) => c.id === chapterId) ?? CHAPTERS[0],
    [chapterId],
  );

  // Refs synced into the WebGL animation loop without re-initializing Three.js!
  const snapshotsRef = useRef(snapshots);
  const pausedRef = useRef(motionPaused);
  const chapterRef = useRef(activeChapter);
  const flyRequestRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: true,
    pos: new THREE.Vector3(...activeChapter.cameraPos),
    target: new THREE.Vector3(...activeChapter.target),
  });

  snapshotsRef.current = snapshots;
  pausedRef.current = motionPaused;
  chapterRef.current = activeChapter;

  useEffect(() => {
    flyRequestRef.current = {
      active: true,
      pos: new THREE.Vector3(...activeChapter.cameraPos),
      target: new THREE.Vector3(...activeChapter.target),
    };
  }, [activeChapter, cameraNonce]);

  // Main Three.js Observatory Engine
  useEffect(() => {
    const container = mountRef.current;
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
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#050914');
    scene.fog = new THREE.FogExp2(0x050914, 0.0175);

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 160);
    camera.position.set(...chapterRef.current.cameraPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.055;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minPolarAngle = 0.2;
    controls.minDistance = 5.5;
    controls.maxDistance = 30;
    controls.target.set(...chapterRef.current.target);
    controls.update();

    // Yield automated fly-to immediately if user interacts manually
    const onControlStart = () => {
      flyRequestRef.current.active = false;
    };
    controls.addEventListener('start', onControlStart);

    // Lighting
    const hemiLight = new THREE.HemisphereLight('#7dd3fc', '#0b1120', 0.9);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight('#e2e8f0', 1.1);
    dirLight.position.set(12, 18, 10);
    scene.add(dirLight);

    const rimLight = new THREE.DirectionalLight('#38bdf8', 0.65);
    rimLight.position.set(-14, 9, -12);
    scene.add(rimLight);

    // Holographic Ground Grid + Concentric Radar Rings
    const gridHelper = new THREE.GridHelper(44, 44, '#1e3a5f', '#0d1b33');
    gridHelper.position.y = -0.02;
    scene.add(gridHelper);

    const disposableGeos: THREE.BufferGeometry[] = [];
    const disposableMats: THREE.Material[] = [];

    const radarRingMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
    });
    disposableMats.push(radarRingMat);

    for (const r of [6, 10.5, 15.5]) {
      const ringGeo = new THREE.RingGeometry(r - 0.03, r + 0.03, 96);
      ringGeo.rotateX(-Math.PI / 2);
      disposableGeos.push(ringGeo);
      const ring = new THREE.Mesh(ringGeo, radarRingMat);
      ring.position.y = 0.01;
      scene.add(ring);
    }

    // Extruded Stylized Vietnam Mainland + Phu Quoc Relief
    const landMat = new THREE.MeshStandardMaterial({
      color: '#101d35',
      emissive: '#0a182e',
      emissiveIntensity: 0.5,
      roughness: 0.52,
      metalness: 0.38,
    });
    disposableMats.push(landMat);

    const outlineMat = new THREE.LineBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.78,
    });
    disposableMats.push(outlineMat);

    const addLandmass = (coords: ReadonlyArray<{ x: number; z: number }>) => {
      const shape = buildLandShape(coords);
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.24,
        bevelEnabled: true,
        bevelThickness: 0.05,
        bevelSize: 0.05,
        bevelSegments: 2,
      });
      geo.rotateX(Math.PI / 2);
      geo.translate(0, 0.24, 0);
      disposableGeos.push(geo);
      const mesh = new THREE.Mesh(geo, landMat);
      scene.add(mesh);

      const linePts = coords.map((p) => new THREE.Vector3(p.x, 0.3, p.z));
      const lineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
      disposableGeos.push(lineGeo);
      const outline = new THREE.LineLoop(lineGeo, outlineMat);
      scene.add(outline);
    };

    addLandmass(VIETNAM_OUTLINE_XZ);
    addLandmass(PHU_QUOC_OUTLINE_XZ);

    // Subtle Archipelago Markers (Hoàng Sa, Trường Sa)
    const islandMarkerGeo = new THREE.OctahedronGeometry(0.14, 0);
    const islandMarkerMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.7,
    });
    disposableGeos.push(islandMarkerGeo);
    disposableMats.push(islandMarkerMat);
    for (const marker of ARCHIPELAGO_MARKERS) {
      const m = new THREE.Mesh(islandMarkerGeo, islandMarkerMat);
      m.position.set(marker.pos.x, 0.28, marker.pos.z);
      scene.add(m);
    }

    // Shared glow particle texture
    const glowTex = createGlowParticleTexture();

    // Ambient Deep Sky Stars
    const skyStarCount = 650;
    const skyStarPos = new Float32Array(skyStarCount * 3);
    for (let i = 0; i < skyStarCount; i++) {
      skyStarPos[i * 3] = (Math.random() - 0.5) * 80;
      skyStarPos[i * 3 + 1] = 2 + Math.random() * 28;
      skyStarPos[i * 3 + 2] = (Math.random() - 0.5) * 80;
    }
    const skyStarGeo = new THREE.BufferGeometry();
    skyStarGeo.setAttribute('position', new THREE.BufferAttribute(skyStarPos, 3));
    const skyStarMat = new THREE.PointsMaterial({
      size: 0.22,
      map: glowTex,
      color: '#93c5fd',
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    disposableGeos.push(skyStarGeo);
    disposableMats.push(skyStarMat);
    const skyStars = new THREE.Points(skyStarGeo, skyStarMat);
    scene.add(skyStars);

    // Build 3 Luminous Data-Driven City Towers + Per-City PM2.5 Particle Clouds
    interface CityRig {
      id: CityId;
      group: THREE.Group;
      coreMesh: THREE.Mesh;
      coreMat: THREE.MeshStandardMaterial;
      shellMesh: THREE.Mesh;
      shellMat: THREE.MeshPhysicalMaterial;
      haloRing: THREE.Mesh;
      haloMat: THREE.MeshBasicMaterial;
      pulseRing: THREE.Mesh;
      pulseMat: THREE.MeshBasicMaterial;
      light: THREE.PointLight;
      cloudPoints: THREE.Points;
      cloudGeo: THREE.BufferGeometry;
      cloudMat: THREE.PointsMaterial;
      cloudSeed: Float32Array;
      currentHeight: number;
      currentColor: THREE.Color;
    }

    const cityRigs: Record<CityId, CityRig> = {} as Record<CityId, CityRig>;
    const particlesPerCity = 260;

    for (const id of CITY_IDS) {
      const anchor = CITY_STAGE_POSITIONS[id];
      const snap = snapshotsRef.current[id];
      const initialStyle = getAqiStyle(snap.aqi);
      const initialColor = new THREE.Color(initialStyle.hex);

      const group = new THREE.Group();
      group.position.set(anchor.x, 0.3, anchor.z);
      scene.add(group);

      // Metallic Base Pedestal
      const pedGeo = new THREE.CylinderGeometry(0.68, 0.84, 0.16, 6);
      const pedMat = new THREE.MeshStandardMaterial({
        color: '#1e293b',
        metalness: 0.7,
        roughness: 0.3,
      });
      disposableGeos.push(pedGeo);
      disposableMats.push(pedMat);
      const pedestal = new THREE.Mesh(pedGeo, pedMat);
      pedestal.position.y = 0.08;
      group.add(pedestal);

      // Inner Luminous Plasma Core (unit height scaled cleanly along Y)
      const coreGeo = new THREE.CylinderGeometry(0.24, 0.3, 1, 16);
      coreGeo.translate(0, 0.5, 0);
      const coreMat = new THREE.MeshStandardMaterial({
        color: initialColor,
        emissive: initialColor,
        emissiveIntensity: 1.5,
        roughness: 0.25,
        metalness: 0.1,
      });
      disposableGeos.push(coreGeo);
      disposableMats.push(coreMat);
      const coreMesh = new THREE.Mesh(coreGeo, coreMat);
      coreMesh.position.y = 0.16;
      group.add(coreMesh);

      // Outer Translucent Hexagonal Glass Column
      const shellGeo = new THREE.CylinderGeometry(0.54, 0.62, 1, 6, 1, false);
      shellGeo.translate(0, 0.5, 0);
      const shellMat = new THREE.MeshPhysicalMaterial({
        color: initialColor,
        emissive: initialColor,
        emissiveIntensity: 0.22,
        transparent: true,
        opacity: 0.28,
        roughness: 0.15,
        metalness: 0.1,
        transmission: 0.3,
        depthWrite: false,
      });
      disposableGeos.push(shellGeo);
      disposableMats.push(shellMat);
      const shellMesh = new THREE.Mesh(shellGeo, shellMat);
      shellMesh.position.y = 0.16;
      group.add(shellMesh);

      // Crown Orbiting Telemetry Ring
      const haloGeo = new THREE.TorusGeometry(0.74, 0.032, 12, 48);
      const haloMat = new THREE.MeshBasicMaterial({
        color: initialColor,
        transparent: true,
        opacity: 0.85,
      });
      disposableGeos.push(haloGeo);
      disposableMats.push(haloMat);
      const haloRing = new THREE.Mesh(haloGeo, haloMat);
      haloRing.rotation.x = Math.PI / 2 - 0.28;
      group.add(haloRing);

      // Ground Expanding Pulse Ring
      const pulseGeo = new THREE.RingGeometry(0.86, 0.96, 48);
      pulseGeo.rotateX(-Math.PI / 2);
      const pulseMat = new THREE.MeshBasicMaterial({
        color: initialColor,
        transparent: true,
        opacity: 0.6,
        side: THREE.DoubleSide,
      });
      disposableGeos.push(pulseGeo);
      disposableMats.push(pulseMat);
      const pulseRing = new THREE.Mesh(pulseGeo, pulseMat);
      pulseRing.position.y = 0.06;
      group.add(pulseRing);

      // Local Colored Glow PointLight
      const light = new THREE.PointLight(initialColor, 5.5, 11, 1.8);
      light.position.set(0, 2.8, 0);
      group.add(light);

      // City PM2.5 Particulate Vortex Cloud
      const cloudPos = new Float32Array(particlesPerCity * 3);
      const cloudSeed = new Float32Array(particlesPerCity * 3); // [angle, radiusNorm, heightNorm]
      for (let i = 0; i < particlesPerCity; i++) {
        const angle = Math.random() * Math.PI * 2;
        const radiusNorm = 0.35 + Math.random() * 1.15;
        const heightNorm = Math.random();
        cloudSeed[i * 3] = angle;
        cloudSeed[i * 3 + 1] = radiusNorm;
        cloudSeed[i * 3 + 2] = heightNorm;
        cloudPos[i * 3] = Math.cos(angle) * radiusNorm;
        cloudPos[i * 3 + 1] = heightNorm * 3.5 + 0.3;
        cloudPos[i * 3 + 2] = Math.sin(angle) * radiusNorm;
      }

      const cloudGeo = new THREE.BufferGeometry();
      cloudGeo.setAttribute('position', new THREE.BufferAttribute(cloudPos, 3));
      const cloudMat = new THREE.PointsMaterial({
        size: 0.25,
        map: glowTex,
        color: initialColor,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      disposableGeos.push(cloudGeo);
      disposableMats.push(cloudMat);
      const cloudPoints = new THREE.Points(cloudGeo, cloudMat);
      group.add(cloudPoints);

      const startH = Math.max(1.2, (snap.aqi / 280) * 6.8);
      coreMesh.scale.y = startH;
      shellMesh.scale.y = startH + 0.22;

      cityRigs[id] = {
        id,
        group,
        coreMesh,
        coreMat,
        shellMesh,
        shellMat,
        haloRing,
        haloMat,
        pulseRing,
        pulseMat,
        light,
        cloudPoints,
        cloudGeo,
        cloudMat,
        cloudSeed,
        currentHeight: startH,
        currentColor: initialColor.clone(),
      };
    }

    // Atmospheric Wind Stream Arcs Connecting Cities
    const arcPairs: ReadonlyArray<[CityId, CityId, number]> = [
      ['Hanoi', 'Haiphong', 2.4],
      ['Hanoi', 'Ho Chi Minh City', 4.6],
      ['Haiphong', 'Ho Chi Minh City', 3.9],
    ];
    const arcCurves: THREE.CatmullRomCurve3[] = [];
    const arcSparks: THREE.Mesh[] = [];

    const arcLineMat = new THREE.LineBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.32,
    });
    const sparkGeo = new THREE.SphereGeometry(0.11, 10, 10);
    const sparkMat = new THREE.MeshBasicMaterial({ color: '#7dd3fc' });
    disposableMats.push(arcLineMat, sparkMat);
    disposableGeos.push(sparkGeo);

    for (const [fromId, toId, peakY] of arcPairs) {
      const a = CITY_STAGE_POSITIONS[fromId];
      const b = CITY_STAGE_POSITIONS[toId];
      const mid = new THREE.Vector3((a.x + b.x) / 2, peakY, (a.z + b.z) / 2);
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(a.x, 0.7, a.z),
        mid,
        new THREE.Vector3(b.x, 0.7, b.z),
      ]);
      arcCurves.push(curve);
      const pts = curve.getPoints(48);
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      disposableGeos.push(lineGeo);
      scene.add(new THREE.Line(lineGeo, arcLineMat));

      const spark = new THREE.Mesh(sparkGeo, sparkMat);
      scene.add(spark);
      arcSparks.push(spark);
    }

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

    const tempVec = new THREE.Vector3();
    const targetCol = new THREE.Color();
    let rafId = 0;
    let elapsed = 0;
    let lastNow = performance.now();

    const animate = (now: number) => {
      rafId = window.requestAnimationFrame(animate);
      const dt = Math.min((now - lastNow) / 1000, 0.05);
      lastNow = now;

      const isPaused = pausedRef.current;
      if (!isPaused) {
        elapsed += dt;
      }

      // Smooth camera fly-to transition when switching story chapters
      if (flyRequestRef.current.active) {
        const lerpAlpha = isPaused ? 0.2 : 0.065;
        camera.position.lerp(flyRequestRef.current.pos, lerpAlpha);
        controls.target.lerp(flyRequestRef.current.target, lerpAlpha);
        if (
          camera.position.distanceTo(flyRequestRef.current.pos) < 0.06 &&
          controls.target.distanceTo(flyRequestRef.current.target) < 0.06
        ) {
          flyRequestRef.current.active = false;
        }
      } else if (!isPaused && chapterRef.current.id === 'overview') {
        // Gentle orbital breeze in Overview mode
        controls.autoRotate = true;
        controls.autoRotateSpeed = 0.45;
      } else {
        controls.autoRotate = false;
      }

      controls.update();

      const viewW = container.clientWidth;
      const viewH = container.clientHeight;

      // Update each city's tower geometry, lighting, particle storm & 2D projected HUD pin
      for (const id of CITY_IDS) {
        const rig = cityRigs[id];
        const snap = snapshotsRef.current[id];
        const targetH = Math.max(1.15, (snap.aqi / 280) * 6.8);
        const aqiHex = getAqiStyle(snap.aqi).hex;
        targetCol.set(aqiHex);

        rig.currentHeight += (targetH - rig.currentHeight) * 0.09;
        rig.currentColor.lerp(targetCol, 0.09);

        rig.coreMesh.scale.y = rig.currentHeight;
        rig.shellMesh.scale.y = rig.currentHeight + 0.24;

        rig.coreMat.color.copy(rig.currentColor);
        rig.coreMat.emissive.copy(rig.currentColor);
        rig.shellMat.color.copy(rig.currentColor);
        rig.shellMat.emissive.copy(rig.currentColor);
        rig.haloMat.color.copy(rig.currentColor);
        rig.pulseMat.color.copy(rig.currentColor);
        rig.cloudMat.color.copy(rig.currentColor);
        rig.light.color.copy(rig.currentColor);

        rig.light.position.y = rig.currentHeight + 0.9;
        rig.light.intensity = 4.2 + (snap.aqi / 280) * 6.0;

        rig.haloRing.position.y = rig.currentHeight + 0.55;
        if (!isPaused) {
          rig.haloRing.rotation.z = elapsed * 0.7;
          const pulseCycle = (elapsed * 0.55 + (id === 'Haiphong' ? 0.33 : id === 'Ho Chi Minh City' ? 0.66 : 0)) % 1;
          const scalePulse = 1 + pulseCycle * (0.9 + (snap.aqi / 280) * 1.1);
          rig.pulseRing.scale.set(scalePulse, scalePulse, 1);
          rig.pulseMat.opacity = (1 - pulseCycle) * 0.65;
        }

        // Swirl PM2.5 particulate cloud scaled by PM2.5 intensity
        const swirlSpeed = 0.45 + Math.min(snap.pm25 / 120, 1.8);
        const spreadScale = 0.85 + Math.min(snap.pm25 / 140, 1.25);
        rig.cloudMat.size = 0.2 + Math.min(snap.pm25 / 260, 0.2);

        if (!isPaused) {
          const pAttr = rig.cloudGeo.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i < particlesPerCity; i++) {
            const baseAngle = rig.cloudSeed[i * 3];
            const radNorm = rig.cloudSeed[i * 3 + 1];
            let hNorm = rig.cloudSeed[i * 3 + 2] + dt * 0.12 * swirlSpeed;
            if (hNorm > 1) hNorm -= 1;
            rig.cloudSeed[i * 3 + 2] = hNorm;

            const angle = baseAngle + elapsed * swirlSpeed * (0.6 + (1 - radNorm) * 0.4);
            const r = (0.55 + radNorm * 1.15) * spreadScale;
            pAttr.setXYZ(
              i,
              Math.cos(angle) * r,
              0.35 + hNorm * (rig.currentHeight + 1.1),
              Math.sin(angle) * r,
            );
          }
          pAttr.needsUpdate = true;
        }

        // Project 3D crown position to 2D overlay badge via GPU transform
        const el = labelRefs.current[id];
        if (el && viewW > 0 && viewH > 0) {
          tempVec.set(
            rig.group.position.x,
            rig.group.position.y + rig.currentHeight + 1.15,
            rig.group.position.z,
          );
          tempVec.project(camera);
          const visible = tempVec.z < 1 && tempVec.z > -1;
          if (visible) {
            const pinShiftX =
              id === 'Hanoi' ? -30 : id === 'Haiphong' ? 30 : 0;
            const x = (tempVec.x * 0.5 + 0.5) * viewW + pinShiftX;
            const y = (-tempVec.y * 0.5 + 0.5) * viewH;
            el.style.opacity = '1';
            el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
          } else {
            el.style.opacity = '0';
          }
        }
      }

      // Animate corridor telemetry sparks along curves
      if (!isPaused) {
        arcCurves.forEach((curve, idx) => {
          const t = (elapsed * 0.22 + idx * 0.33) % 1;
          curve.getPointAt(t, arcSparks[idx].position);
        });
        skyStars.rotation.y = elapsed * 0.008;
      }

      renderer.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      resizeObserver.disconnect();
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
      glowTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const currentFrameYm = timelineFrames[monthIdx]?.ym ?? '2022-08';

  const handleCityPinClick = (id: CityId) => {
    const nextChapter: StoryChapterId =
      id === 'Hanoi'
        ? 'hanoi'
        : id === 'Haiphong'
          ? 'haiphong'
          : 'hcmc';
    setChapterId(nextChapter);
    setTimelinePlaying(false);
    setCameraNonce((n) => n + 1);
  };

  return (
    <div className="relative h-[calc(100dvh-7.25rem)] min-h-[560px] w-full overflow-hidden bg-canvas">
      {/* Full-viewport Three.js WebGL Canvas */}
      <div
        ref={mountRef}
        className="h-full w-full cursor-grab active:cursor-grabbing"
        aria-label="Sân khấu 3D chất lượng không khí Việt Nam"
      />

      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/90 p-6 text-center">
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

      {/* Projected 3D-to-2D Floating City HUD Pins */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {CITY_IDS.map((id) => {
          const snap = snapshots[id];
          const style = getAqiStyle(snap.aqi);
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
                boxShadow: `0 0 28px -8px ${style.glowRgba}`,
              }}
              className="pointer-events-auto absolute top-0 left-0 cursor-pointer rounded-xl border border-slate-700/80 bg-slate-950/85 px-3 py-2 text-left backdrop-blur-md transition-colors hover:border-slate-400 focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              <div className="flex items-center gap-2">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: style.hex }}
                />
                <span className="text-xs font-bold tracking-tight text-slate-100">
                  {snap.nameVi}
                </span>
                <span
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${style.badgeClass}`}
                >
                  {snap.aqi.toFixed(1)}
                </span>
              </div>
              <div className="mt-1 flex items-center gap-2 font-mono text-[10px] text-slate-400">
                <span>PM2.5: {snap.pm25.toFixed(1)}</span>
                <span>·</span>
                <span>NO2: {snap.no2.toFixed(1)}</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Top-Left Narrative HUD Card */}
      <div className="pointer-events-none absolute top-4 left-4 right-4 z-10 flex flex-wrap items-start justify-between gap-3 sm:top-5 sm:left-6 sm:right-6">
        <div className="glass-panel pointer-events-auto max-w-md rounded-2xl p-4 sm:p-5">
          <div className="flex items-center gap-2 font-mono text-[11px] font-medium text-sky-300">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>THREE.JS 3D OBSERVATORY</span>
            {chapterId === 'haiphong' && (
              <span className="inline-flex items-center gap-1 rounded bg-purple-500/20 px-1.5 py-0.5 text-[10px] text-purple-200">
                <Flame className="h-3 w-3" aria-hidden="true" />
                EXTREME EVENT
              </span>
            )}
          </div>
          <h2 className="mt-1.5 text-lg font-bold tracking-tight text-slate-50 sm:text-xl">
            {activeChapter.title}
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-300 sm:text-sm">
            {activeChapter.subtitle}
          </p>

          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-800/80 pt-3">
            {CITY_IDS.map((id) => {
              const snap = snapshots[id];
              const style = getAqiStyle(snap.aqi);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleCityPinClick(id)}
                  className="cursor-pointer rounded-lg border border-slate-800/80 bg-slate-950/60 px-2 py-1.5 text-left transition-colors hover:border-slate-600 focus-visible:outline-2 focus-visible:outline-sky-400"
                >
                  <div className="text-[10px] text-slate-400">{snap.nameVi}</div>
                  <div
                    className="font-mono text-sm font-bold tabular-nums"
                    style={{ color: style.hex }}
                  >
                    {snap.aqi.toFixed(1)}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Top-Right Camera & Motion Controls (WCAG 2.2.2 Pause/Play) */}
        <div className="glass-panel pointer-events-auto flex items-center gap-2 rounded-xl p-2">
          <button
            type="button"
            onClick={() => setMotionPaused((p) => !p)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/90 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-sky-500/50 hover:text-sky-200 focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            {motionPaused ? (
              <>
                <Play className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                <span>Tiếp tục 3D</span>
              </>
            ) : (
              <>
                <Pause className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                <span>Tạm dừng 3D</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setCameraNonce((n) => n + 1)}
            title="Đặt lại góc quay camera"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/90 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Đặt lại góc</span>
          </button>
        </div>
      </div>

      {/* Bottom Dock: 5 Story Chapters + Optional 43-Month Timeline Scrubber */}
      <div className="pointer-events-none absolute right-4 bottom-4 left-4 z-10 flex flex-col items-center gap-3 sm:right-6 sm:bottom-5 sm:left-6">
        {chapterId === 'timeline' && timelineFrames.length > 0 && (
          <div className="glass-panel pointer-events-auto flex w-full max-w-2xl flex-wrap items-center gap-3 rounded-2xl px-4 py-3">
            <button
              type="button"
              onClick={() => {
                if (motionPaused) setMotionPaused(false);
                setTimelinePlaying((p) => !p);
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-sky-500/20 px-3 py-1.5 text-xs font-semibold text-sky-200 ring-1 ring-sky-400/40 transition-colors hover:bg-sky-500/30 focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              {timelinePlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Dừng tua</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Chạy 43 tháng</span>
                </>
              )}
            </button>

            <span className="min-w-20 font-mono text-sm font-bold text-sky-300 tabular-nums">
              {currentFrameYm}
            </span>

            <input
              type="range"
              min={0}
              max={timelineFrames.length - 1}
              value={monthIdx}
              onChange={(event) => {
                setTimelinePlaying(false);
                setMonthIdx(Number(event.target.value));
              }}
              aria-label="Thanh trượt dòng thời gian theo tháng từ 2022 đến 2026"
              className="air-slider flex-1 cursor-pointer"
            />

            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              {monthIdx + 1}/{timelineFrames.length}
            </span>
          </div>
        )}

        <div className="glass-panel pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-2xl p-1.5">
          {CHAPTERS.map((chap) => {
            const active = chap.id === chapterId;
            return (
              <button
                key={chap.id}
                type="button"
                onClick={() => {
                  setChapterId(chap.id);
                  setCameraNonce((n) => n + 1);
                  setTimelinePlaying(
                    chap.id === 'timeline' && !prefersReducedMotion(),
                  );
                }}
                aria-pressed={active}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 sm:text-sm ${
                  active
                    ? 'bg-sky-500/25 text-sky-100 ring-1 ring-sky-400/50'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                {chap.id === 'timeline' ? (
                  <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
                ) : chap.id === 'overview' ? (
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Wind className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{chap.shortLabel}</span>
              </button>
            );
          })}
        </div>

        <p className="hidden font-mono text-[11px] text-slate-400/80 sm:block">
          Kéo chuột để xoay tự do 360° · Cuộn để phóng to/thu nhỏ · Nhấn vào thẻ thành phố để bay camera trực tiếp
        </p>
      </div>
    </div>
  );
}
