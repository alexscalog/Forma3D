import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getManifoldWasm, geometryToManifold, manifoldToGeometry } from '../cad/manifoldKernel';

function cloneCleanGeometry(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const cloned = geometry.clone();
  cloned.computeBoundingBox();
  return cloned;
}

/**
 * Translates geometry along Z so its lowest point rests cleanly on Z = 0.
 */
export function dropToBed(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = cloneCleanGeometry(geometry);
  const box = g.boundingBox!;
  if (Math.abs(box.min.z) > 1e-6) {
    g.translate(0, 0, -box.min.z);
    g.computeBoundingBox();
    g.computeBoundingSphere();
  }
  return g;
}

/**
 * Centers geometry horizontally at X = 0, Y = 0 while preserving Z position.
 */
export function centerXY(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = cloneCleanGeometry(geometry);
  const box = g.boundingBox!;
  const cx = (box.min.x + box.max.x) / 2;
  const cy = (box.min.y + box.max.y) / 2;
  g.translate(-cx, -cy, 0);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * Scales geometry to exact millimeter dimensions (X, Y, Z) and keeps it centered on the bed.
 */
export function scaleToDimensions(
  geometry: THREE.BufferGeometry,
  targetX: number,
  targetY: number,
  targetZ: number
): THREE.BufferGeometry {
  const g = cloneCleanGeometry(geometry);
  const box = g.boundingBox!;
  const curX = Math.max(1e-4, box.max.x - box.min.x);
  const curY = Math.max(1e-4, box.max.y - box.min.y);
  const curZ = Math.max(1e-4, box.max.z - box.min.z);

  const sx = Math.max(0.5, targetX) / curX;
  const sy = Math.max(0.5, targetY) / curY;
  const sz = Math.max(0.5, targetZ) / curZ;

  g.scale(sx, sy, sz);
  g.computeVertexNormals();
  return dropToBed(centerXY(g));
}

/**
 * Rotates geometry by 90 degrees around the chosen axis and settles it onto Z = 0.
 */
export function rotateGeometry90(
  geometry: THREE.BufferGeometry,
  axis: 'x' | 'y' | 'z',
  degrees = 90
): THREE.BufferGeometry {
  const g = cloneCleanGeometry(geometry);
  const box = g.boundingBox!;
  const center = new THREE.Vector3();
  box.getCenter(center);

  g.translate(-center.x, -center.y, -center.z);
  const rad = (degrees * Math.PI) / 180;
  if (axis === 'x') g.rotateX(rad);
  else if (axis === 'y') g.rotateY(rad);
  else g.rotateZ(rad);
  g.translate(center.x, center.y, center.z);
  g.computeVertexNormals();

  return dropToBed(centerXY(g));
}

/**
 * Flattens the bottom of a mesh by slicing off `cutHeightMm` from its lowest point (`minZ + cutHeightMm`),
 * producing a crisp flat bottom resting on Z = 0.
 * Uses exact Manifold CSG boolean subtraction when possible, with an analytic Z-clip fallback for open meshes.
 */
export async function planeCutBottom(
  geometry: THREE.BufferGeometry,
  cutHeightMm: number
): Promise<THREE.BufferGeometry> {
  if (cutHeightMm <= 0.05) {
    return dropToBed(geometry);
  }

  const g = dropToBed(geometry);
  const box = g.boundingBox!;
  const height = box.max.z - box.min.z;
  const clampedCut = Math.min(cutHeightMm, Math.max(0.1, height - 0.5));

  // Try exact watertight CSG cut via Manifold first
  const solid = await geometryToManifold(g);
  if (solid) {
    const wasm = await getManifoldWasm();
    const padX = Math.max(50, (box.max.x - box.min.x) * 2 + 20);
    const padY = Math.max(50, (box.max.y - box.min.y) * 2 + 20);
    const cutterHeight = clampedCut + 20;
    const cutter = wasm.Manifold.cube([padX, padY, cutterHeight], true).translate([
      (box.min.x + box.max.x) / 2,
      (box.min.y + box.max.y) / 2,
      clampedCut - cutterHeight / 2,
    ]);
    try {
      const sliced = wasm.Manifold.difference(solid, cutter);
      if (sliced.numTri() > 0) {
        const result = dropToBed(manifoldToGeometry(sliced));
        sliced.delete();
        return result;
      }
      sliced.delete();
    } finally {
      cutter.delete();
      solid.delete();
    }
  }

  // Fallback for open / non-manifold meshes: clip triangles at z = clampedCut and cap boundary centroid
  const nonIndexed = g.index ? g.toNonIndexed() : g;
  const pos = nonIndexed.getAttribute('position');
  const outPositions: number[] = [];
  const boundarySegments: [THREE.Vector3, THREE.Vector3][] = [];

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();

  const interp = (a: THREE.Vector3, b: THREE.Vector3, zCut: number): THREE.Vector3 => {
    const t = (zCut - a.z) / (b.z - a.z);
    return new THREE.Vector3(
      a.x + (b.x - a.x) * t,
      a.y + (b.y - a.y) * t,
      zCut
    );
  };

  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    outPositions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };

  const triCount = Math.floor(pos.count / 3);
  for (let i = 0; i < triCount; i++) {
    v0.fromBufferAttribute(pos, i * 3);
    v1.fromBufferAttribute(pos, i * 3 + 1);
    v2.fromBufferAttribute(pos, i * 3 + 2);

    const verts = [v0.clone(), v1.clone(), v2.clone()];
    const above = verts.filter((v) => v.z >= clampedCut);
    const below = verts.filter((v) => v.z < clampedCut);

    if (above.length === 3) {
      pushTri(verts[0], verts[1], verts[2]);
    } else if (above.length === 1) {
      // Find original winding order starting from the single vertex above
      const idx = verts.findIndex((v) => v.z >= clampedCut);
      const a = verts[idx];
      const b = verts[(idx + 1) % 3];
      const c = verts[(idx + 2) % 3];
      const ab = interp(a, b, clampedCut);
      const ac = interp(a, c, clampedCut);
      pushTri(a, ab, ac);
      boundarySegments.push([ab, ac]);
    } else if (above.length === 2 && below.length === 1) {
      const idx = verts.findIndex((v) => v.z < clampedCut);
      const low = verts[idx];
      const hi1 = verts[(idx + 1) % 3];
      const hi2 = verts[(idx + 2) % 3];
      const p1 = interp(low, hi1, clampedCut);
      const p2 = interp(low, hi2, clampedCut);
      pushTri(hi1, hi2, p2);
      pushTri(hi1, p2, p1);
      boundarySegments.push([p2, p1]);
    }
  }

  // Fan-cap bottom cut plane around centroid of cut boundary so the cut is flat and closed
  if (boundarySegments.length >= 3) {
    const centroid = new THREE.Vector3(0, 0, clampedCut);
    for (const [s, e] of boundarySegments) {
      centroid.x += s.x + e.x;
      centroid.y += s.y + e.y;
    }
    centroid.x /= boundarySegments.length * 2;
    centroid.y /= boundarySegments.length * 2;
    for (const [s, e] of boundarySegments) {
      // Downward-facing normal (-Z)
      pushTri(centroid, e, s);
    }
  }

  if (g.index) nonIndexed.dispose();
  if (outPositions.length < 9) return g;

  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.Float32BufferAttribute(outPositions, 3));
  result.computeVertexNormals();
  return dropToBed(result);
}

