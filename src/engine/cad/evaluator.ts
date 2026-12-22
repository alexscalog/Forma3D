import * as THREE from 'three';
import type { Manifold } from 'manifold-3d';
import { createCadDsl, getManifoldWasm, manifoldToGeometry } from './manifoldKernel';

export interface CadEvaluationResult {
  geometry: THREE.BufferGeometry;
  elapsedMs: number;
}

/**
 * Evaluates a Forma3D parametric CAD script in milliseconds using the local manifold-3d WASM kernel.
 * The script receives `(cad, params, Math)` and must return a `Manifold` solid.
 */
export async function evaluateCadScript(
  code: string,
  params: Record<string, number>
): Promise<CadEvaluationResult> {
  const start = performance.now();
  const wasm = await getManifoldWasm();
  const { cad, cleanup } = createCadDsl(wasm);

  let resultManifold: Manifold | undefined;
  try {
    // Support either a raw script body returning a Manifold OR defining `function build(cad, params)`
    const wrappedSource = `
      "use strict";
      const {
        box, roundedBox, cylinder, cone, sphere, tube, slot, boltHole,
        polygonExtrude, revolve, union, subtract, intersect, hull,
        translate, rotate, scale, mirror, linearArray, polarArray, placeOnBed,
        Manifold, CrossSection
      } = cad;
      ${code}
      if (typeof build === 'function') {
        return build(cad, params);
      }
    `;

    const fn = new Function('cad', 'params', wrappedSource) as (
      cadArg: typeof cad,
      paramsArg: Record<string, number>
    ) => unknown;

    const raw = fn(cad, { ...params });

    if (!raw || typeof (raw as Manifold).getMesh !== 'function') {
      throw new Error(
        'El script paramétrico debe retornar un sólido 3D válido (ej. `return roundedBox(...)` o definir `function build(cad, params)`).'
      );
    }

    const solid = raw as Manifold;
    if (solid.numTri() === 0) {
      throw new Error('El sólido generado quedó vacío (0 triángulos). Revisá las operaciones booleanas o parámetros.');
    }

    // Center on XY and drop onto print bed Z = 0 automatically
    resultManifold = cad.placeOnBed(solid);
    const geometry = manifoldToGeometry(resultManifold);
    const elapsedMs = performance.now() - start;

    return { geometry, elapsedMs };
  } finally {
    cleanup();
    if (resultManifold) {
      try {
        resultManifold.delete();
      } catch {
        // already freed in cleanup
      }
    }
  }
}
