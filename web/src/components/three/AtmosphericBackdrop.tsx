import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  createGlowParticleTexture,
  prefersReducedMotion,
} from './textureUtils';

interface AtmosphericBackdropProps {
  accentHex: string;
  aqiIntensity: number; // ~40..280
  paused?: boolean;
  fullViewport?: boolean;
}

export function AtmosphericBackdrop({
  accentHex,
  aqiIntensity,
  paused = false,
  fullViewport = false,
}: AtmosphericBackdropProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const accentRef = useRef(accentHex);
  const intensityRef = useRef(aqiIntensity);
  const pausedRef = useRef(paused);
  const [webglFailed, setWebglFailed] = useState(false);

  accentRef.current = accentHex;
  intensityRef.current = aqiIntensity;
  pausedRef.current = paused;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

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
      Math.min(window.devicePixelRatio, window.innerWidth < 768 ? 1.25 : 1.75),
    );
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    const width = container.clientWidth || window.innerWidth || 1280;
    const height = container.clientHeight || window.innerHeight || 720;
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x0b0d0f, 0.022);

    const camera = new THREE.PerspectiveCamera(52, width / height, 0.1, 110);
    camera.position.set(0, 1.2, 22);
    camera.lookAt(0, 0, -2);

    // 1. Three counter-rotating luminous atmospheric orbital rings
    const ringGroup = new THREE.Group();
    const ringDefs = [
      { inner: 8.4, outer: 8.48, color: '#7ee0a3', op: 0.13, x: Math.PI * 0.43, y: 0.18, zPos: -6 },
      { inner: 11.8, outer: 11.87, color: accentRef.current, op: 0.11, x: Math.PI * 0.36, y: -0.24, zPos: -8 },
      { inner: 15.2, outer: 15.26, color: '#38bdf8', op: 0.08, x: Math.PI * 0.47, y: 0.32, zPos: -10.5 },
    ];
    const ringGeos: THREE.BufferGeometry[] = [];
    const ringMats: THREE.MeshBasicMaterial[] = [];
    const ringMeshes: THREE.Mesh[] = [];

    for (const def of ringDefs) {
      const rg = new THREE.RingGeometry(def.inner, def.outer, 112);
      const rm = new THREE.MeshBasicMaterial({
        color: new THREE.Color(def.color),
        transparent: true,
        opacity: def.op,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(rg, rm);
      mesh.rotation.x = def.x;
      mesh.rotation.y = def.y;
      mesh.position.set(0, -1.0, def.zPos);
      ringGroup.add(mesh);
      ringGeos.push(rg);
      ringMats.push(rm);
      ringMeshes.push(mesh);
    }
    scene.add(ringGroup);

    // 2. Five continuously flowing 3D atmospheric wind streamlines
    const streamCount = 5;
    const streamSegs = 64;
    const streamGeos: THREE.BufferGeometry[] = [];
    const streamMats: THREE.LineBasicMaterial[] = [];
    const streamConfigs = [
      { yBase: 5.5, zBase: -4.5, amp: 1.5, freq: 0.22, speed: 0.85, phase: 0.0, op: 0.2 },
      { yBase: 2.0, zBase: -6.5, amp: 2.1, freq: 0.18, speed: 0.65, phase: 1.4, op: 0.18 },
      { yBase: -1.8, zBase: -3.5, amp: 1.7, freq: 0.25, speed: 0.95, phase: 2.8, op: 0.22 },
      { yBase: -4.8, zBase: -7.5, amp: 1.9, freq: 0.16, speed: 0.72, phase: 4.1, op: 0.15 },
      { yBase: 0.3, zBase: -9.5, amp: 2.6, freq: 0.14, speed: 0.55, phase: 5.2, op: 0.14 },
    ];

    for (let s = 0; s < streamCount; s++) {
      const pts = new Float32Array(streamSegs * 3);
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      const sm = new THREE.LineBasicMaterial({
        color: s % 2 === 0 ? new THREE.Color('#7ee0a3') : new THREE.Color(accentRef.current),
        transparent: true,
        opacity: streamConfigs[s].op,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const line = new THREE.Line(sg, sm);
      scene.add(line);
      streamGeos.push(sg);
      streamMats.push(sm);
    }

    // 3. Primary luminous PM2.5 flowing particulate cosmos (1,100 glowing particles)
    const particleCount = 1100;
    const positions = new Float32Array(particleCount * 3);
    const speeds = new Float32Array(particleCount);
    const phases = new Float32Array(particleCount);
    const swirls = new Float32Array(particleCount);

    for (let i = 0; i < particleCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 48;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 26;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 22 - 2;
      speeds[i] = 0.5 + Math.random() * 1.15;
      phases[i] = Math.random() * Math.PI * 2;
      swirls[i] = 0.25 + Math.random() * 0.75;
    }

    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(positions, 3),
    );
    const glowTex = createGlowParticleTexture();
    const particleMat = new THREE.PointsMaterial({
      size: 0.28,
      map: glowTex,
      color: new THREE.Color(accentRef.current),
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const particles = new THREE.Points(particleGeo, particleMat);
    particles.frustumCulled = false;
    scene.add(particles);

    // 4. Secondary shimmering mint & sky micro-aerosol starfield (360 particles)
    const starCount = 360;
    const starPos = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    const mintCol = new THREE.Color('#7ee0a3');
    const skyCol = new THREE.Color('#38bdf8');
    const tmpCol = new THREE.Color();

    for (let i = 0; i < starCount; i++) {
      starPos[i * 3] = (Math.random() - 0.5) * 56;
      starPos[i * 3 + 1] = (Math.random() - 0.5) * 30;
      starPos[i * 3 + 2] = -6 - Math.random() * 20;
      tmpCol.lerpColors(mintCol, skyCol, Math.random());
      starColors[i * 3] = tmpCol.r;
      starColors[i * 3 + 1] = tmpCol.g;
      starColors[i * 3 + 2] = tmpCol.b;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
    const starMat = new THREE.PointsMaterial({
      size: 0.2,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const stars = new THREE.Points(starGeo, starMat);
    stars.frustumCulled = false;
    scene.add(stars);

    const targetColor = new THREE.Color(accentRef.current);
    const currentColor = new THREE.Color(accentRef.current);

    let pointerX = 0;
    let pointerY = 0;
    const handlePointerMove = (event: PointerEvent) => {
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      pointerX = (event.clientX / w - 0.5) * 2;
      pointerY = (event.clientY / h - 0.5) * 2;
    };
    window.addEventListener('pointermove', handlePointerMove, {
      passive: true,
    });

    let isVisible = true;
    const observer = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.01 },
    );
    observer.observe(container);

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

    let rafId = 0;
    let elapsed = 0;
    let lastTime = performance.now();

    const updateStreamlines = (t: number) => {
      for (let s = 0; s < streamCount; s++) {
        const cfg = streamConfigs[s];
        const attr = streamGeos[s].attributes.position as THREE.BufferAttribute;
        for (let k = 0; k < streamSegs; k++) {
          const u = k / (streamSegs - 1);
          const x = (u - 0.5) * 48;
          const wave =
            Math.sin(x * cfg.freq + t * cfg.speed + cfg.phase) * cfg.amp +
            Math.cos(x * cfg.freq * 0.55 - t * cfg.speed * 0.7) * (cfg.amp * 0.45);
          const zWave =
            cfg.zBase + Math.sin(u * Math.PI * 2 + t * 0.4 + cfg.phase) * 2.2;
          attr.setXYZ(k, x, cfg.yBase + wave, zWave);
        }
        attr.needsUpdate = true;
      }
    };

    updateStreamlines(0);

    const renderFrame = (now: number) => {
      rafId = window.requestAnimationFrame(renderFrame);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      if (!isVisible || document.visibilityState === 'hidden') return;

      targetColor.set(accentRef.current);
      currentColor.lerp(targetColor, 0.05);
      particleMat.color.copy(currentColor);
      ringMats[1].color.copy(currentColor);
      streamMats[1].color.copy(currentColor);
      streamMats[3].color.copy(currentColor);

      const intensityNorm = Math.max(0.3, Math.min(1.55, intensityRef.current / 120));
      particleMat.opacity += (0.36 + intensityNorm * 0.28 - particleMat.opacity) * 0.05;
      particleMat.size += (0.21 + intensityNorm * 0.11 - particleMat.size) * 0.05;

      if (!pausedRef.current) {
        const step = dt * motionScale * (0.85 + intensityNorm * 0.45);
        elapsed += step;

        // Smooth continuous curl-like particle flow
        const pArr = particleGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < particleCount; i++) {
          let px = pArr.getX(i) + step * speeds[i] * 1.05;
          let py =
            pArr.getY(i) +
            Math.sin(elapsed * 0.9 + phases[i] + px * 0.12) * step * swirls[i] * 0.85;
          const pz =
            pArr.getZ(i) +
            Math.cos(elapsed * 0.6 + phases[i]) * step * 0.18;
          if (px > 24) px = -24;
          if (py > 13) py = -13;
          else if (py < -13) py = 13;
          pArr.setXYZ(i, px, py, pz > 9 ? -11 : pz < -13 ? 7 : pz);
        }
        pArr.needsUpdate = true;

        updateStreamlines(elapsed);

        // Breathing counter-rotating rings
        ringMeshes[0].rotation.z = elapsed * 0.085;
        ringMeshes[0].rotation.x = Math.PI * 0.43 + Math.sin(elapsed * 0.35) * 0.08;
        ringMeshes[1].rotation.z = -elapsed * 0.062;
        ringMeshes[1].rotation.y = -0.24 + Math.cos(elapsed * 0.28) * 0.1;
        ringMeshes[2].rotation.z = elapsed * 0.045;

        stars.rotation.y = elapsed * 0.028;
        stars.rotation.x = Math.sin(elapsed * 0.15) * 0.05;

        // Subtle living camera breath combined with pointer parallax
        const autoSwayX = Math.sin(elapsed * 0.22) * 0.85;
        const autoSwayY = Math.cos(elapsed * 0.18) * 0.45;
        camera.position.x += (pointerX * 1.65 + autoSwayX - camera.position.x) * 0.035;
        camera.position.y += (1.2 - pointerY * 0.95 + autoSwayY - camera.position.y) * 0.035;
        camera.lookAt(0, 0, -2.5);
      }

      renderer.render(scene, camera);
    };

    renderer.render(scene, camera);
    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', handlePointerMove);
      observer.disconnect();
      resizeObserver.disconnect();
      ringGeos.forEach((g) => g.dispose());
      ringMats.forEach((m) => m.dispose());
      streamGeos.forEach((g) => g.dispose());
      streamMats.forEach((m) => m.dispose());
      particleGeo.dispose();
      particleMat.dispose();
      starGeo.dispose();
      starMat.dispose();
      glowTex.dispose();
      renderer.dispose();
      try {
        const gl = renderer.getContext();
        if (gl && !gl.isContextLost()) {
          renderer.forceContextLoss();
        }
      } catch {
        // Ignore cleanup context loss exceptions
      }
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  if (webglFailed) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={
        fullViewport
          ? 'pointer-events-none fixed inset-0 z-[1] overflow-hidden opacity-85'
          : 'pointer-events-none absolute inset-0 overflow-hidden'
      }
    />
  );
}
