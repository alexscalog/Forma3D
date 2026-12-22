import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { centerXY, dropToBed } from './operations';

export interface LoadedMeshResult {
  geometry: THREE.BufferGeometry;
  autoScaledFromMeters: boolean;
  convertedFromYUp: boolean;
}

function collectMeshesFromObject(root: THREE.Object3D): THREE.BufferGeometry {
  root.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];

  root.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      if (!mesh.geometry) return;
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      g.applyMatrix4(mesh.matrixWorld);
      for (const key of Object.keys(g.attributes)) {
        if (key !== 'position') g.deleteAttribute(key);
      }
      parts.push(g);
    }
  });

  if (parts.length === 0) {
    throw new Error('No se encontraron mallas 3D válidas dentro del archivo.');
  }

  const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
  if (parts.length > 1) {
    parts.forEach((p) => p.dispose());
  }
  if (!merged) {
    throw new Error('No se pudieron combinar las sub-mallas del modelo.');
  }
  merged.computeVertexNormals();
  return merged;
}

/**
 * Normalizes a loaded 3D mesh into Forma3D's print coordinate system (Z-up, millimeters, resting at Z=0).
 */
function normalizeLoadedGeometry(
  geometry: THREE.BufferGeometry,
  isYUpSource: boolean
): LoadedMeshResult {
  let g = geometry;
  let convertedFromYUp = false;
  let autoScaledFromMeters = false;

  if (isYUpSource) {
    g.rotateX(Math.PI / 2);
    convertedFromYUp = true;
  }

  g.computeBoundingBox();
  const box = g.boundingBox!;
  const maxDim = Math.max(
    box.max.x - box.min.x,
    box.max.y - box.min.y,
    box.max.z - box.min.z
  );

  // Many AI generators (GLB/OBJ) output normalized unit meshes (~1–2 units) or meters (< 4).
  // Scale automatically to a practical 80 mm figurine size so it's immediately visible & printable.
  if (maxDim > 0 && maxDim < 4) {
    const scaleFactor = 80 / maxDim;
    g.scale(scaleFactor, scaleFactor, scaleFactor);
    autoScaledFromMeters = true;
  }

  g.computeVertexNormals();
  g = dropToBed(centerXY(g));

  return {
    geometry: g,
    autoScaledFromMeters,
    convertedFromYUp,
  };
}

/**
 * Loads an STL, OBJ, or GLB/GLTF binary buffer into a normalized Z-up millimeter BufferGeometry.
 */
export async function loadMeshFromBuffer(
  buffer: ArrayBuffer,
  filename: string
): Promise<LoadedMeshResult> {
  const ext = filename.toLowerCase().split('.').pop() ?? '';

  if (ext === 'stl') {
    const loader = new STLLoader();
    const geometry = loader.parse(buffer);
    return normalizeLoadedGeometry(geometry, false);
  }

  if (ext === 'obj') {
    const text = new TextDecoder('utf-8').decode(buffer);
    const loader = new OBJLoader();
    const obj = loader.parse(text);
    const geometry = collectMeshesFromObject(obj);
    return normalizeLoadedGeometry(geometry, true);
  }

  if (ext === 'glb' || ext === 'gltf') {
    const loader = new GLTFLoader();
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      loader.parse(buffer, '', resolve, reject);
    });
    const geometry = collectMeshesFromObject(gltf.scene);
    return normalizeLoadedGeometry(geometry, true);
  }

  throw new Error(`Formato .${ext || '?'} no soportado. Usá .stl, .obj, .glb o .gltf.`);
}

export function loadSTLFromBase64(base64: string): THREE.BufferGeometry {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const loader = new STLLoader();
  const geom = loader.parse(bytes.buffer);
  geom.computeVertexNormals();
  return dropToBed(centerXY(geom));
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
