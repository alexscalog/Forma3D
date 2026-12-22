import * as THREE from 'three';
import Module from 'manifold-3d';
import type { ManifoldToplevel, Manifold, CrossSection, Vec2, Vec3 } from 'manifold-3d';

let wasmPromise: Promise<ManifoldToplevel> | null = null;

/**
 * Lazily initializes the manifold-3d WASM kernel.
 * Works across Vite dev server, Electron packaged file:// builds, and Node/Vitest.
 */
export async function getManifoldWasm(): Promise<ManifoldToplevel> {
  if (!wasmPromise) {
    wasmPromise = (async () => {
      const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
      const mod = await Module(
        isBrowser
          ? {
              locateFile: () => './manifold.wasm',
            }
          : undefined
      );
      mod.setup();
      return mod;
    })();
  }
  return wasmPromise;
}

/**
 * Converts a Manifold solid into an indexed Z-up millimeter Three.js BufferGeometry.
 */
export function manifoldToGeometry(manifold: Manifold): THREE.BufferGeometry {
  const mesh = manifold.getMesh();
  const numVert = mesh.numVert;
  const numProp = mesh.numProp;
  const positions = new Float32Array(numVert * 3);

  for (let i = 0; i < numVert; i++) {
    positions[i * 3] = mesh.vertProperties[i * numProp];
    positions[i * 3 + 1] = mesh.vertProperties[i * numProp + 1];
    positions[i * 3 + 2] = mesh.vertProperties[i * numProp + 2];
  }

  const indices = new Uint32Array(mesh.triVerts);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Attempts to convert an arbitrary Three.js BufferGeometry into a watertight Manifold solid.
 * Returns null if the mesh has open boundaries or non-manifold topology that Manifold cannot merge.
 */
export async function geometryToManifold(geometry: THREE.BufferGeometry): Promise<Manifold | null> {
  const wasm = await getManifoldWasm();
  const pos = geometry.getAttribute('position');
  if (!pos || pos.count < 3) return null;

  // Weld vertices at 1e-4 mm precision
  const quantScale = 10000;
  const map = new Map<string, number>();
  const coords: number[] = [];
  const tris: number[] = [];

  const getIdx = (x: number, y: number, z: number): number => {
    const key = `${Math.round(x * quantScale)},${Math.round(y * quantScale)},${Math.round(z * quantScale)}`;
    const found = map.get(key);
    if (found !== undefined) return found;
    const idx = coords.length / 3;
    map.set(key, idx);
    coords.push(x, y, z);
    return idx;
  };

  const index = geometry.index;
  const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3;
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
    const a = getIdx(pos.getX(i0), pos.getY(i0), pos.getZ(i0));
    const b = getIdx(pos.getX(i1), pos.getY(i1), pos.getZ(i1));
    const c = getIdx(pos.getX(i2), pos.getY(i2), pos.getZ(i2));
    if (a !== b && b !== c && c !== a) {
      tris.push(a, b, c);
    }
  }

  if (tris.length < 12) return null;

  try {
    const mesh = new wasm.Mesh({
      numProp: 3,
      vertProperties: new Float32Array(coords),
      triVerts: new Uint32Array(tris),
    });
    mesh.merge();
    const solid = wasm.Manifold.ofMesh(mesh);
    if (solid.numTri() === 0 || solid.status() !== 'NoError') {
      solid.delete();
      return null;
    }
    return solid;
  } catch {
    return null;
  }
}

export interface CadDsl {
  Manifold: ManifoldToplevel['Manifold'];
  CrossSection: ManifoldToplevel['CrossSection'];
  box: (w: number, d: number, h: number, centerXY?: boolean) => Manifold;
  roundedBox: (w: number, d: number, h: number, radius?: number, segments?: number) => Manifold;
  cylinder: (radius: number, height: number, segments?: number, topRadius?: number) => Manifold;
  cone: (bottomRadius: number, topRadius: number, height: number, segments?: number) => Manifold;
  sphere: (radius: number, segments?: number) => Manifold;
  tube: (outerRadius: number, innerRadius: number, height: number, segments?: number) => Manifold;
  slot: (length: number, width: number, height: number, segments?: number) => Manifold;
  boltHole: (
    diameter: number,
    depth: number,
    countersinkDia?: number,
    countersinkDepth?: number
  ) => Manifold;
  polygonExtrude: (
    points: Vec2[],
    height: number,
    twistDeg?: number,
    scaleTop?: Vec2
  ) => Manifold;
  revolve: (points: Vec2[], segments?: number, angleDeg?: number) => Manifold;
  union: (...shapes: (Manifold | Manifold[])[]) => Manifold;
  subtract: (base: Manifold, ...cutters: (Manifold | Manifold[])[]) => Manifold;
  intersect: (...shapes: (Manifold | Manifold[])[]) => Manifold;
  hull: (...shapes: (Manifold | Manifold[])[]) => Manifold;
  translate: (shape: Manifold, x: number, y: number, z: number) => Manifold;
  rotate: (shape: Manifold, rxDeg: number, ryDeg: number, rzDeg: number) => Manifold;
  scale: (shape: Manifold, sx: number, sy?: number, sz?: number) => Manifold;
  mirror: (shape: Manifold, nx: number, ny: number, nz: number) => Manifold;
  linearArray: (shape: Manifold, count: number, dx: number, dy: number, dz: number) => Manifold;
  polarArray: (shape: Manifold, count: number, radius: number, startAngleDeg?: number) => Manifold;
  placeOnBed: (shape: Manifold) => Manifold;
}

