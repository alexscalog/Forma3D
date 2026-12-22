import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Maximize2 } from 'lucide-react';
import type { CameraPreset, MeshMetrics, ViewportDisplayMode } from '../types';

interface Viewport3DProps {
  geometry: THREE.BufferGeometry | null;
  displayMode: ViewportDisplayMode;
  bedX: number;
  bedY: number;
  bedZ: number;
  overhangAngleDeg: number;
  planeCutPreviewMm: number;
  metrics: MeshMetrics | null;
  isCompiling?: boolean;
}

/**
 * Builds a non-indexed geometry with per-triangle vertex colors highlighting overhangs > angleDeg.
 */
function buildOverhangGeometry(
  source: THREE.BufferGeometry,
  overhangAngleDeg: number
): THREE.BufferGeometry {
  const g = source.index ? source.toNonIndexed() : source.clone();
  g.computeBoundingBox();
  const minZ = g.boundingBox?.min.z ?? 0;
  const bedTol = minZ + 0.35;
  const thresholdNz = -Math.sin((overhangAngleDeg * Math.PI) / 180);

  const pos = g.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const n = new THREE.Vector3();

  // Safe color: warm industrial matte ceramic grey-white; Overhang: vivid coral-red
  const safeR = 0.78, safeG = 0.81, safeB = 0.85;
  const warnR = 0.96, warnG = 0.62, warnB = 0.14;
  const hotR = 0.94, hotG = 0.25, hotB = 0.22;

  const mildThresholdNz = -Math.sin((Math.max(20, overhangAngleDeg - 12) * Math.PI) / 180);

  const triCount = Math.floor(pos.count / 3);
  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    a.fromBufferAttribute(pos, i0);
    b.fromBufferAttribute(pos, i0 + 1);
    c.fromBufferAttribute(pos, i0 + 2);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    n.crossVectors(ab, ac).normalize();

    const maxTriZ = Math.max(a.z, b.z, c.z);
    let r = safeR, gr = safeG, bl = safeB;

    if (maxTriZ > bedTol && n.z < thresholdNz) {
      r = hotR; gr = hotG; bl = hotB;
    } else if (maxTriZ > bedTol && n.z < mildThresholdNz) {
      r = warnR; gr = warnG; bl = warnB;
    }

    for (let k = 0; k < 3; k++) {
      colors[(i0 + k) * 3] = r;
      colors[(i0 + k) * 3 + 1] = gr;
      colors[(i0 + k) * 3 + 2] = bl;
    }
  }

  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * Builds the millimeter-accurate Z-up printer build plate & volume wireframe.
 */
function buildPrinterBedGroup(bedX: number, bedY: number, bedZ: number): THREE.Group {
  const group = new THREE.Group();

  // Dark PEI textured plate surface slightly below Z = 0 to prevent z-fighting
  const plateGeom = new THREE.PlaneGeometry(bedX, bedY);
  const plateMat = new THREE.MeshStandardMaterial({
    color: 0x171b22,
    roughness: 0.88,
    metalness: 0.15,
    side: THREE.DoubleSide,
  });
  const plate = new THREE.Mesh(plateGeom, plateMat);
  plate.position.set(0, 0, -0.08);
  plate.receiveShadow = true;
  group.add(plate);

  // Precision millimeter grid lines (minor 10 mm, major 50 mm)
  const minorVerts: number[] = [];
  const majorVerts: number[] = [];
  const halfX = bedX / 2;
  const halfY = bedY / 2;

  for (let x = -Math.floor(halfX / 10) * 10; x <= halfX; x += 10) {
    const target = Math.abs(x) % 50 === 0 ? majorVerts : minorVerts;
    target.push(x, -halfY, 0.01, x, halfY, 0.01);
  }
  for (let y = -Math.floor(halfY / 10) * 10; y <= halfY; y += 10) {
    const target = Math.abs(y) % 50 === 0 ? majorVerts : minorVerts;
    target.push(-halfX, y, 0.01, halfX, y, 0.01);
  }

  if (minorVerts.length > 0) {
    const gMinor = new THREE.BufferGeometry();
    gMinor.setAttribute('position', new THREE.Float32BufferAttribute(minorVerts, 3));
    group.add(
      new THREE.LineSegments(
        gMinor,
        new THREE.LineBasicMaterial({ color: 0x262c38, transparent: true, opacity: 0.7 })
      )
    );
  }

  if (majorVerts.length > 0) {
    const gMajor = new THREE.BufferGeometry();
    gMajor.setAttribute('position', new THREE.Float32BufferAttribute(majorVerts, 3));
    group.add(
      new THREE.LineSegments(
        gMajor,
        new THREE.LineBasicMaterial({ color: 0x3b4456, transparent: true, opacity: 0.85 })
      )
    );
  }

  // Perimeter border of build plate
  const borderPts = [
    new THREE.Vector3(-halfX, -halfY, 0.03),
    new THREE.Vector3(halfX, -halfY, 0.03),
    new THREE.Vector3(halfX, halfY, 0.03),
    new THREE.Vector3(-halfX, halfY, 0.03),
    new THREE.Vector3(-halfX, -halfY, 0.03),
  ];
  const borderGeom = new THREE.BufferGeometry().setFromPoints(borderPts);
  group.add(
    new THREE.Line(
      borderGeom,
      new THREE.LineBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.6 })
    )
  );

  // Subtle vertical build volume wireframe cage
  const boxGeom = new THREE.BoxGeometry(bedX, bedY, bedZ);
  const edgesGeom = new THREE.EdgesGeometry(boxGeom);
  boxGeom.dispose();
  const cage = new THREE.LineSegments(
    edgesGeom,
    new THREE.LineBasicMaterial({ color: 0x4b5563, transparent: true, opacity: 0.22 })
  );
  cage.position.set(0, 0, bedZ / 2);
  group.add(cage);

  // Small origin axis triad at front-left corner of bed
  const ox = -halfX + 6;
  const oy = -halfY + 6;
  const axisLen = 22;
  const addAxis = (to: [number, number, number], color: number) => {
    const g = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(ox, oy, 0.15),
      new THREE.Vector3(ox + to[0], oy + to[1], 0.15 + to[2]),
    ]);
    group.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color })));
  };
  addAxis([axisLen, 0, 0], 0xef4444); // X
  addAxis([0, axisLen, 0], 0x10b981); // Y
  addAxis([0, 0, axisLen], 0x3b82f6); // Z

  return group;
}

