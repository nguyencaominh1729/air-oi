import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Box, Orbit, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import type { CityId } from '../../types/airQuality';
import { CITY_BRAND_COLORS, getAqiStyle } from '../../lib/aqiScale';
import { createGlowParticleTexture, prefersReducedMotion } from './textureUtils';

export interface AtmosphericDiorama3DProps {
  city: CityId;
  predictedAqi: number;
  pm25: number;
  no2: number;
  aod: number;
  uvIndex: number;
  month: number;
  modelLabel: string;
}

export function AtmosphericDiorama3D({
  city,
  predictedAqi,
  pm25,
  no2,
  aod,
  uvIndex,
  month,
  modelLabel,
}: AtmosphericDiorama3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [autoRotate, setAutoRotate] = useState(true);
  const [webglFailed, setWebglFailed] = useState(false);

  const stateRef = useRef({
    city,
    predictedAqi,
    pm25,
    no2,
    aod,
    uvIndex,
    month,
    autoRotate,
  });
  stateRef.current = {
    city,
    predictedAqi,
    pm25,
    no2,
    aod,
    uvIndex,
    month,
    autoRotate,
  };

  const resetCamRef = useRef<(() => void) | null>(null);
  const zoomFnRef = useRef<((factor: number) => void) | null>(null);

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
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    const width = container.clientWidth || 320;
    const height = container.clientHeight || 248;
    renderer.setSize(width, height, false);
    renderer.domElement.style.position = 'absolute';
    renderer.domElement.style.inset = '0';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(39, width / height, 0.1, 100);
    const defaultCam = new THREE.Vector3(8.5, 5.8, 9.2);
    camera.position.copy(defaultCam);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.target.set(0, 1.55, 0);
    controls.minDistance = 3.0;
    controls.maxDistance = 19.0;
    controls.maxPolarAngle = Math.PI / 2.08;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.9 * motionScale;

    resetCamRef.current = () => {
      camera.position.copy(defaultCam);
      controls.target.set(0, 1.55, 0);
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

    const ambLight = new THREE.AmbientLight(0xdbeafe, 0.72);
    scene.add(ambLight);
    const sunLight = new THREE.DirectionalLight(0xfff5e0, 1.1);
    sunLight.position.set(7, 13, 8);
    scene.add(sunLight);
    const fillLight = new THREE.DirectionalLight(0x7ee0a3, 0.48);
    fillLight.position.set(-7, 5, -6);
    scene.add(fillLight);

    // Tower beacon point light
    const beaconLight = new THREE.PointLight(0x38bdf8, 4.2, 10);
    beaconLight.position.set(0, 4.6, -0.35);
    scene.add(beaconLight);

    // Diorama Obsidian Plinth
    const baseGeo = new THREE.BoxGeometry(8.4, 0.36, 8.4);
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x161b21,
      roughness: 0.55,
      metalness: 0.32,
    });
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.position.y = -0.18;
    scene.add(baseMesh);

    const grid = new THREE.GridHelper(8.0, 12, 0x2a3542, 0x1a2027);
    grid.position.y = 0.01;
    scene.add(grid);

    // Translucent Glass Containment Frame
    const frameBoxGeo = new THREE.BoxGeometry(8.0, 5.2, 8.0);
    const frameEdges = new THREE.EdgesGeometry(frameBoxGeo);
    const frameMat = new THREE.LineBasicMaterial({
      color: 0x7ee0a3,
      transparent: true,
      opacity: 0.36,
    });
    const glassFrame = new THREE.LineSegments(frameEdges, frameMat);
    glassFrame.position.y = 2.6;
    scene.add(glassFrame);
    frameBoxGeo.dispose();

    // Stylized River / Harbor Band with subtle shimmer
    const riverGeo = new THREE.PlaneGeometry(7.9, 1.35);
    riverGeo.rotateX(-Math.PI / 2);
    const riverMat = new THREE.MeshStandardMaterial({
      color: 0x17324a,
      emissive: 0x0c4a6e,
      emissiveIntensity: 0.35,
      roughness: 0.16,
      metalness: 0.65,
      transparent: true,
      opacity: 0.82,
    });
    const riverMesh = new THREE.Mesh(riverGeo, riverMat);
    riverMesh.position.set(0, 0.018, 2.2);
    scene.add(riverMesh);

    // Procedural City Skyline + lit rooftop crowns
    const buildingsGroup = new THREE.Group();
    const bGeoList: THREE.BufferGeometry[] = [];
    const buildingMat = new THREE.MeshStandardMaterial({
      color: 0x26303d,
      roughness: 0.42,
      metalness: 0.35,
    });
    const spireMat = new THREE.MeshStandardMaterial({
      color: 0x3b4d63,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.55,
    });
    const windowMat = new THREE.MeshBasicMaterial({
      color: 0xfde68a,
      transparent: true,
      opacity: 0.72,
    });

    let seed = 137;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    for (let gx = -3.0; gx <= 3.0; gx += 1.15) {
      for (let gz = -3.0; gz <= 1.2; gz += 1.15) {
        if (Math.abs(gx) < 0.6 && Math.abs(gz) < 0.6) continue;
        const bh = 0.55 + Math.pow(rnd(), 1.35) * 2.25;
        const bw = 0.52 + rnd() * 0.34;
        const bd = 0.52 + rnd() * 0.34;
        const g = new THREE.BoxGeometry(bw, bh, bd);
        bGeoList.push(g);
        const m = new THREE.Mesh(g, buildingMat);
        const px = gx + (rnd() - 0.5) * 0.18;
        const pz = gz + (rnd() - 0.5) * 0.18;
        m.position.set(px, bh / 2, pz);
        buildingsGroup.add(m);

        if (bh > 1.45) {
          const capG = new THREE.BoxGeometry(bw * 0.74, 0.055, bd * 0.74);
          bGeoList.push(capG);
          const capM = new THREE.Mesh(capG, windowMat);
          capM.position.set(px, bh + 0.03, pz);
          buildingsGroup.add(capM);
        }
      }
    }

    // Hero Central Landmark Tower + Holographic Scan Ring
    const heroBaseGeo = new THREE.BoxGeometry(0.82, 2.8, 0.82);
    const heroTopGeo = new THREE.BoxGeometry(0.5, 1.05, 0.5);
    const heroSpireGeo = new THREE.CylinderGeometry(0.03, 0.08, 0.8, 8);
    bGeoList.push(heroBaseGeo, heroTopGeo, heroSpireGeo);

    const heroBase = new THREE.Mesh(heroBaseGeo, spireMat);
    heroBase.position.set(0, 1.4, -0.35);
    const heroTop = new THREE.Mesh(heroTopGeo, spireMat);
    heroTop.position.set(0, 3.3, -0.35);
    const heroSpire = new THREE.Mesh(heroSpireGeo, spireMat);
    heroSpire.position.set(0, 4.15, -0.35);
    buildingsGroup.add(heroBase, heroTop, heroSpire);

    const scanRingGeo = new THREE.RingGeometry(0.75, 0.88, 48);
    scanRingGeo.rotateX(-Math.PI / 2);
    const scanRingMat = new THREE.MeshBasicMaterial({
      color: 0x7ee0a3,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const scanRing = new THREE.Mesh(scanRingGeo, scanRingMat);
    scanRing.position.set(0, 1.5, -0.35);
    buildingsGroup.add(scanRing);

    scene.add(buildingsGroup);

    // 4 Continuously flowing luminous wind streamlines across the diorama skyline
    const windGeos: THREE.BufferGeometry[] = [];
    const windMats: THREE.LineBasicMaterial[] = [];
    const windSegs = 36;
    const windHeights = [1.05, 1.85, 2.55, 3.25];
    const windZs = [-2.2, -0.4, 1.1, 2.3];
    for (let w = 0; w < 4; w++) {
      const wPts = new Float32Array(windSegs * 3);
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.BufferAttribute(wPts, 3));
      const wm = new THREE.LineBasicMaterial({
        color: 0x7ee0a3,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      scene.add(new THREE.Line(wg, wm));
      windGeos.push(wg);
      windMats.push(wm);
    }

    // Street-level NO2 traffic glow haze layer
    const no2Geo = new THREE.PlaneGeometry(7.7, 7.7);
    no2Geo.rotateX(-Math.PI / 2);
    const no2Mat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const no2Layer = new THREE.Mesh(no2Geo, no2Mat);
    no2Layer.position.y = 0.28;
    scene.add(no2Layer);

    // Atmospheric Thermal Inversion Lid (breathes & lowers when smog/winter traps dust)
    const lidGeo = new THREE.PlaneGeometry(7.85, 7.85);
    lidGeo.rotateX(-Math.PI / 2);
    const lidMat = new THREE.MeshBasicMaterial({
      color: 0xf06a5b,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const lidMesh = new THREE.Mesh(lidGeo, lidMat);
    lidMesh.position.y = 3.4;
    scene.add(lidMesh);

    const lidBorderBox = new THREE.BoxGeometry(7.88, 0.04, 7.88);
    const lidBorderGeo = new THREE.EdgesGeometry(lidBorderBox);
    lidBorderBox.dispose();
    const lidBorderMat = new THREE.LineBasicMaterial({
      color: 0xf06a5b,
      transparent: true,
      opacity: 0.68,
    });
    const lidBorder = new THREE.LineSegments(lidBorderGeo, lidBorderMat);
    lidBorder.position.y = 3.4;
    scene.add(lidBorder);

    // Dynamic 3D PM2.5 Particulate Storm inside glass cube (960 particles)
    const dustCount = 960;
    const dustPos = new Float32Array(dustCount * 3);
    const dustPhases = new Float32Array(dustCount);
    const dustSpeeds = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * 7.5;
      dustPos[i * 3 + 1] = 0.25 + Math.random() * 4.4;
      dustPos[i * 3 + 2] = (Math.random() - 0.5) * 7.5;
      dustPhases[i] = Math.random() * Math.PI * 2;
      dustSpeeds[i] = 0.55 + Math.random() * 0.9;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const glowTex = createGlowParticleTexture();
    const dustMat = new THREE.PointsMaterial({
      size: 0.22,
      map: glowTex,
      color: 0xf59e5b,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const dustPoints = new THREE.Points(dustGeo, dustMat);
    dustPoints.frustumCulled = false;
    scene.add(dustPoints);

    const targetColor = new THREE.Color('#f59e5b');
    const targetCityAccent = new THREE.Color('#38bdf8');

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
        renderer.setSize(w, h, false);
      }
    });
    resizeObs.observe(container);

    let rafId = 0;
    let elapsed = 0;
    let lastTime = performance.now();

    const animate = (now: number) => {
      rafId = window.requestAnimationFrame(animate);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      if (!isVisible || document.visibilityState === 'hidden') return;

      const st = stateRef.current;
      const aqiMeta = getAqiStyle(st.predictedAqi);
      const cityAccent = CITY_BRAND_COLORS[st.city].stroke;

      controls.autoRotate = st.autoRotate;
      controls.autoRotateSpeed = 0.9 * motionScale;
      controls.update();

      const isWinter = st.month === 11 || st.month === 12 || st.month <= 3;
      const smogRatio = Math.max(0, Math.min(1, st.pm25 / 120));
      const aodRatio = Math.max(0, Math.min(1, st.aod / 1.1));
      const invStrength = Math.max(
        0.1,
        Math.min(1, smogRatio * 0.58 + aodRatio * 0.22 + (isWinter ? 0.25 : 0)),
      );

      // Dust, wind streamlines, scan ring & inversion lid ALWAYS animate continuously!
      elapsed += dt * motionScale;

      const breathOffset = Math.sin(elapsed * 1.45) * 0.09;
      const targetLidY = 4.9 - invStrength * 2.5 + breathOffset;
      lidMesh.position.y += (targetLidY - lidMesh.position.y) * 0.09;
      lidBorder.position.y = lidMesh.position.y;

      targetColor.set(aqiMeta.hex);
      targetCityAccent.set(cityAccent);

      lidMat.color.lerp(targetColor, 0.08);
      lidBorderMat.color.lerp(targetColor, 0.08);
      lidMat.opacity += (invStrength * 0.34 + Math.sin(elapsed * 2.1) * 0.04 - lidMat.opacity) * 0.08;
      lidBorderMat.opacity += (0.28 + invStrength * 0.52 - lidBorderMat.opacity) * 0.08;

      frameMat.color.lerp(targetCityAccent, 0.08);
      spireMat.emissive.lerp(targetCityAccent, 0.08);
      beaconLight.color.lerp(targetCityAccent, 0.08);
      scanRingMat.color.lerp(targetColor, 0.08);

      // Street-level NO2 pulse
      const no2Norm = Math.max(0, Math.min(1, st.no2 / 55));
      no2Mat.opacity += (0.05 + no2Norm * 0.28 + Math.sin(elapsed * 1.8) * 0.025 - no2Mat.opacity) * 0.08;

      // Sunlight, window glow & river shimmer
      const uvNorm = Math.max(0.28, Math.min(1.3, st.uvIndex / 1.4));
      sunLight.intensity += (Math.max(0.48, uvNorm * (1.18 - aodRatio * 0.42)) - sunLight.intensity) * 0.08;
      ambLight.intensity += (0.6 + (1 - aodRatio) * 0.25 - ambLight.intensity) * 0.08;
      windowMat.opacity = 0.56 + Math.sin(elapsed * 2.2) * 0.18;
      riverMat.emissiveIntensity = 0.28 + Math.sin(elapsed * 1.9) * 0.14;

      // Holographic scan ring rising smoothly up the landmark skyscraper
      const scanPhase = (elapsed * 0.38) % 1;
      scanRing.position.y = 0.35 + scanPhase * 3.85;
      const ringScale = 0.85 + Math.sin(scanPhase * Math.PI) * 0.55;
      scanRing.scale.set(ringScale, ringScale, 1);
      scanRingMat.opacity = Math.sin(scanPhase * Math.PI) * 0.72;

      // Flowing 3D wind ribbons around the skyline
      const ceiling = lidMesh.position.y - 0.15;
      for (let w = 0; w < 4; w++) {
        const attr = windGeos[w].attributes.position as THREE.BufferAttribute;
        const baseY = Math.min(ceiling - 0.15, windHeights[w]);
        for (let k = 0; k < windSegs; k++) {
          const u = k / (windSegs - 1);
          const x = (u - 0.5) * 7.6;
          const y = baseY + Math.sin(x * 0.9 - elapsed * (2.2 + w * 0.3) + w) * 0.22;
          const z = windZs[w] + Math.cos(x * 0.7 - elapsed * 1.6 + w * 1.4) * 0.45;
          attr.setXYZ(k, x, Math.max(0.3, y), z);
        }
        attr.needsUpdate = true;
        windMats[w].color.lerp(w % 2 === 0 ? targetCityAccent : targetColor, 0.08);
      }

      // PM2.5 particle cloud density, color & continuous swirling motion (even when zoomed inside!)
      dustMat.color.lerp(targetColor, 0.1);
      dustMat.opacity += (Math.min(0.94, Math.max(0.28, st.pm25 / 92)) - dustMat.opacity) * 0.08;
      dustMat.size += (Math.min(0.34, 0.14 + smogRatio * 0.19) - dustMat.size) * 0.08;

      const driftSpeed = 0.9 + (1 - invStrength) * 1.25;
      const posAttr = dustGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < dustCount; i++) {
        let x = posAttr.getX(i) + dt * motionScale * driftSpeed * dustSpeeds[i];
        let y =
          posAttr.getY(i) +
          Math.sin(elapsed * 1.6 + dustPhases[i]) * dt * motionScale * 0.36;
        let z =
          posAttr.getZ(i) +
          Math.cos(elapsed * 1.1 + dustPhases[i]) * dt * motionScale * 0.24;
        if (x > 3.78) x = -3.78;
        if (z > 3.78) z = -3.78;
        else if (z < -3.78) z = 3.78;
        if (y > ceiling) {
          y = 0.25 + Math.random() * Math.max(0.45, ceiling - 0.35);
        } else if (y < 0.2) {
          y = 0.26;
        }
        posAttr.setXYZ(i, x, y, z);
      }
      posAttr.needsUpdate = true;

      renderer.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      interObs.disconnect();
      resizeObs.disconnect();
      controls.dispose();
      baseGeo.dispose();
      baseMat.dispose();
      frameEdges.dispose();
      frameMat.dispose();
      riverGeo.dispose();
      riverMat.dispose();
      bGeoList.forEach((g) => g.dispose());
      buildingMat.dispose();
      spireMat.dispose();
      windowMat.dispose();
      scanRingGeo.dispose();
      scanRingMat.dispose();
      windGeos.forEach((g) => g.dispose());
      windMats.forEach((m) => m.dispose());
      no2Geo.dispose();
      no2Mat.dispose();
      lidGeo.dispose();
      lidMat.dispose();
      lidBorderGeo.dispose();
      lidBorderMat.dispose();
      dustGeo.dispose();
      dustMat.dispose();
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
  }, []);

  const aqiStyle = getAqiStyle(predictedAqi);
  const isWinter = month === 11 || month === 12 || month <= 3;
  const physicalSummary =
    pm25 >= 65
      ? 'Lớp nghịch nhiệt hạ thấp · Bụi mịn tích tụ đậm đặc'
      : pm25 >= 35
        ? isWinter
          ? 'Nghịch nhiệt mùa lạnh · Sol khí trung bình'
          : 'Khí quyển bán lưu thông · Có tích tụ cục bộ'
        : 'Trần khí quyển nâng cao · Lưu thông thông thoáng';

  return (
    <div className="relative w-full min-w-0 overflow-hidden rounded-2xl border border-white/[0.09] bg-[#0B0D0F]/92">
      {webglFailed ? (
        <div className="flex h-[248px] items-center justify-center p-6 text-center text-xs text-neutral-400 sm:h-[290px]">
          Mô hình Diorama 3D cần WebGL — vẫn hiển thị đầy đủ chỉ số dự báo bên dưới.
        </div>
      ) : (
        <div
          ref={containerRef}
          className="relative h-[248px] w-full overflow-hidden cursor-grab active:cursor-grabbing sm:h-[300px] lg:h-[320px] short-landscape:h-[220px]"
          role="img"
          aria-label={`Mô hình thành phố 3D What-If cho ${CITY_BRAND_COLORS[city].nameVi} với US AQI dự báo ${predictedAqi.toFixed(1)}`}
        />
      )}

      {/* Top-left Live Prediction Badge */}
      <div className="pointer-events-none absolute left-2.5 top-2.5 rounded-2xl border border-white/[0.1] bg-[#0B0D0F]/84 px-3 py-1.5 backdrop-blur-md sm:left-3 sm:top-3 sm:px-3.5 sm:py-2">
        <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#7EE0A3]">
          <Box className="h-3 w-3" aria-hidden="true" />
          <span>{CITY_BRAND_COLORS[city].nameVi}</span>
        </div>
        <div className="mt-0.5 flex items-baseline gap-1.5 sm:gap-2">
          <span
            className="font-display text-2xl font-extrabold leading-none tabular-nums sm:text-3xl"
            style={{ color: aqiStyle.hex }}
          >
            {predictedAqi.toFixed(1)}
          </span>
          <span className="hidden font-mono text-[10px] text-neutral-400 sm:inline">
            AQI ngày mai
          </span>
          <span
            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${aqiStyle.badgeClass}`}
          >
            {aqiStyle.labelVi}
          </span>
        </div>
        <p className="mt-0.5 hidden font-mono text-[10px] text-neutral-400 sm:block">
          {modelLabel}
        </p>
      </div>

      {/* Top-right 360° Spin + Zoom + Reset Controls */}
      <div className="absolute right-2.5 top-2.5 flex items-center gap-1 sm:right-3 sm:top-3 sm:gap-1.5">
        <button
          type="button"
          onClick={() => setAutoRotate((v) => !v)}
          aria-pressed={autoRotate}
          aria-label="Bật hoặc tắt xoay 360 độ"
          title="Bật/tắt xoay camera 360° (bụi 3D luôn bay liên tục)"
          className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border px-2 text-[11px] font-bold backdrop-blur-md transition-colors focus-visible:outline-2 focus-visible:outline-[#7EE0A3] sm:px-2.5 ${
            autoRotate
              ? 'border-[#7EE0A3]/60 bg-[#7EE0A3]/20 text-[#7EE0A3]'
              : 'border-white/[0.12] bg-[#0B0D0F]/82 text-neutral-200 hover:bg-white/[0.14] hover:text-white'
          }`}
        >
          <Orbit
            className={`h-3.5 w-3.5 ${autoRotate ? 'animate-spin' : ''}`}
            style={autoRotate ? { animationDuration: '6s' } : undefined}
            aria-hidden="true"
          />
          <span className="hidden sm:inline">Xoay 360°</span>
        </button>
        <button
          type="button"
          onClick={() => zoomFnRef.current?.(0.75)}
          aria-label="Phóng to 3D Diorama"
          title="Zoom vào"
          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-white/[0.12] bg-[#0B0D0F]/82 text-neutral-200 backdrop-blur-md transition-colors hover:bg-white/[0.14] hover:text-white focus-visible:outline-2 focus-visible:outline-[#7EE0A3]"
        >
          <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => zoomFnRef.current?.(1.3)}
          aria-label="Thu nhỏ 3D Diorama"
          title="Zoom ra"
          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-white/[0.12] bg-[#0B0D0F]/82 text-neutral-200 backdrop-blur-md transition-colors hover:bg-white/[0.14] hover:text-white focus-visible:outline-2 focus-visible:outline-[#7EE0A3]"
        >
          <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => resetCamRef.current?.()}
          aria-label="Đặt lại góc nhìn 3D Diorama"
          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-white/[0.12] bg-[#0B0D0F]/82 text-neutral-200 backdrop-blur-md transition-colors hover:bg-white/[0.14] hover:text-white focus-visible:outline-2 focus-visible:outline-[#7EE0A3]"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Bottom Atmospheric Physics Status Bar */}
      <div className="pointer-events-none absolute bottom-2.5 left-2.5 right-2.5 flex flex-wrap items-center justify-between gap-2 sm:bottom-3 sm:left-3 sm:right-3">
        <span className="truncate rounded-full border border-white/[0.08] bg-[#0B0D0F]/84 px-2.5 py-1 text-[10px] font-medium text-neutral-200 backdrop-blur-md sm:px-3 sm:text-[11px]">
          {physicalSummary}
        </span>
        <span className="hidden rounded-full border border-white/[0.08] bg-[#0B0D0F]/84 px-2.5 py-1 font-mono text-[10px] text-neutral-400 backdrop-blur-md sm:inline-block">
          PM2.5 {pm25.toFixed(0)} · NO2 {no2.toFixed(0)} · AOD {aod.toFixed(2)} · Th{month}
        </span>
      </div>
    </div>
  );
}
