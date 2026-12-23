import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  Atom,
  Compass,
  Flame,
  Orbit,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AirQualityBundle, CityId, DailyRecord } from '../../types/airQuality';
import { CITY_BRAND_COLORS, getAqiStyle } from '../../lib/aqiScale';
import { createGlowParticleTexture, prefersReducedMotion } from './textureUtils';

type CubeZAxis = 'no2' | 'pm10';
type CityFilter = 'ALL' | CityId;

interface PollutionCube3DProps {
  bundle: AirQualityBundle;
}

const CITY_ORDER: readonly CityId[] = ['Hanoi', 'Haiphong', 'Ho Chi Minh City'];
const CUBE_W = 11.0; // X: PM2.5 (0..235)
const CUBE_H = 7.4;  // Y: US AQI (0..290)
const CUBE_D = 10.0; // Z: NO2 (0..80) or PM10 (0..320)

function recordToCoords(rec: DailyRecord, zAxis: CubeZAxis): [number, number, number] {
  const xNorm = Math.min(1, rec.pm25 / 230);
  const yNorm = Math.min(1, rec.aqi / 285);
  const zMax = zAxis === 'no2' ? 75 : 300;
  const zRaw = zAxis === 'no2' ? rec.no2 : rec.pm10;
  const zNorm = Math.min(1, zRaw / zMax);

  return [
    (xNorm - 0.5) * CUBE_W,
    yNorm * CUBE_H,
    (zNorm - 0.5) * CUBE_D,
  ];
}

