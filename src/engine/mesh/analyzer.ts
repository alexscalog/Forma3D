import * as THREE from 'three';
import type { FilamentMaterial, MeshMetrics } from '../../types';

export interface AnalysisOptions {
  bedX: number;
  bedY: number;
  bedZ: number;
  material: FilamentMaterial;
  infillPercent: number;
  costPerKgUsd: number;
  overhangAngleDeg: number;
}

/**
 * Analyzes a Z-up millimeter BufferGeometry for 3D print readiness:
 * - Bounding box & printer bed fit
 * - Signed tetrahedral volume (cm³) and surface area (cm²)
 * - Topological watertightness via quantized spatial vertex welding
 * - Overhang ratio (faces steeper than overhangAngleDeg from vertical, excluding bed-contact faces)
 * - Realistic filament weight & cost estimate (walls + infill)
 */
export function analyzeMesh(geometry: THREE.BufferGeometry, options: AnalysisOptions): MeshMetrics {
  const pos = geometry.getAttribute('position');
  if (!pos || pos.count < 3) {
    return {
      triangleCount: 0,
      vertexCount: 0,
      sizeX: 0,
      sizeY: 0,
      sizeZ: 0,
      minZ: 0,
      maxZ: 0,
      volumeCm3: 0,
      surfaceAreaCm2: 0,
      isWatertight: false,
      openEdgeCount: 0,
      nonManifoldEdgeCount: 0,
      overhangPercent: 0,
      overhangFaceCount: 0,
      fitsInBed: true,
      estimatedWeightG: 0,
      estimatedCostUsd: 0,
    };
  }

  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const sizeX = Math.max(0, box.max.x - box.min.x);
  const sizeY = Math.max(0, box.max.y - box.min.y);
  const sizeZ = Math.max(0, box.max.z - box.min.z);
  const minZ = box.min.z;
  const maxZ = box.max.z;

  const index = geometry.index;
  const triangleCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);

  // Quantize vertices at 0.001 mm so non-indexed meshes (like STL) weld cleanly for edge topology checks
  const quantScale = 1000;
  const vertexMap = new Map<string, number>();
  let uniqueVertCount = 0;

  const getWeldedId = (x: number, y: number, z: number): number => {
    const key = `${Math.round(x * quantScale)},${Math.round(y * quantScale)},${Math.round(z * quantScale)}`;
    const existing = vertexMap.get(key);
    if (existing !== undefined) return existing;
    const id = uniqueVertCount++;
    vertexMap.set(key, id);
    return id;
  };

  // Track undirected edge incidence count
  const edgeCounts = new Map<string, number>();
  const addEdge = (u: number, v: number) => {
    if (u === v) return;
    const key = u < v ? `${u}_${v}` : `${v}_${u}`;
    edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1);
  };

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const cross = new THREE.Vector3();

  // Overhang threshold: face normal pointing downward steeper than angle from vertical.
  // A vertical wall has nz = 0. A horizontal ceiling facing down has nz = -1.
  // An overhang at `angle` degrees from vertical (e.g. 45°) has nz = -sin(angle).
  const overhangThresholdNz = -Math.sin((options.overhangAngleDeg * Math.PI) / 180);
  const bedToleranceZ = minZ + 0.35; // faces resting on build plate are supported

  let signedVolumeMm3 = 0;
  let surfaceAreaMm2 = 0;
  let overhangAreaMm2 = 0;
  let overhangFaceCount = 0;

  for (let t = 0; t < triangleCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3;
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

    a.fromBufferAttribute(pos, i0);
    b.fromBufferAttribute(pos, i1);
    c.fromBufferAttribute(pos, i2);

    // Welded topology
    const wa = getWeldedId(a.x, a.y, a.z);
    const wb = getWeldedId(b.x, b.y, b.z);
    const wc = getWeldedId(c.x, c.y, c.z);
    addEdge(wa, wb);
    addEdge(wb, wc);
    addEdge(wc, wa);

    // Signed tetrahedron volume: dot(a, cross(b, c)) / 6
    cross.crossVectors(b, c);
    signedVolumeMm3 += a.dot(cross) / 6;

    // Area & face normal
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    cross.crossVectors(ab, ac);
    const area = 0.5 * cross.length();
    surfaceAreaMm2 += area;

    if (area > 1e-6) {
      cross.normalize();
      const maxTriZ = Math.max(a.z, b.z, c.z);
      if (cross.z < overhangThresholdNz && maxTriZ > bedToleranceZ) {
        overhangFaceCount++;
        overhangAreaMm2 += area;
      }
    }
  }

  let openEdgeCount = 0;
  let nonManifoldEdgeCount = 0;
  for (const count of edgeCounts.values()) {
    if (count === 1) openEdgeCount++;
    else if (count > 2) nonManifoldEdgeCount++;
  }

  const volumeCm3 = Math.abs(signedVolumeMm3) / 1000;
  const surfaceAreaCm2 = surfaceAreaMm2 / 100;
  const isWatertight = triangleCount >= 4 && openEdgeCount === 0 && nonManifoldEdgeCount === 0;
  const overhangPercent = surfaceAreaMm2 > 0 ? (overhangAreaMm2 / surfaceAreaMm2) * 100 : 0;

  const fitsInBed =
    sizeX <= options.bedX + 0.01 &&
    sizeY <= options.bedY + 0.01 &&
    sizeZ <= options.bedZ + 0.01;

  // Estimate effective printed volume: shell (~1.2 mm effective wall thickness) + interior * infill
  const shellThicknessCm = 0.12;
  const shellVolumeCm3 = Math.min(volumeCm3, surfaceAreaCm2 * shellThicknessCm);
  const innerVolumeCm3 = Math.max(0, volumeCm3 - shellVolumeCm3);
  const effectiveVolumeCm3 = shellVolumeCm3 + innerVolumeCm3 * (Math.min(100, Math.max(0, options.infillPercent)) / 100);

  const estimatedWeightG = effectiveVolumeCm3 * options.material.densityGPerCm3;
  const estimatedCostUsd = (estimatedWeightG / 1000) * options.costPerKgUsd;

  return {
    triangleCount,
    vertexCount: uniqueVertCount,
    sizeX,
    sizeY,
    sizeZ,
    minZ,
    maxZ,
    volumeCm3,
    surfaceAreaCm2,
    isWatertight,
    openEdgeCount,
    nonManifoldEdgeCount,
    overhangPercent,
    overhangFaceCount,
    fitsInBed,
    estimatedWeightG,
    estimatedCostUsd,
  };
}
