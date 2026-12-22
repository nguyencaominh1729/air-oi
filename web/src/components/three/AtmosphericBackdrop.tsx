import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  createGlowParticleTexture,
  prefersReducedMotion,
} from './textureUtils';

interface AtmosphericBackdropProps {
  accentHex: string;
  aqiIntensity: number; // ~50..280
  paused?: boolean;
}

export function AtmosphericBackdrop({
  accentHex,
  aqiIntensity,
  paused = false,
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

    const reducedMotion = prefersReducedMotion();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;

    const width = container.clientWidth || 960;
    const height = container.clientHeight || 420;
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x050914, 0.048);

    const camera = new THREE.PerspectiveCamera(48, width / height, 0.1, 80);
    camera.position.set(0, 3.6, 11.5);
    camera.lookAt(0, 0.2, 0);

    // Subtle atmospheric wave terrain mesh
    const waveGeo = new THREE.PlaneGeometry(34, 18, 54, 26);
    waveGeo.rotateX(-Math.PI / 2);
    const wavePos = waveGeo.attributes.position as THREE.BufferAttribute;
    const baseY = new Float32Array(wavePos.count);
    for (let i = 0; i < wavePos.count; i++) {
      baseY[i] = wavePos.getY(i);
    }

    const waveMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#38bdf8'),
      wireframe: true,
      transparent: true,
      opacity: 0.14,
    });
    const waveMesh = new THREE.Mesh(waveGeo, waveMat);
    waveMesh.position.set(0, -2.1, -2.5);
    scene.add(waveMesh);

    // Floating luminous PM2.5 particulate cosmos
    const particleCount = 720;
    const positions = new Float32Array(particleCount * 3);
    const speeds = new Float32Array(particleCount);
    const phases = new Float32Array(particleCount);

    for (let i = 0; i < particleCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 26;
      positions[i * 3 + 1] = (Math.random() - 0.45) * 9;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 14 - 1.5;
      speeds[i] = 0.25 + Math.random() * 0.75;
      phases[i] = Math.random() * Math.PI * 2;
    }

    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(positions, 3),
    );
    const glowTex = createGlowParticleTexture();
    const particleMat = new THREE.PointsMaterial({
      size: 0.24,
      map: glowTex,
      color: new THREE.Color(accentRef.current),
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const particles = new THREE.Points(particleGeo, particleMat);
    scene.add(particles);

    // Secondary crisp cyan telemetry starfield
    const starCount = 260;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      starPos[i * 3] = (Math.random() - 0.5) * 32;
      starPos[i * 3 + 1] = Math.random() * 10 - 1;
      starPos[i * 3 + 2] = -4 - Math.random() * 14;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      size: 0.14,
      map: glowTex,
      color: new THREE.Color('#38bdf8'),
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const stars = new THREE.Points(starGeo, starMat);
    scene.add(stars);

    const targetColor = new THREE.Color(accentRef.current);
    const currentColor = new THREE.Color(accentRef.current);

    let pointerX = 0;
    let pointerY = 0;
    const handlePointerMove = (event: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      pointerX = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      pointerY = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
    };
    window.addEventListener('pointermove', handlePointerMove, {
      passive: true,
    });

    let isVisible = true;
    const observer = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 },
    );
    observer.observe(container);

    const resizeObserver = new ResizeObserver(() => {
      const nextW = container.clientWidth;
      const nextH = container.clientHeight;
      if (nextW > 0 && nextH > 0) {
        camera.aspect = nextW / nextH;
        camera.updateProjectionMatrix();
        renderer.setSize(nextW, nextH);
        if (reducedMotion || pausedRef.current) {
          renderer.render(scene, camera);
        }
      }
    });
    resizeObserver.observe(container);

    let rafId = 0;
    let elapsed = 0;
    let lastTime = performance.now();

    const renderFrame = (now: number) => {
      rafId = window.requestAnimationFrame(renderFrame);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      if (!isVisible) return;

      targetColor.set(accentRef.current);
      currentColor.lerp(targetColor, 0.06);
      particleMat.color.copy(currentColor);
      waveMat.color.copy(currentColor).lerp(new THREE.Color('#38bdf8'), 0.55);

      if (!reducedMotion && !pausedRef.current) {
        const energyFactor = 0.7 + Math.min(intensityRef.current / 180, 1.4);
        elapsed += dt * energyFactor;

        for (let i = 0; i < wavePos.count; i++) {
          const x = wavePos.getX(i);
          const z = wavePos.getZ(i);
          const y =
            baseY[i] +
            Math.sin(x * 0.28 + elapsed * 0.85) * 0.42 +
            Math.cos(z * 0.36 + elapsed * 0.65) * 0.34;
          wavePos.setY(i, y);
        }
        wavePos.needsUpdate = true;

        const pArr = particleGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < particleCount; i++) {
          let px = pArr.getX(i) + dt * speeds[i] * 0.45 * energyFactor;
          const py =
            pArr.getY(i) +
            Math.sin(elapsed * 0.9 + phases[i]) * dt * 0.18;
          if (px > 13) px = -13;
          pArr.setX(i, px);
          pArr.setY(i, py > 4.8 ? -3.8 : py < -4.2 ? 4.4 : py);
        }
        pArr.needsUpdate = true;

        stars.rotation.y = elapsed * 0.015;
        camera.position.x += (pointerX * 1.15 - camera.position.x) * 0.04;
        camera.position.y +=
          (3.6 - pointerY * 0.55 - camera.position.y) * 0.04;
        camera.lookAt(0, 0.1, -1.5);
      }

      renderer.render(scene, camera);
    };

    // Initial render
    renderer.render(scene, camera);
    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', handlePointerMove);
      observer.disconnect();
      resizeObserver.disconnect();
      waveGeo.dispose();
      waveMat.dispose();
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
        // Ignore context-loss cleanup errors in non-standard WebGL environments
      }
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  if (webglFailed) {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-br from-emerald-950/35 via-slate-950/60 to-sky-950/35"
      />
    );
  }

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    />
  );
}