/**
 * Creates a tracked Forma3D CAD DSL instance.
 * Every allocated Manifold/CrossSection is tracked so the evaluator can cleanly free WASM memory.
 */
export function createCadDsl(wasm: ManifoldToplevel): {
  cad: CadDsl;
  cleanup: (keep?: Manifold) => void;
} {
  const trackedManifolds = new Set<Manifold>();
  const trackedCross = new Set<CrossSection>();

  const trackM = (m: Manifold): Manifold => {
    trackedManifolds.add(m);
    return m;
  };
  const trackC = (c: CrossSection): CrossSection => {
    trackedCross.add(c);
    return c;
  };

  const flattenShapes = (items: (Manifold | Manifold[])[]): Manifold[] => {
    const out: Manifold[] = [];
    for (const item of items) {
      if (Array.isArray(item)) out.push(...item);
      else if (item) out.push(item);
    }
    return out;
  };

  const box = (w: number, d: number, h: number, centerXY = true): Manifold => {
    const safeW = Math.max(0.1, w);
    const safeD = Math.max(0.1, d);
    const safeH = Math.max(0.1, h);
    const c = trackM(wasm.Manifold.cube([safeW, safeD, safeH], true));
    return centerXY
      ? trackM(c.translate([0, 0, safeH / 2]))
      : trackM(c.translate([safeW / 2, safeD / 2, safeH / 2]));
  };

  const roundedBox = (w: number, d: number, h: number, radius = 3, segments = 24): Manifold => {
    const safeW = Math.max(0.4, w);
    const safeD = Math.max(0.4, d);
    const safeH = Math.max(0.1, h);
    const r = Math.min(Math.max(0, radius), safeW / 2 - 0.05, safeD / 2 - 0.05);
    if (r < 0.05) {
      return box(safeW, safeD, safeH, true);
    }
    const innerW = Math.max(0.05, safeW - 2 * r);
    const innerD = Math.max(0.05, safeD - 2 * r);
    const corners: CrossSection[] = [
      trackC(wasm.CrossSection.circle(r, segments).translate([-innerW / 2, -innerD / 2])),
      trackC(wasm.CrossSection.circle(r, segments).translate([innerW / 2, -innerD / 2])),
      trackC(wasm.CrossSection.circle(r, segments).translate([innerW / 2, innerD / 2])),
      trackC(wasm.CrossSection.circle(r, segments).translate([-innerW / 2, innerD / 2])),
    ];
    const profile = trackC(wasm.CrossSection.hull(corners));
    return trackM(profile.extrude(safeH));
  };

  const cylinder = (radius: number, height: number, segments = 48, topRadius?: number): Manifold => {
    const rLow = Math.max(0.05, radius);
    const rHigh = topRadius !== undefined ? Math.max(0, topRadius) : rLow;
    const safeH = Math.max(0.1, height);
    return trackM(wasm.Manifold.cylinder(safeH, rLow, rHigh, Math.max(8, Math.round(segments)), false));
  };

  const cone = (bottomRadius: number, topRadius: number, height: number, segments = 48): Manifold =>
    cylinder(bottomRadius, height, segments, topRadius);

  const sphere = (radius: number, segments = 36): Manifold =>
    trackM(wasm.Manifold.sphere(Math.max(0.1, radius), Math.max(12, Math.round(segments))));

  const tube = (outerRadius: number, innerRadius: number, height: number, segments = 48): Manifold => {
    const outer = cylinder(outerRadius, height, segments);
    const safeInner = Math.min(Math.max(0.05, innerRadius), outerRadius - 0.1);
    const inner = trackM(cylinder(safeInner, height + 2, segments).translate([0, 0, -1]));
    return trackM(wasm.Manifold.difference(outer, inner));
  };

  const slot = (length: number, width: number, height: number, segments = 24): Manifold => {
    const r = Math.max(0.1, width / 2);
    const span = Math.max(0.05, length - width);
    const c1 = trackC(wasm.CrossSection.circle(r, segments).translate([-span / 2, 0]));
    const c2 = trackC(wasm.CrossSection.circle(r, segments).translate([span / 2, 0]));
    const prof = trackC(wasm.CrossSection.hull([c1, c2]));
    return trackM(prof.extrude(Math.max(0.1, height)));
  };

  const boltHole = (
    diameter: number,
    depth: number,
    countersinkDia = 0,
    countersinkDepth = 0
  ): Manifold => {
    const shaft = cylinder(diameter / 2, depth + 0.4, 32);
    if (countersinkDia > diameter && countersinkDepth > 0) {
      const cs = trackM(
        cone(diameter / 2, countersinkDia / 2, countersinkDepth + 0.2, 32).translate([
          0,
          0,
          depth - countersinkDepth,
        ])
      );
      return trackM(wasm.Manifold.union(shaft, cs));
    }
    return shaft;
  };

  const polygonExtrude = (
    points: Vec2[],
    height: number,
    twistDeg = 0,
    scaleTop: Vec2 = [1, 1]
  ): Manifold => {
    const cs = trackC(wasm.CrossSection.ofPolygons([points]));
    const divisions = twistDeg !== 0 ? Math.max(8, Math.ceil(Math.abs(twistDeg) / 5)) : 0;
    return trackM(cs.extrude(Math.max(0.1, height), divisions, twistDeg, scaleTop));
  };

  const revolve = (points: Vec2[], segments = 48, angleDeg = 360): Manifold => {
    const cs = trackC(wasm.CrossSection.ofPolygons([points]));
    return trackM(cs.revolve(Math.max(8, Math.round(segments)), angleDeg));
  };

  const union = (...shapes: (Manifold | Manifold[])[]): Manifold => {
    const list = flattenShapes(shapes);
    if (list.length === 0) throw new Error('union() requiere al menos una figura.');
    if (list.length === 1) return list[0];
    return trackM(wasm.Manifold.union(list));
  };

  const subtract = (base: Manifold, ...cutters: (Manifold | Manifold[])[]): Manifold => {
    const list = flattenShapes(cutters);
    if (list.length === 0) return base;
    return trackM(wasm.Manifold.difference([base, ...list]));
  };

  const intersect = (...shapes: (Manifold | Manifold[])[]): Manifold => {
    const list = flattenShapes(shapes);
    if (list.length === 0) throw new Error('intersect() requiere al menos una figura.');
    if (list.length === 1) return list[0];
    return trackM(wasm.Manifold.intersection(list));
  };

  const hull = (...shapes: (Manifold | Manifold[])[]): Manifold => {
    const list = flattenShapes(shapes);
    if (list.length === 0) throw new Error('hull() requiere al menos una figura.');
    return trackM(wasm.Manifold.hull(list));
  };

  const translate = (shape: Manifold, x: number, y: number, z: number): Manifold =>
    trackM(shape.translate([x, y, z]));

  const rotate = (shape: Manifold, rxDeg: number, ryDeg: number, rzDeg: number): Manifold =>
    trackM(shape.rotate([rxDeg, ryDeg, rzDeg]));

  const scale = (shape: Manifold, sx: number, sy?: number, sz?: number): Manifold => {
    const v: Vec3 = [sx, sy ?? sx, sz ?? sx];
    return trackM(shape.scale(v));
  };

  const mirror = (shape: Manifold, nx: number, ny: number, nz: number): Manifold =>
    trackM(shape.mirror([nx, ny, nz]));

  const linearArray = (
    shape: Manifold,
    count: number,
    dx: number,
    dy: number,
    dz: number
  ): Manifold => {
    const n = Math.max(1, Math.round(count));
    const parts: Manifold[] = [];
    for (let i = 0; i < n; i++) {
      parts.push(translate(shape, i * dx, i * dy, i * dz));
    }
    return union(parts);
  };

  const polarArray = (
    shape: Manifold,
    count: number,
    radius: number,
    startAngleDeg = 0
  ): Manifold => {
    const n = Math.max(1, Math.round(count));
    const parts: Manifold[] = [];
    for (let i = 0; i < n; i++) {
      const deg = startAngleDeg + (360 / n) * i;
      const rad = (deg * Math.PI) / 180;
      const rotated = rotate(shape, 0, 0, deg);
      parts.push(translate(rotated, Math.cos(rad) * radius, Math.sin(rad) * radius, 0));
    }
    return union(parts);
  };

  const placeOnBed = (shape: Manifold): Manifold => {
    const bb = shape.boundingBox();
    const cx = (bb.min[0] + bb.max[0]) / 2;
    const cy = (bb.min[1] + bb.max[1]) / 2;
    return translate(shape, -cx, -cy, -bb.min[2]);
  };

  const cleanup = (keep?: Manifold) => {
    for (const c of trackedCross) {
      try {
        c.delete();
      } catch {
        // already freed
      }
    }
    trackedCross.clear();

    for (const m of trackedManifolds) {
      if (m === keep) continue;
      try {
        m.delete();
      } catch {
        // already freed
      }
    }
    trackedManifolds.clear();
  };

  return {
    cad: {
      Manifold: wasm.Manifold,
      CrossSection: wasm.CrossSection,
      box,
      roundedBox,
      cylinder,
      cone,
      sphere,
      tube,
      slot,
      boltHole,
      polygonExtrude,
      revolve,
      union,
      subtract,
      intersect,
      hull,
      translate,
      rotate,
      scale,
      mirror,
      linearArray,
      polarArray,
      placeOnBed,
    },
    cleanup,
  };
}