export function PollutionCube3D({ bundle }: PollutionCube3DProps) {
  const [cityFilter, setCityFilter] = useState<CityFilter>('ALL');
  const [zAxis, setZAxis] = useState<CubeZAxis>('no2');
  const [outliersOnly, setOutliersOnly] = useState(false);
  const [autoRotate, setAutoRotate] = useState(true);
  const [webglFailed, setWebglFailed] = useState(false);
  const [hovered, setHovered] = useState<DailyRecord | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const zAxisRef = useRef<CubeZAxis>(zAxis);
  const cityFilterRef = useRef<CityFilter>(cityFilter);
  const outliersOnlyRef = useRef<boolean>(outliersOnly);
  const autoRotateRef = useRef<boolean>(autoRotate);
  const resetCamRef = useRef<(() => void) | null>(null);
  const zoomFnRef = useRef<((factor: number) => void) | null>(null);

  zAxisRef.current = zAxis;
  cityFilterRef.current = cityFilter;
  outliersOnlyRef.current = outliersOnly;
  autoRotateRef.current = autoRotate;

  const targetPositionsRef = useRef<Float32Array>(
    new Float32Array(bundle.daily.length * 3),
  );
  const targetColorsRef = useRef<Float32Array>(
    new Float32Array(bundle.daily.length * 3),
  );
  const peakRecord = useMemo(() => {
    let best = bundle.daily[0];
    for (const rec of bundle.daily) {
      if (rec.aqi > best.aqi) best = rec;
    }
    return best;
  }, [bundle.daily]);

  const peakPosRef = useRef<THREE.Vector3>(new THREE.Vector3());

  // Recompute target 3D point cloud coordinates & highlight colors on filter / axis change
  useEffect(() => {
    const cityColors = CITY_ORDER.map((id) => new THREE.Color(CITY_BRAND_COLORS[id].stroke));
    const outlierColor = new THREE.Color('#fde047');
    const dimColor = new THREE.Color('#1f262e');

    for (let i = 0; i < bundle.daily.length; i++) {
      const rec = bundle.daily[i];
      const [x, y, z] = recordToCoords(rec, zAxis);
      targetPositionsRef.current[i * 3] = x;
      targetPositionsRef.current[i * 3 + 1] = y;
      targetPositionsRef.current[i * 3 + 2] = z;

      const recCity = CITY_ORDER[rec.c];
      const matchesCity = cityFilter === 'ALL' || recCity === cityFilter;
      const matchesOutlier = !outliersOnly || rec.z;

      let c: THREE.Color;
      if (!matchesCity || !matchesOutlier) {
        c = dimColor;
      } else if (rec.z && outliersOnly) {
        c = outlierColor;
      } else {
        c = cityColors[rec.c] ?? cityColors[0];
      }

      targetColorsRef.current[i * 3] = c.r;
      targetColorsRef.current[i * 3 + 1] = c.g;
      targetColorsRef.current[i * 3 + 2] = c.b;
    }

    const [px, py, pz] = recordToCoords(peakRecord, zAxis);
    peakPosRef.current.set(px, py, pz);
  }, [bundle.daily, cityFilter, zAxis, outliersOnly, peakRecord]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const motionScale = prefersReducedMotion() ? 0.68 : 1.0;
    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, window.innerWidth < 768 ? 1.5 : 1.75),
    );
    const width = container.clientWidth || 900;
    const height = container.clientHeight || 420;
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    const defaultPos = new THREE.Vector3(11.4, 7.2, 12.2);
    camera.position.copy(defaultPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.target.set(0, CUBE_H * 0.42, 0);
    controls.minDistance = 3.2;
    controls.maxDistance = 26;
    controls.autoRotate = autoRotateRef.current;
    controls.autoRotateSpeed = 0.85 * motionScale;

    resetCamRef.current = () => {
      camera.position.copy(defaultPos);
      controls.target.set(0, CUBE_H * 0.42, 0);
      controls.update();
    };

    zoomFnRef.current = (factor: number) => {
      const offset = camera.position.clone().sub(controls.target);
      const nextDist = Math.max(
        controls.minDistance,
        Math.min(controls.maxDistance, offset.length() * factor),
      );
      offset.setLength(nextDist);
      camera.position.copy(controls.target).add(offset);
      controls.update();
    };

    // Subtle glowing bounding wireframe cube + floor grid
    const boxGeo = new THREE.BoxGeometry(CUBE_W, CUBE_H, CUBE_D);
    const boxEdges = new THREE.EdgesGeometry(boxGeo);
    const boxLines = new THREE.LineSegments(
      boxEdges,
      new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.16,
      }),
    );
    boxLines.position.y = CUBE_H / 2;
    scene.add(boxLines);
    boxGeo.dispose();

    const floorGrid = new THREE.GridHelper(12, 12, 0x26303b, 0x151a1f);
    floorGrid.position.y = -0.02;
    scene.add(floorGrid);

    // WHO/Unhealthy AQI=150 horizontal reference plane inside the cube
    const threshY = (150 / 285) * CUBE_H;
    const threshGeo = new THREE.PlaneGeometry(CUBE_W, CUBE_D);
    threshGeo.rotateX(-Math.PI / 2);
    const threshMat = new THREE.MeshBasicMaterial({
      color: 0xf06a5b,
      transparent: true,
      opacity: 0.075,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const threshPlane = new THREE.Mesh(threshGeo, threshMat);
    threshPlane.position.y = threshY;
    scene.add(threshPlane);

    // Continuous sweeping translucent lidar scan-plane across the 3D point cloud
    const scanGeo = new THREE.PlaneGeometry(CUBE_W, CUBE_D);
    scanGeo.rotateX(-Math.PI / 2);
    const scanMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const scanPlane = new THREE.Mesh(scanGeo, scanMat);
    scanPlane.position.y = 0.5;
    scene.add(scanPlane);

    const scanEdgeBox = new THREE.BoxGeometry(CUBE_W, 0.02, CUBE_D);
    const scanEdgeGeo = new THREE.EdgesGeometry(scanEdgeBox);
    scanEdgeBox.dispose();
    const scanEdgeMat = new THREE.LineBasicMaterial({
      color: 0x7ee0a3,
      transparent: true,
      opacity: 0.35,
    });
    const scanEdge = new THREE.LineSegments(scanEdgeGeo, scanEdgeMat);
    scanEdge.position.y = 0.5;
    scene.add(scanEdge);

    // 3,882 real daily observation points
    const count = bundle.daily.length;
    const currentPos = new Float32Array(targetPositionsRef.current);
    const currentCol = new Float32Array(targetColorsRef.current);

    const pointsGeo = new THREE.BufferGeometry();
    pointsGeo.setAttribute('position', new THREE.BufferAttribute(currentPos, 3));
    pointsGeo.setAttribute('color', new THREE.BufferAttribute(currentCol, 3));

    const glowTex = createGlowParticleTexture();
    const pointsMat = new THREE.PointsMaterial({
      size: 0.24,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const cloud = new THREE.Points(pointsGeo, pointsMat);
    cloud.frustumCulled = false;
    scene.add(cloud);

    // Continuous floating ambient atmospheric dust inside the 3D space (stays vivid when zoomed in)
    const ambCount = 260;
    const ambPos = new Float32Array(ambCount * 3);
    const ambPhases = new Float32Array(ambCount);
    const ambSpeeds = new Float32Array(ambCount);
    for (let i = 0; i < ambCount; i++) {
      ambPos[i * 3] = (Math.random() - 0.5) * CUBE_W;
      ambPos[i * 3 + 1] = Math.random() * CUBE_H;
      ambPos[i * 3 + 2] = (Math.random() - 0.5) * CUBE_D;
      ambPhases[i] = Math.random() * Math.PI * 2;
      ambSpeeds[i] = 0.35 + Math.random() * 0.75;
    }
    const ambGeo = new THREE.BufferGeometry();
    const ambPosAttr = new THREE.BufferAttribute(ambPos, 3);
    ambPosAttr.setUsage(THREE.DynamicDrawUsage);
    ambGeo.setAttribute('position', ambPosAttr);
    const ambMat = new THREE.PointsMaterial({
      size: 0.14,
      map: glowTex,
      color: 0x7ee0a3,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ambDust = new THREE.Points(ambGeo, ambMat);
    ambDust.frustumCulled = false;
    scene.add(ambDust);

    // Peak 19/05/2023 beacon ring + vertical stem
    const peakGroup = new THREE.Group();
    const peakOrbGeo = new THREE.OctahedronGeometry(0.2, 1);
    const peakOrbMat = new THREE.MeshBasicMaterial({ color: 0xfb923c });
    const peakOrb = new THREE.Mesh(peakOrbGeo, peakOrbMat);
    peakGroup.add(peakOrb);

    const peakRingGeo = new THREE.RingGeometry(0.28, 0.42, 32);
    peakRingGeo.rotateX(-Math.PI / 2);
    const peakRingMat = new THREE.MeshBasicMaterial({
      color: 0xfb923c,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
    });
    const peakRing = new THREE.Mesh(peakRingGeo, peakRingMat);
    peakGroup.add(peakRing);
    scene.add(peakGroup);

    const stemPos = new Float32Array(6);
    const stemGeo = new THREE.BufferGeometry();
    stemGeo.setAttribute('position', new THREE.BufferAttribute(stemPos, 3));
    const stemMat = new THREE.LineBasicMaterial({
      color: 0xfb923c,
      transparent: true,
      opacity: 0.6,
    });
    const stemLine = new THREE.Line(stemGeo, stemMat);
    scene.add(stemLine);

    // Raycaster for hovering real points
    const raycaster = new THREE.Raycaster();
    raycaster.params.Points.threshold = 0.26;
    const pointerNdc = new THREE.Vector2();
    let pointerActive = false;

    const onPointerMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      pointerActive = true;
    };
    const onPointerLeave = () => {
      pointerActive = false;
      setHovered(null);
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);

    let isVisible = true;
    const interObs = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 },
    );
    interObs.observe(container);

    const resizeObs = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w > 0 && h > 0) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObs.observe(container);

    let rafId = 0;
    let elapsed = 0;
    let lastTime = performance.now();
    let rayTick = 0;

    const animate = (now: number) => {
      rafId = window.requestAnimationFrame(animate);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      if (!isVisible || document.visibilityState === 'hidden') return;

      elapsed += dt * motionScale;
      controls.autoRotate = autoRotateRef.current;
      controls.autoRotateSpeed = 0.85 * motionScale;
      controls.update();

      const posAttr = pointsGeo.attributes.position as THREE.BufferAttribute;
      const colAttr = pointsGeo.attributes.color as THREE.BufferAttribute;
      const posArr = posAttr.array as Float32Array;
      const colArr = colAttr.array as Float32Array;
      const tPos = targetPositionsRef.current;
      const tCol = targetColorsRef.current;
      const lerpFactor = 0.11;

      let posDirty = false;
      let colDirty = false;
      for (let i = 0; i < count * 3; i++) {
        const dp = tPos[i] - posArr[i];
        if (Math.abs(dp) > 0.002) {
          posArr[i] += dp * lerpFactor;
          posDirty = true;
        }
        const dc = tCol[i] - colArr[i];
        if (Math.abs(dc) > 0.004) {
          colArr[i] += dc * lerpFactor;
          colDirty = true;
        }
      }
      if (posDirty) posAttr.needsUpdate = true;
      if (colDirty) colAttr.needsUpdate = true;

      peakGroup.position.lerp(peakPosRef.current, lerpFactor);
      const sArr = (stemGeo.attributes.position as THREE.BufferAttribute).array as Float32Array;
      sArr[0] = peakGroup.position.x;
      sArr[1] = 0;
      sArr[2] = peakGroup.position.z;
      sArr[3] = peakGroup.position.x;
      sArr[4] = peakGroup.position.y;
      sArr[5] = peakGroup.position.z;
      stemGeo.attributes.position.needsUpdate = true;

      // Continuous glowing lidar sweep + peak beacon pulse
      const scanY = (Math.sin(elapsed * 0.72) * 0.5 + 0.5) * CUBE_H;
      scanPlane.position.y = scanY;
      scanEdge.position.y = scanY;
      scanMat.opacity = 0.05 + Math.sin(elapsed * 1.44) * 0.035;

      peakOrb.rotation.y = elapsed * 1.8;
      peakOrb.rotation.x = Math.sin(elapsed * 1.1) * 0.35;
      const sc = 1 + Math.sin(elapsed * 3.2) * 0.28;
      peakRing.scale.set(sc, sc, 1);
      peakRingMat.opacity = 0.52 + Math.cos(elapsed * 3.2) * 0.28;

      // Continuous drifting ambient dust motes visible even when zoomed inside the cube
      for (let i = 0; i < ambCount; i++) {
        let ax = ambPos[i * 3] + dt * motionScale * ambSpeeds[i] * 0.65;
        let ay =
          ambPos[i * 3 + 1] +
          Math.sin(elapsed * 1.2 + ambPhases[i]) * dt * motionScale * 0.25;
        if (ax > CUBE_W / 2) ax = -CUBE_W / 2;
        if (ay > CUBE_H) ay = 0.1;
        else if (ay < 0.05) ay = CUBE_H - 0.1;
        ambPos[i * 3] = ax;
        ambPos[i * 3 + 1] = ay;
      }
      ambPosAttr.needsUpdate = true;

      rayTick += dt;
      if (pointerActive && rayTick > 0.07) {
        rayTick = 0;
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObject(cloud, false);
        if (hits.length > 0 && hits[0].index !== undefined) {
          const hitRec = bundle.daily[hits[0].index];
          if (hitRec) {
            const recCity = CITY_ORDER[hitRec.c];
            const okCity =
              cityFilterRef.current === 'ALL' || recCity === cityFilterRef.current;
            const okOut = !outliersOnlyRef.current || hitRec.z;
            if (okCity && okOut) {
              setHovered(hitRec);
            }
          }
        } else {
          setHovered(null);
        }
      }

      renderer.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      interObs.disconnect();
      resizeObs.disconnect();
      controls.dispose();
      boxEdges.dispose();
      (boxLines.material as THREE.Material).dispose();
      threshGeo.dispose();
      threshMat.dispose();
      scanGeo.dispose();
      scanMat.dispose();
      scanEdgeGeo.dispose();
      scanEdgeMat.dispose();
      pointsGeo.dispose();
      pointsMat.dispose();
      ambGeo.dispose();
      ambMat.dispose();
      peakOrbGeo.dispose();
      peakOrbMat.dispose();
      peakRingGeo.dispose();
      peakRingMat.dispose();
      stemGeo.dispose();
      stemMat.dispose();
      glowTex.dispose();
      renderer.dispose();
      try {
        const gl = renderer.getContext();
        if (gl && !gl.isContextLost()) {
          renderer.forceContextLoss();
        }
      } catch {
        // Ignore
      }
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [bundle.daily]);

  const hoveredCity = hovered ? CITY_ORDER[hovered.c] : null;
  const hoveredStyle = hovered ? getAqiStyle(hovered.aqi) : null;

  return (
    <section
      id="section-galaxy-3d"
      className="glass-panel scroll-mt-24 overflow-hidden rounded-[28px] p-5 sm:p-6"
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-widest text-[#38BDF8]">
            <Atom className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Three.js 3D Point Cloud · {bundle.daily.length.toLocaleString('vi-VN')} ngày quan trắc thật</span>
          </div>
          <h2 className="mt-1 text-xl font-extrabold tracking-tight text-white sm:text-2xl">
            Không gian 3D Đa biến: PM2.5 × US AQI × {zAxis === 'no2' ? 'NO2' : 'PM10'}
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-neutral-400">
            {zAxis === 'no2'
              ? 'Chuyển trục Z sang NO2 để thấy ngay Nghịch lý 03 bằng mắt thường: đám mây xanh ngọc TP.HCM ở tầng US AQI thấp nhưng vươn xa nhất theo trục NO2 giao thông!'
              : 'Quan sát tương quan tuyến tính cực mạnh giữa PM2.5, PM10 và US AQI — cùng điểm đột biến Hải Phòng 19/05/2023 tách biệt hoàn toàn trên đỉnh không gian.'}
          </p>
        </div>

        {/* Z-axis & Outlier switches */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.04] p-1">
            <button
              type="button"
              onClick={() => setZAxis('no2')}
              aria-pressed={zAxis === 'no2'}
              className={`cursor-pointer rounded-full px-3 py-1 text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-[#7EE0A3] ${
                zAxis === 'no2'
                  ? 'bg-[#7EE0A3] text-[#0B0D0F]'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              Trục Z: NO2
            </button>
            <button
              type="button"
              onClick={() => setZAxis('pm10')}
              aria-pressed={zAxis === 'pm10'}
              className={`cursor-pointer rounded-full px-3 py-1 text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-[#38BDF8] ${
                zAxis === 'pm10'
                  ? 'bg-[#38BDF8] text-[#0B0D0F]'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              Trục Z: PM10
            </button>
          </div>

          <button
            type="button"
            onClick={() => setOutliersOnly((v) => !v)}
            aria-pressed={outliersOnly}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-amber-300 ${
              outliersOnly
                ? 'border-amber-400/60 bg-amber-400/20 text-amber-200'
                : 'border-white/[0.1] bg-white/[0.04] text-neutral-300 hover:text-white'
            }`}
          >
            <Flame className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
            <span>Ngoại lai |Z|&gt;3</span>
          </button>
        </div>
      </div>

      {/* City filters + Camera controls */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', ...CITY_ORDER] as const).map((item) => {
            const active = cityFilter === item;
            const brand = item === 'ALL' ? null : CITY_BRAND_COLORS[item];
            return (
              <button
                key={item}
                type="button"
                onClick={() => setCityFilter(item)}
                aria-pressed={active}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#7EE0A3] ${
                  active
                    ? 'border-white/30 bg-white/[0.12] text-white'
                    : 'border-white/[0.07] bg-white/[0.03] text-neutral-400 hover:text-white'
                }`}
              >
                {brand && (
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: brand.stroke }}
                  />
                )}
                <span>{brand ? brand.nameVi : 'Tất cả 3 đô thị'}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            aria-pressed={autoRotate}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-[#7EE0A3] ${
              autoRotate
                ? 'border-[#7EE0A3]/60 bg-[#7EE0A3]/18 text-[#7EE0A3]'
                : 'border-white/[0.1] bg-white/[0.05] text-neutral-200 hover:bg-white/[0.11] hover:text-white'
            }`}
          >
            <Orbit
              className={`h-3.5 w-3.5 ${autoRotate ? 'animate-spin' : ''}`}
              style={autoRotate ? { animationDuration: '6s' } : undefined}
              aria-hidden="true"
            />
            <span>Xoay 360°</span>
          </button>
          <button
            type="button"
            onClick={() => zoomFnRef.current?.(0.75)}
            aria-label="Phóng to không gian 3D"
            title="Zoom vào"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.05] text-neutral-200 hover:bg-white/[0.11] hover:text-white focus-visible:outline-2 focus-visible:outline-[#7EE0A3]"
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => zoomFnRef.current?.(1.3)}
            aria-label="Thu nhỏ không gian 3D"
            title="Zoom ra"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.05] text-neutral-200 hover:bg-white/[0.11] hover:text-white focus-visible:outline-2 focus-visible:outline-[#7EE0A3]"
          >
            <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => resetCamRef.current?.()}
            aria-label="Đặt lại góc nhìn gốc"
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.05] px-2.5 py-1.5 text-[11px] font-semibold text-neutral-200 hover:bg-white/[0.11] hover:text-white focus-visible:outline-2 focus-visible:outline-[#7EE0A3] sm:h-auto sm:px-3"
          >
            <RotateCcw className="h-3 w-3 text-neutral-300" aria-hidden="true" />
            <span className="hidden sm:inline">Góc nhìn gốc</span>
          </button>
        </div>
      </div>

      {/* 3D Canvas */}
      <div className="relative mt-4 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0B0D0F]/90">
        {webglFailed ? (
          <div className="flex h-[280px] items-center justify-center p-6 text-center text-sm text-neutral-400 sm:h-[340px]">
            WebGL không khả dụng — vui lòng dùng biểu đồ Scatter 2D ở ngay bên dưới.
          </div>
        ) : (
          <div
            ref={containerRef}
            className="h-[290px] w-full cursor-grab active:cursor-grabbing sm:h-[380px] lg:h-[420px] short-landscape:h-[240px]"
            role="img"
            aria-label="Đám mây điểm 3D Three.js biểu diễn 3.882 ngày quan trắc theo PM2.5, US AQI và NO2/PM10"
          />
        )}

        {/* Peak 19/05/2023 Pin HUD */}
        <div className="pointer-events-none absolute left-2.5 top-2.5 rounded-2xl border border-[#FB923C]/35 bg-[#0B0D0F]/84 px-3 py-1.5 backdrop-blur-md sm:left-3.5 sm:top-3.5 sm:px-3.5 sm:py-2">
          <p className="font-mono text-[9px] font-bold uppercase tracking-wider text-[#FB923C] sm:text-[10px]">
            Đỉnh cực đại 2022–2026
          </p>
          <p className="mt-0.5 font-mono text-[11px] font-bold text-white sm:text-xs">
            Hải Phòng · {peakRecord.d} · AQI {peakRecord.aqi.toFixed(1)}
          </p>
          <p className="hidden font-mono text-[10px] text-neutral-400 sm:block">
            PM2.5: {peakRecord.pm25.toFixed(1)} · PM10: {peakRecord.pm10.toFixed(1)} µg/m³
          </p>
        </div>

        {/* Hover Point Inspector */}
        {hovered && hoveredCity && hoveredStyle && (
          <div className="pointer-events-none absolute right-3.5 top-3.5 rounded-2xl border border-white/20 bg-[#0B0D0F]/90 px-3.5 py-2.5 text-right backdrop-blur-md">
            <div className="flex items-center justify-end gap-2">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: CITY_BRAND_COLORS[hoveredCity].stroke }}
              />
              <span className="text-xs font-bold text-white">
                {CITY_BRAND_COLORS[hoveredCity].nameVi} · {hovered.d}
              </span>
            </div>
            <p
              className="mt-0.5 font-mono text-base font-extrabold tabular-nums"
              style={{ color: hoveredStyle.hex }}
            >
              US AQI {hovered.aqi.toFixed(1)} ({hoveredStyle.labelVi})
            </p>
            <p className="font-mono text-[10px] text-neutral-300 tabular-nums">
              PM2.5 {hovered.pm25.toFixed(1)} · PM10 {hovered.pm10.toFixed(1)} · NO2{' '}
              {hovered.no2.toFixed(1)}
            </p>
          </div>
        )}

        {/* Bottom Axis Legend */}
        <div className="pointer-events-none absolute bottom-2.5 left-2.5 right-2.5 flex flex-wrap items-center justify-end gap-2 sm:bottom-3 sm:left-3.5 sm:right-3.5 sm:justify-between">
          <div className="hidden items-center gap-2 rounded-full border border-white/[0.08] bg-[#0B0D0F]/82 px-3 py-1 font-mono text-[10px] text-neutral-300 backdrop-blur-md sm:inline-flex">
            <Compass className="h-3 w-3 text-[#38BDF8]" aria-hidden="true" />
            <span>
              X: PM2.5 · Y: US AQI (mặt phẳng đỏ = 150) · Z: {zAxis.toUpperCase()}
            </span>
          </div>
          <div className="inline-flex items-center gap-3 rounded-full border border-white/[0.08] bg-[#0B0D0F]/82 px-3 py-1 font-mono text-[10px] text-neutral-300 backdrop-blur-md">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#38BDF8]" /> HN
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#FB923C]" /> HP
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#34D399]" /> HCM
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
