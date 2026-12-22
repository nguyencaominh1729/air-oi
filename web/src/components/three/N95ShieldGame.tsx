import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Award,
  HeartPulse,
  Play,
  RotateCcw,
  Shield,
  Zap,
} from 'lucide-react';
import { createGlowParticleTexture } from './textureUtils';

type GamePhase = 'ready' | 'playing' | 'finished';

interface HudStats {
  purity: number;
  blocked: number;
  missed: number;
  combo: number;
  maxCombo: number;
  timeLeft: number;
}

const GAME_DURATION_SEC = 30;
const SHIELD_RADIUS = 2.55;
const SHIELD_HALF_ARC = 0.56; // ~64 deg coverage arc

interface PollutantOrb {
  mesh: THREE.Mesh;
  angle: number;
  radius: number;
  speed: number;
  damage: number;
  kind: 'pm25' | 'pm10' | 'spike';
  yOffset: number;
}

interface BurstEffect {
  points: THREE.Points;
  geo: THREE.BufferGeometry;
  mat: THREE.PointsMaterial;
  velocities: Float32Array;
  age: number;
}

function normalizeAngleDelta(a: number, b: number): number {
  let diff = (a - b) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export function N95ShieldGame() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<GamePhase>('ready');
  const [webglError, setWebglError] = useState(false);
  const [hud, setHud] = useState<HudStats>({
    purity: 100,
    blocked: 0,
    missed: 0,
    combo: 0,
    maxCombo: 0,
    timeLeft: GAME_DURATION_SEC,
  });

  const phaseRef = useRef<GamePhase>(phase);
  const resetSignalRef = useRef(0);
  phaseRef.current = phase;

  const startGame = useCallback(() => {
    resetSignalRef.current += 1;
    setHud({
      purity: 100,
      blocked: 0,
      missed: 0,
      combo: 0,
      maxCombo: 0,
      timeLeft: GAME_DURATION_SEC,
    });
    setPhase('playing');
  }, []);

  useEffect(() => {
    const container = containerRef.current;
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

    const width = container.clientWidth || 1000;
    const height = container.clientHeight || 600;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#050814');
    scene.fog = new THREE.FogExp2(0x050814, 0.025);

    const camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 100);
    camera.position.set(0, 11.5, 9.8);
    camera.lookAt(0, 0, 0);

    // Lighting
    scene.add(new THREE.HemisphereLight('#7dd3fc', '#0b1120', 0.85));
    const coreLight = new THREE.PointLight('#22c55e', 7, 16, 1.5);
    coreLight.position.set(0, 1.2, 0);
    scene.add(coreLight);

    // Arena radar grid & defense perimeter ring
    const grid = new THREE.GridHelper(32, 32, '#1e3a5f', '#0d192e');
    grid.position.y = -0.6;
    scene.add(grid);

    const ringGeo = new THREE.RingGeometry(
      SHIELD_RADIUS - 0.03,
      SHIELD_RADIUS + 0.03,
      96,
    );
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.25,
      side: THREE.DoubleSide,
    });
    scene.add(new THREE.Mesh(ringGeo, ringMat));

    // Bioluminescent Lung Core at center
    const coreGeo = new THREE.IcosahedronGeometry(1.05, 2);
    const coreMat = new THREE.MeshStandardMaterial({
      color: '#22c55e',
      emissive: '#10b981',
      emissiveIntensity: 1.15,
      roughness: 0.25,
      metalness: 0.15,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    scene.add(coreMesh);

    const cageGeo = new THREE.IcosahedronGeometry(1.32, 1);
    const cageMat = new THREE.MeshBasicMaterial({
      color: '#5eead4',
      wireframe: true,
      transparent: true,
      opacity: 0.35,
    });
    const cageMesh = new THREE.Mesh(cageGeo, cageMat);
    scene.add(cageMesh);

    // Player 3D Curved Energy Shield ("Khiên N95")
    const shieldPivot = new THREE.Group();
    scene.add(shieldPivot);

    // Curved open cylinder arc centered along +X (angle = 0)
    const shieldGeo = new THREE.CylinderGeometry(
      SHIELD_RADIUS,
      SHIELD_RADIUS,
      1.15,
      28,
      1,
      true,
      Math.PI / 2 - SHIELD_HALF_ARC,
      SHIELD_HALF_ARC * 2,
    );
    const shieldMat = new THREE.MeshPhysicalMaterial({
      color: '#38bdf8',
      emissive: '#0ea5e9',
      emissiveIntensity: 1.2,
      transparent: true,
      opacity: 0.65,
      roughness: 0.1,
      metalness: 0.2,
      side: THREE.DoubleSide,
    });
    const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
    shieldPivot.add(shieldMesh);

    // Glowing rim edges on top and bottom of shield arc
    const rimArcGeo = new THREE.TorusGeometry(
      SHIELD_RADIUS,
      0.055,
      10,
      36,
      SHIELD_HALF_ARC * 2,
    );
    rimArcGeo.rotateX(Math.PI / 2);
    rimArcGeo.rotateY(-SHIELD_HALF_ARC);
    const rimArcMat = new THREE.MeshBasicMaterial({ color: '#67e8f9' });
    const topRim = new THREE.Mesh(rimArcGeo, rimArcMat);
    topRim.position.y = 0.58;
    const botRim = new THREE.Mesh(rimArcGeo, rimArcMat);
    botRim.position.y = -0.58;
    shieldPivot.add(topRim, botRim);

    // Shared orb geometries & materials
    const glowTex = createGlowParticleTexture();
    const pm25Geo = new THREE.SphereGeometry(0.24, 14, 14);
    const pm10Geo = new THREE.SphereGeometry(0.34, 14, 14);
    const spikeGeo = new THREE.OctahedronGeometry(0.32, 0);

    const pm25Mat = new THREE.MeshStandardMaterial({
      color: '#f97316',
      emissive: '#ea580c',
      emissiveIntensity: 1.4,
    });
    const pm10Mat = new THREE.MeshStandardMaterial({
      color: '#eab308',
      emissive: '#ca8a04',
      emissiveIntensity: 1.2,
    });
    const spikeMat = new THREE.MeshStandardMaterial({
      color: '#c084fc',
      emissive: '#a855f7',
      emissiveIntensity: 1.8,
    });

    // Ambient smog backdrop dust
    const dustCount = 420;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 4 + Math.random() * 14;
      dustPos[i * 3] = Math.cos(a) * r;
      dustPos[i * 3 + 1] = (Math.random() - 0.5) * 6;
      dustPos[i * 3 + 2] = Math.sin(a) * r;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dustMat = new THREE.PointsMaterial({
      size: 0.22,
      map: glowTex,
      color: '#f97316',
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const dustCloud = new THREE.Points(dustGeo, dustMat);
    scene.add(dustCloud);

    // Mutable simulation state inside loop
    let orbs: PollutantOrb[] = [];
    let bursts: BurstEffect[] = [];
    let targetShieldAngle = 0;
    let currentShieldAngle = 0;
    let keyLeft = false;
    let keyRight = false;
    let spawnAccumulator = 0;
    let timeLeft = GAME_DURATION_SEC;
    let purity = 100;
    let blocked = 0;
    let missed = 0;
    let combo = 0;
    let maxCombo = 0;
    let seenReset = resetSignalRef.current;
    let hudSyncTimer = 0;

    const clearEntities = () => {
      for (const orb of orbs) scene.remove(orb.mesh);
      orbs = [];
      for (const b of bursts) {
        scene.remove(b.points);
        b.geo.dispose();
        b.mat.dispose();
      }
      bursts = [];
    };

    const spawnBurst = (pos: THREE.Vector3, colorHex: string) => {
      const count = 24;
      const arr = new Float32Array(count * 3);
      const vels = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        arr[i * 3] = pos.x;
        arr[i * 3 + 1] = pos.y;
        arr[i * 3 + 2] = pos.z;
        const theta = Math.random() * Math.PI * 2;
        const speed = 2.2 + Math.random() * 4.2;
        vels[i * 3] = Math.cos(theta) * speed;
        vels[i * 3 + 1] = (Math.random() - 0.3) * 3.5;
        vels[i * 3 + 2] = Math.sin(theta) * speed;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const mat = new THREE.PointsMaterial({
        size: 0.32,
        map: glowTex,
        color: colorHex,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const points = new THREE.Points(geo, mat);
      scene.add(points);
      bursts.push({ points, geo, mat, velocities: vels, age: 0 });
    };

    const spawnOrb = () => {
      const roll = Math.random();
      const kind: PollutantOrb['kind'] =
        roll < 0.52 ? 'pm25' : roll < 0.8 ? 'pm10' : 'spike';
      const geo =
        kind === 'pm25' ? pm25Geo : kind === 'pm10' ? pm10Geo : spikeGeo;
      const mat =
        kind === 'pm25' ? pm25Mat : kind === 'pm10' ? pm10Mat : spikeMat;
      const mesh = new THREE.Mesh(geo, mat);
      const angle = Math.random() * Math.PI * 2;
      const radius = 11.2;
      const yOffset = (Math.random() - 0.5) * 0.55;
      mesh.position.set(
        Math.cos(angle) * radius,
        yOffset,
        Math.sin(angle) * radius,
      );
      scene.add(mesh);

      const speedBase = kind === 'spike' ? 4.9 : kind === 'pm25' ? 3.8 : 2.9;
      const elapsedFactor = 1 + ((GAME_DURATION_SEC - timeLeft) / GAME_DURATION_SEC) * 0.45;
      orbs.push({
        mesh,
        angle,
        radius,
        speed: speedBase * elapsedFactor,
        damage: kind === 'spike' ? 12 : kind === 'pm25' ? 8 : 6,
        kind,
        yOffset,
      });
    };

    // Raycast pointer onto XZ plane so mouse/touch aims Khiên N95 with 1:1 precision
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitPoint = new THREE.Vector3();

    const handlePointerMove = (event: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      if (raycaster.ray.intersectPlane(groundPlane, hitPoint)) {
        targetShieldAngle = Math.atan2(hitPoint.z, hitPoint.x);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft' || event.key.toLowerCase() === 'a') {
        keyLeft = true;
      } else if (
        event.key === 'ArrowRight' ||
        event.key.toLowerCase() === 'd'
      ) {
        keyRight = true;
      }
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft' || event.key.toLowerCase() === 'a') {
        keyLeft = false;
      } else if (
        event.key === 'ArrowRight' ||
        event.key.toLowerCase() === 'd'
      ) {
        keyRight = false;
      }
    };

    container.addEventListener('pointermove', handlePointerMove, {
      passive: true,
    });
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    const resizeObserver = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w > 0 && h > 0) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    let rafId = 0;
    let elapsed = 0;
    let lastNow = performance.now();

    const loop = (now: number) => {
      rafId = window.requestAnimationFrame(loop);
      const dt = Math.min((now - lastNow) / 1000, 0.05);
      lastNow = now;
      elapsed += dt;

      // Reset when user clicks Start / Play Again
      if (seenReset !== resetSignalRef.current) {
        seenReset = resetSignalRef.current;
        clearEntities();
        timeLeft = GAME_DURATION_SEC;
        purity = 100;
        blocked = 0;
        missed = 0;
        combo = 0;
        maxCombo = 0;
        spawnAccumulator = 0;
      }

      if (keyLeft) targetShieldAngle -= dt * 4.2;
      if (keyRight) targetShieldAngle += dt * 4.2;

      // Smooth angular interpolation (shortest arc)
      const deltaAngle = normalizeAngleDelta(
        targetShieldAngle,
        currentShieldAngle,
      );
      currentShieldAngle += deltaAngle * Math.min(1, dt * 16);
      // Cylinder arc is aligned around +X when shieldPivot.rotation.y = -angle
      shieldPivot.rotation.y = -currentShieldAngle;

      // Idle lung core & ambient smog animation
      coreMesh.rotation.y = elapsed * 0.45;
      cageMesh.rotation.y = -elapsed * 0.25;
      cageMesh.rotation.x = Math.sin(elapsed * 0.5) * 0.15;
      dustCloud.rotation.y = elapsed * 0.04;

      const coreScale = 1 + Math.sin(elapsed * 2.4) * 0.035;
      coreMesh.scale.setScalar(coreScale);

      // Color lung core based on remaining purity
      const coreColor =
        purity > 65 ? '#22c55e' : purity > 35 ? '#f59e0b' : '#ef4444';
      coreMat.color.lerp(new THREE.Color(coreColor), 0.1);
      coreMat.emissive.lerp(new THREE.Color(coreColor), 0.1);
      coreLight.color.lerp(new THREE.Color(coreColor), 0.1);

      if (phaseRef.current === 'playing') {
        timeLeft = Math.max(0, timeLeft - dt);
        spawnAccumulator += dt;
        const spawnInterval = Math.max(
          0.26,
          0.62 - ((GAME_DURATION_SEC - timeLeft) / GAME_DURATION_SEC) * 0.28,
        );
        if (spawnAccumulator >= spawnInterval) {
          spawnAccumulator = 0;
          spawnOrb();
        }

        const remainingOrbs: PollutantOrb[] = [];
        for (const orb of orbs) {
          orb.radius -= orb.speed * dt;
          orb.mesh.position.set(
            Math.cos(orb.angle) * orb.radius,
            orb.yOffset,
            Math.sin(orb.angle) * orb.radius,
          );
          orb.mesh.rotation.x += dt * 2.5;
          orb.mesh.rotation.y += dt * 2.1;

          // Check shield interception
          if (
            orb.radius <= SHIELD_RADIUS + 0.36 &&
            orb.radius >= SHIELD_RADIUS - 0.45 &&
            Math.abs(normalizeAngleDelta(orb.angle, currentShieldAngle)) <=
              SHIELD_HALF_ARC + 0.12
          ) {
            blocked += 1;
            combo += 1;
            if (combo > maxCombo) maxCombo = combo;
            spawnBurst(
              orb.mesh.position.clone(),
              orb.kind === 'spike' ? '#c084fc' : '#67e8f9',
            );
            scene.remove(orb.mesh);
            continue;
          }

          // Check core hit
          if (orb.radius <= 1.25) {
            missed += 1;
            combo = 0;
            purity = Math.max(0, purity - orb.damage);
            spawnBurst(orb.mesh.position.clone(), '#ef4444');
            scene.remove(orb.mesh);
            continue;
          }

          remainingOrbs.push(orb);
        }
        orbs = remainingOrbs;

        hudSyncTimer += dt;
        if (hudSyncTimer >= 0.1 || timeLeft <= 0 || purity <= 0) {
          hudSyncTimer = 0;
          setHud({
            purity,
            blocked,
            missed,
            combo,
            maxCombo,
            timeLeft: Math.ceil(timeLeft),
          });
        }

        if (timeLeft <= 0 || purity <= 0) {
          clearEntities();
          setPhase('finished');
        }
      }

      // Update 3D burst particles
      const activeBursts: BurstEffect[] = [];
      for (const b of bursts) {
        b.age += dt;
        if (b.age >= 0.55) {
          scene.remove(b.points);
          b.geo.dispose();
          b.mat.dispose();
          continue;
        }
        const posAttr = b.geo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < posAttr.count; i++) {
          posAttr.setXYZ(
            i,
            posAttr.getX(i) + b.velocities[i * 3] * dt,
            posAttr.getY(i) + b.velocities[i * 3 + 1] * dt,
            posAttr.getZ(i) + b.velocities[i * 3 + 2] * dt,
          );
        }
        posAttr.needsUpdate = true;
        b.mat.opacity = 1 - b.age / 0.55;
        activeBursts.push(b);
      }
      bursts = activeBursts;

      renderer.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(loop);

    return () => {
      window.cancelAnimationFrame(rafId);
      clearEntities();
      container.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      resizeObserver.disconnect();
      ringGeo.dispose();
      ringMat.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      cageGeo.dispose();
      cageMat.dispose();
      shieldGeo.dispose();
      shieldMat.dispose();
      rimArcGeo.dispose();
      rimArcMat.dispose();
      pm25Geo.dispose();
      pm10Geo.dispose();
      spikeGeo.dispose();
      pm25Mat.dispose();
      pm10Mat.dispose();
      spikeMat.dispose();
      dustGeo.dispose();
      dustMat.dispose();
      glowTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const totalIntercepted = hud.blocked + hud.missed;
  const filterEfficiency =
    totalIntercepted > 0
      ? Math.round((hud.blocked / totalIntercepted) * 100)
      : 100;

  return (
    <div className="relative h-[calc(100dvh-7.25rem)] min-h-[560px] w-full overflow-hidden bg-canvas select-none">
      <div
        ref={containerRef}
        className="h-full w-full cursor-crosshair"
        aria-label="Đấu trường 3D Khiên N95 chống bụi mịn PM2.5"
      />

      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/90 p-6 text-center">
          <p className="glass-panel rounded-2xl p-6 text-sm text-slate-200">
            WebGL không khả dụng trên trình duyệt này.
          </p>
        </div>
      )}

      {/* Live Game HUD Bar */}
      <div className="pointer-events-none absolute top-4 right-4 left-4 z-10 flex flex-wrap items-center justify-between gap-3 sm:top-5 sm:right-6 sm:left-6">
        <div className="glass-panel pointer-events-auto flex flex-wrap items-center gap-4 rounded-2xl px-4 py-2.5">
          <div className="flex items-center gap-2">
            <HeartPulse
              className={`h-4 w-4 ${
                hud.purity > 65
                  ? 'text-emerald-400'
                  : hud.purity > 35
                    ? 'text-amber-400'
                    : 'text-red-400'
              }`}
              aria-hidden="true"
            />
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                Phổi sạch
              </div>
              <div className="font-mono text-base font-bold text-slate-50 tabular-nums">
                {hud.purity}%
              </div>
            </div>
          </div>

          <div className="h-7 w-px bg-slate-800" />

          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-sky-400" aria-hidden="true" />
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                Đã lọc
              </div>
              <div className="font-mono text-base font-bold text-sky-300 tabular-nums">
                {hud.blocked}
              </div>
            </div>
          </div>

          <div className="h-7 w-px bg-slate-800" />

          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-amber-400" aria-hidden="true" />
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                Combo
              </div>
              <div className="font-mono text-base font-bold text-amber-300 tabular-nums">
                ×{hud.combo}
              </div>
            </div>
          </div>
        </div>

        <div className="glass-panel pointer-events-auto flex items-center gap-3 rounded-2xl px-4 py-2.5">
          <span className="font-mono text-lg font-bold text-slate-50 tabular-nums">
            {hud.timeLeft}s
          </span>
          {phase === 'playing' && (
            <button
              type="button"
              onClick={startGame}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-300 hover:border-sky-400 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Chơi lại
            </button>
          )}
        </div>
      </div>

      {/* Start Overlay */}
      {phase === 'ready' && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="glass-panel max-w-lg rounded-3xl p-6 text-center sm:p-8">
            <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-sky-400/40 bg-sky-500/15 text-sky-300">
              <Shield className="h-6 w-6" aria-hidden="true" />
            </span>
            <p className="mt-4 font-mono text-xs tracking-wide text-purple-300">
              BỐI CẢNH DỮ LIỆU · HẢI PHÒNG 19/05/2023 (PM2.5 228 µg/m³)
            </p>
            <h2 className="mt-2 text-2xl font-bold text-slate-50 sm:text-3xl">
              Khiên N95 — Bảo vệ Lá Phổi 3D
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-300">
              Di chuyển chuột (hoặc phím <kbd className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-xs">←</kbd>{' '}
              <kbd className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-xs">→</kbd>) để xoay vòng{' '}
              <strong className="text-sky-300">Khiên N95</strong> 360°, chặn làn
              sóng hạt PM2.5 (cam), PM10 (vàng) và đợt đỉnh 19/05 (tím) suốt 30
              giây.
            </p>
            <button
              type="button"
              onClick={startGame}
              className="mt-6 inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-emerald-500 px-6 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/25 transition-colors hover:bg-emerald-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300"
            >
              <Play className="h-4 w-4 fill-current" aria-hidden="true" />
              Bắt đầu nhiệm vụ 30 giây
            </button>
          </div>
        </div>
      )}

      {/* Finished Debrief Overlay */}
      {phase === 'finished' && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
          <div className="glass-panel max-w-lg rounded-3xl p-6 text-center sm:p-8">
            <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-400/40 bg-emerald-500/15 text-emerald-300">
              <Award className="h-6 w-6" aria-hidden="true" />
            </span>
            <h2 className="mt-3 text-2xl font-bold text-slate-50">
              {hud.purity > 0
                ? 'Hoàn thành phòng hộ 30 giây!'
                : 'Lá phổi đã quá tải bụi mịn!'}
            </h2>
            <div className="mt-4 grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400">Hiệu suất lọc</div>
                <div className="mt-1 font-mono text-xl font-bold text-sky-300">
                  {filterEfficiency}%
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400">Hạt đã chặn</div>
                <div className="mt-1 font-mono text-xl font-bold text-emerald-300">
                  {hud.blocked}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400">Combo tối đa</div>
                <div className="mt-1 font-mono text-xl font-bold text-amber-300">
                  ×{hud.maxCombo}
                </div>
              </div>
            </div>
            <p className="mt-4 text-xs leading-relaxed text-slate-300">
              Trong đợt cực đoan Hải Phòng 19/05/2023 (PM2.5 đạt{' '}
              <span className="font-mono font-semibold text-purple-300">
                228,02 µg/m³
              </span>{' '}
              — gấp 15,2 lần ngưỡng WHO 2021), khẩu trang chuẩn{' '}
              <strong className="text-sky-300">N95/FFP2</strong> giúp lọc ≥95%
              hạt bụi mịn ≤2,5 µm mà khẩu trang vải thường không chặn được.
            </p>
            <button
              type="button"
              onClick={startGame}
              className="mt-6 inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-sky-400 px-6 py-3 text-sm font-bold text-slate-950 transition-colors hover:bg-sky-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Chơi lại lượt mới
            </button>
          </div>
        </div>
      )}

      {/* Bottom control hint */}
      <div className="pointer-events-none absolute right-4 bottom-4 left-4 z-10 text-center">
        <span className="glass-panel inline-block rounded-full px-4 py-1.5 font-mono text-[11px] text-slate-300">
          Di chuột 360° hoặc nhấn ← / → để xoay Khiên N95 · Cam: PM2.5 · Vàng: PM10 · Tím: Đợt đỉnh 19/05
        </span>
      </div>
    </div>
  );
}