/**
 * Adds a solid printable base plinth beneath the current mesh (ideal for figurines/sculptures).
 */
export async function addBasePlinth(
  geometry: THREE.BufferGeometry,
  shape: 'circle' | 'rect',
  heightMm = 4,
  marginMm = 4
): Promise<THREE.BufferGeometry> {
  const g = dropToBed(centerXY(geometry));
  const box = g.boundingBox!;
  const sizeX = Math.max(5, box.max.x - box.min.x);
  const sizeY = Math.max(5, box.max.y - box.min.y);
  const h = Math.max(1.2, heightMm);
  const margin = Math.max(1, marginMm);

  const wasm = await getManifoldWasm();
  let plinthSolid =
    shape === 'circle'
      ? wasm.Manifold.cylinder(h, Math.hypot(sizeX / 2, sizeY / 2) + margin, Math.hypot(sizeX / 2, sizeY / 2) + margin, 64, false)
      : wasm.Manifold.cube([sizeX + margin * 2, sizeY + margin * 2, h], true).translate([0, 0, h / 2]);

  // Try exact boolean union if model is manifold
  const modelSolid = await geometryToManifold(g);
  if (modelSolid) {
    const lifted = modelSolid.translate([0, 0, h - 0.3]);
    try {
      const merged = wasm.Manifold.union(plinthSolid, lifted);
      const out = dropToBed(centerXY(manifoldToGeometry(merged)));
      merged.delete();
      return out;
    } finally {
      lifted.delete();
      modelSolid.delete();
      plinthSolid.delete();
    }
  }

  // Fallback: merge meshes cleanly with slight overlap into the base
  const plinthGeom = manifoldToGeometry(plinthSolid);
  plinthSolid.delete();

  const liftedGeom = g.clone();
  liftedGeom.translate(0, 0, h - 0.3);

  const gA = plinthGeom.index ? plinthGeom.toNonIndexed() : plinthGeom;
  const gB = liftedGeom.index ? liftedGeom.toNonIndexed() : liftedGeom;
  // Normalize attributes to position only before merge
  for (const attr of Object.keys(gA.attributes)) {
    if (attr !== 'position') gA.deleteAttribute(attr);
  }
  for (const attr of Object.keys(gB.attributes)) {
    if (attr !== 'position') gB.deleteAttribute(attr);
  }

  const merged = mergeGeometries([gA, gB], false);
  gA.dispose();
  gB.dispose();
  if (!merged) return g;
  merged.computeVertexNormals();
  return dropToBed(centerXY(merged));
}