export const Viewport3D: React.FC<Viewport3DProps> = ({
  geometry,
  displayMode,
  bedX,
  bedY,
  bedZ,
  overhangAngleDeg,
  planeCutPreviewMm,
  metrics,
  isCompiling,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);

  const bedGroupRef = useRef<THREE.Group | null>(null);
  const modelGroupRef = useRef<THREE.Group | null>(null);
  const cutPlaneRef = useRef<THREE.Mesh | null>(null);
  const hasFramedRef = useRef(false);

  const focusCamera = (preset: CameraPreset) => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;

    let cx = 0, cy = 0, cz = 20;
    let radius = 70;

    if (geometry) {
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      if (geometry.boundingBox) {
        const center = new THREE.Vector3();
        geometry.boundingBox.getCenter(center);
        cx = center.x;
        cy = center.y;
        cz = center.z;
      }
      if (geometry.boundingSphere) {
        radius = Math.max(25, geometry.boundingSphere.radius);
      }
    }

    const dist = radius * 2.55;
    controls.target.set(cx, cy, cz);

    if (preset === 'front') {
      camera.position.set(cx, cy - dist, cz + radius * 0.12);
    } else if (preset === 'top') {
      camera.position.set(cx, cy - 0.01, cz + dist * 1.15);
    } else if (preset === 'side') {
      camera.position.set(cx + dist, cy, cz + radius * 0.12);
    } else {
      // iso or fit
      camera.position.set(cx + dist * 0.72, cy - dist * 0.78, cz + dist * 0.56);
    }

    camera.near = Math.max(0.2, dist / 500);
    camera.far = Math.max(2500, dist * 12);
    camera.updateProjectionMatrix();
    controls.update();
  };

  // Initialize Three.js WebGL scene (Z-Up)
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(40, host.clientWidth / Math.max(1, host.clientHeight), 0.5, 4000);
    camera.up.set(0, 0, 1);
    camera.position.set(145, -165, 118);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.maxPolarAngle = Math.PI * 0.88;
    controls.target.set(0, 0, 22);
    controls.update();
    controlsRef.current = controls;

    // Studio 3-point lighting tailored for CAD geometry clarity
    const hemiLight = new THREE.HemisphereLight(0xeef2ff, 0x20242c, 0.78);
    hemiLight.position.set(0, 0, 300);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(160, -180, 260);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 20;
    keyLight.shadow.camera.far = 900;
    keyLight.shadow.camera.left = -180;
    keyLight.shadow.camera.right = 180;
    keyLight.shadow.camera.top = 180;
    keyLight.shadow.camera.bottom = -180;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xfdba74, 0.55);
    rimLight.position.set(-180, 150, 140);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.35);
    fillLight.position.set(-120, -120, 60);
    scene.add(fillLight);

    // Model container group
    const modelGroup = new THREE.Group();
    scene.add(modelGroup);
    modelGroupRef.current = modelGroup;

    // Translucent plane-cut preview disc
    const cutPlaneGeom = new THREE.PlaneGeometry(1, 1);
    const cutPlaneMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const cutPlane = new THREE.Mesh(cutPlaneGeom, cutPlaneMat);
    cutPlane.visible = false;
    scene.add(cutPlane);
    cutPlaneRef.current = cutPlane;

    let animId = 0;
    const renderLoop = () => {
      animId = requestAnimationFrame(renderLoop);
      controls.update();
      renderer.render(scene, camera);
    };
    renderLoop();

    const resizeObserver = new ResizeObserver(() => {
      if (!host) return;
      const w = host.clientWidth;
      const h = Math.max(1, host.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(host);

    return () => {
      cancelAnimationFrame(animId);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Rebuild printer bed when dimensions change
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (bedGroupRef.current) {
      scene.remove(bedGroupRef.current);
      bedGroupRef.current.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
      });
    }
    const bedGroup = buildPrinterBedGroup(bedX, bedY, bedZ);
    scene.add(bedGroup);
    bedGroupRef.current = bedGroup;
  }, [bedX, bedY, bedZ]);

  // Update active 3D model mesh & display mode
  useEffect(() => {
    const group = modelGroupRef.current;
    if (!group) return;

    // Clean previous meshes
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      const mesh = child as THREE.Mesh;
      if (mesh.geometry && mesh.geometry !== geometry) {
        mesh.geometry.dispose();
      }
      if (mesh.material) {
        if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
        else mesh.material.dispose();
      }
    }

    if (!geometry) return;

    if (displayMode === 'overhang') {
      const ovGeom = buildOverhangGeometry(geometry, overhangAngleDeg);
      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.52,
        metalness: 0.08,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(ovGeom, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    } else if (displayMode === 'wireframe') {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xf97316,
        wireframe: true,
        roughness: 0.6,
      });
      const mesh = new THREE.Mesh(geometry, mat);
      group.add(mesh);
    } else if (displayMode === 'xray') {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.34,
        roughness: 0.3,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geometry, mat);
      group.add(mesh);

      const edges = new THREE.EdgesGeometry(geometry, 24);
      const edgeLine = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.55 })
      );
      group.add(edgeLine);
    } else {
      // Solid studio satin filament finish with crisp CAD creased normals
      const displayGeom = toCreasedNormals(geometry.clone(), Math.PI / 5);
      const mat = new THREE.MeshStandardMaterial({
        color: 0xe86b25,
        roughness: 0.42,
        metalness: 0.08,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(displayGeom, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    if (!hasFramedRef.current) {
      hasFramedRef.current = true;
      focusCamera('iso');
    }
  }, [geometry, displayMode, overhangAngleDeg]);

  // Update interactive Plane Cut preview plane
  useEffect(() => {
    const plane = cutPlaneRef.current;
    if (!plane) return;
    if (planeCutPreviewMm > 0.05 && metrics) {
      const span = Math.max(metrics.sizeX, metrics.sizeY, 40) * 1.4;
      plane.scale.set(span, span, 1);
      plane.position.set(0, 0, metrics.minZ + planeCutPreviewMm);
      plane.visible = true;
    } else {
      plane.visible = false;
    }
  }, [planeCutPreviewMm, metrics]);

  return (
    <div className="viewport-stage">
      <div ref={hostRef} className="viewport-canvas-host" />

      {/* Top HUD overlay */}
      <div className="viewport-hud-top">
        <div className="hud-pill mono">
          <span>
            Cama: {bedX}×{bedY}×{bedZ} mm
          </span>
          {metrics && (
            <>
              <span style={{ opacity: 0.3 }}>|</span>
              <span style={{ color: '#f3f4f6' }}>
                Pieza: {metrics.sizeX.toFixed(1)}×{metrics.sizeY.toFixed(1)}×{metrics.sizeZ.toFixed(1)} mm
              </span>
            </>
          )}
        </div>

        {isCompiling && (
          <div className="hud-pill" style={{ borderColor: 'rgba(249, 115, 22, 0.5)', color: '#fb923c' }}>
            Recalculando sólido...
          </div>
        )}
      </div>

      {/* Overhang color legend */}
      {displayMode === 'overhang' && (
        <div className="viewport-legend">
          <span>
            <i className="legend-swatch" style={{ background: '#c7cfd9', marginRight: 5 }} />
            Imprimible
          </span>
          <span>
            <i className="legend-swatch" style={{ background: '#f59e0b', marginRight: 5 }} />
            Precaución
          </span>
          <span>
            <i className="legend-swatch" style={{ background: '#ef4444', marginRight: 5 }} />
            Voladizo &gt;{overhangAngleDeg}° (soportes)
          </span>
        </div>
      )}

      {/* Camera preset bar */}
      <div className="viewport-hud-bottom" role="toolbar" aria-label="Vistas de cámara">
        <button id="cam-iso" className="segmented-btn" onClick={() => focusCamera('iso')}>
          ISO
        </button>
        <button id="cam-front" className="segmented-btn" onClick={() => focusCamera('front')}>
          Frontal
        </button>
        <button id="cam-top" className="segmented-btn" onClick={() => focusCamera('top')}>
          Superior
        </button>
        <button id="cam-side" className="segmented-btn" onClick={() => focusCamera('side')}>
          Lateral
        </button>
        <button
          id="cam-fit"
          className="segmented-btn"
          title="Encuadrar pieza"
          onClick={() => focusCamera('fit')}
        >
          <Maximize2 size={13} />
          Encuadrar
        </button>
      </div>
    </div>
  );
};