export interface RepairReport {
  geometry: THREE.BufferGeometry;
  weldedVerticesRemoved: number;
  degenerateRemoved: number;
  windingFlipped: boolean;
  manifoldRebuilt: boolean;
}

/**
 * Repairs common 3D-printing mesh defects:
 * 1. Welds near-duplicate vertices (0.005 mm tolerance)
 * 2. Removes degenerate / zero-area triangles
 * 3. Fixes inverted triangle winding if signed volume is negative
 * 4. Rebuilds through Manifold-3D when possible to guarantee outward-oriented watertight topology
 */
export async function repairMesh(geometry: THREE.BufferGeometry): Promise<RepairReport> {
  const pos = geometry.getAttribute('position');
  if (!pos || pos.count < 3) {
    return {
      geometry: cloneCleanGeometry(geometry),
      weldedVerticesRemoved: 0,
      degenerateRemoved: 0,
      windingFlipped: false,
      manifoldRebuilt: false,
    };
  }

  const index = geometry.index;
  const origVertCount = pos.count;
  const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);

  // Weld within 0.005 mm tolerance
  const quantScale = 200;
  const vMap = new Map<string, number>();
  const uniqueVerts: number[] = [];
  const getId = (x: number, y: number, z: number): number => {
    const key = `${Math.round(x * quantScale)},${Math.round(y * quantScale)},${Math.round(z * quantScale)}`;
    const existing = vMap.get(key);
    if (existing !== undefined) return existing;
    const id = uniqueVerts.length / 3;
    vMap.set(key, id);
    uniqueVerts.push(x, y, z);
    return id;
  };

  const tris: number[] = [];
  let degenerateRemoved = 0;
  let signedVol6 = 0;

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const cross = new THREE.Vector3();

  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3;
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

    const wa = getId(pos.getX(i0), pos.getY(i0), pos.getZ(i0));
    const wb = getId(pos.getX(i1), pos.getY(i1), pos.getZ(i1));
    const wc = getId(pos.getX(i2), pos.getY(i2), pos.getZ(i2));

    if (wa === wb || wb === wc || wc === wa) {
      degenerateRemoved++;
      continue;
    }

    a.set(uniqueVerts[wa * 3], uniqueVerts[wa * 3 + 1], uniqueVerts[wa * 3 + 2]);
    b.set(uniqueVerts[wb * 3], uniqueVerts[wb * 3 + 1], uniqueVerts[wb * 3 + 2]);
    c.set(uniqueVerts[wc * 3], uniqueVerts[wc * 3 + 1], uniqueVerts[wc * 3 + 2]);

    ab.subVectors(b, a);
    ac.subVectors(c, a);
    cross.crossVectors(ab, ac);
    if (cross.lengthSq() < 1e-12) {
      degenerateRemoved++;
      continue;
    }

    cross.crossVectors(b, c);
    signedVol6 += a.dot(cross);
    tris.push(wa, wb, wc);
  }

  let windingFlipped = false;
  if (signedVol6 < 0) {
    windingFlipped = true;
    for (let i = 0; i < tris.length; i += 3) {
      const tmp = tris[i + 1];
      tris[i + 1] = tris[i + 2];
      tris[i + 2] = tmp;
    }
  }

  let repaired = new THREE.BufferGeometry();
  repaired.setAttribute('position', new THREE.Float32BufferAttribute(uniqueVerts, 3));
  repaired.setIndex(tris);
  repaired.computeVertexNormals();

  let manifoldRebuilt = false;
  const solid = await geometryToManifold(repaired);
  if (solid) {
    try {
      repaired.dispose();
      repaired = manifoldToGeometry(solid);
      manifoldRebuilt = true;
    } finally {
      solid.delete();
    }
  }

  repaired = dropToBed(centerXY(repaired));
  const weldedVerticesRemoved = Math.max(0, origVertCount - uniqueVerts.length / 3);

  return {
    geometry: repaired,
    weldedVerticesRemoved,
    degenerateRemoved,
    windingFlipped,
    manifoldRebuilt,
  };
}
