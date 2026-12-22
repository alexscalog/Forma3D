import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { unzipSync, strFromU8 } from 'fflate';
import { evaluateCadScript } from '../cad/evaluator';
import { PARAMETRIC_TEMPLATES } from '../cad/templates';
import { analyzeMesh } from '../mesh/analyzer';
import { export3MF, exportBinarySTL, exportOBJ } from '../mesh/exporters';
import { addBasePlinth, dropToBed, planeCutBottom, repairMesh, rotateGeometry90, scaleToDimensions } from '../mesh/operations';
import { loadMeshFromBuffer } from '../mesh/loaders';
import { FILAMENT_MATERIALS } from '../../constants/presets';

const DEFAULT_ANALYSIS_OPTS = {
  bedX: 256,
  bedY: 256,
  bedZ: 256,
  material: FILAMENT_MATERIALS[0],
  infillPercent: 20,
  costPerKgUsd: 20,
  overhangAngleDeg: 45,
};

describe('Forma3D CAD & Print-Ready Engine', () => {
  it('evaluates all 6 built-in parametric templates into watertight solids resting on Z=0', async () => {
    for (const tpl of PARAMETRIC_TEMPLATES) {
      const defaults = Object.fromEntries(tpl.params.map((p) => [p.name, p.defaultValue]));
      const { geometry } = await evaluateCadScript(tpl.code, defaults);
      const metrics = analyzeMesh(geometry, DEFAULT_ANALYSIS_OPTS);

      expect(metrics.triangleCount, `${tpl.id} triangles`).toBeGreaterThan(20);
      expect(metrics.isWatertight, `${tpl.id} watertight`).toBe(true);
      expect(metrics.openEdgeCount, `${tpl.id} open edges`).toBe(0);
      expect(metrics.minZ, `${tpl.id} rests on bed`).toBeCloseTo(0, 2);
      expect(metrics.volumeCm3, `${tpl.id} positive volume`).toBeGreaterThan(0.5);
      expect(metrics.estimatedWeightG, `${tpl.id} estimated weight`).toBeGreaterThan(0.5);

      geometry.dispose();
    }
  });

  it('scales, rotates, slices flat bottom (plane cut), and adds a printable base plinth', async () => {
    const { geometry } = await evaluateCadScript(
      `function build(cad) { return cad.sphere(20, 32); }`,
      {}
    );

    // Scale to exact dimensions
    const scaled = scaleToDimensions(geometry, 40, 40, 50);
    const scaledMetrics = analyzeMesh(scaled, DEFAULT_ANALYSIS_OPTS);
    expect(scaledMetrics.sizeX).toBeCloseTo(40, 1);
    expect(scaledMetrics.sizeY).toBeCloseTo(40, 1);
    expect(scaledMetrics.sizeZ).toBeCloseTo(50, 1);
    expect(scaledMetrics.minZ).toBeCloseTo(0, 2);

    // Plane cut bottom by 10 mm -> height becomes 40 mm and still watertight!
    const cut = await planeCutBottom(scaled, 10);
    const cutMetrics = analyzeMesh(cut, DEFAULT_ANALYSIS_OPTS);
    expect(cutMetrics.sizeZ).toBeCloseTo(40, 1);
    expect(cutMetrics.minZ).toBeCloseTo(0, 2);
    expect(cutMetrics.isWatertight).toBe(true);

    // Add circular base plinth of 4 mm
    const withBase = await addBasePlinth(cut, 'circle', 4, 4);
    const baseMetrics = analyzeMesh(withBase, DEFAULT_ANALYSIS_OPTS);
    expect(baseMetrics.sizeZ).toBeGreaterThan(43);
    expect(baseMetrics.isWatertight).toBe(true);

    // Rotate 90 deg around X
    const rotated = rotateGeometry90(scaled, 'x', 90);
    const rotMetrics = analyzeMesh(rotated, DEFAULT_ANALYSIS_OPTS);
    expect(rotMetrics.sizeY).toBeCloseTo(50, 1);
    expect(rotMetrics.sizeZ).toBeCloseTo(40, 1);

    geometry.dispose();
    scaled.dispose();
    cut.dispose();
    withBase.dispose();
    rotated.dispose();
  });

  it('repairs inverted winding and duplicate vertices on a mesh', async () => {
    const box = new THREE.BoxGeometry(20, 20, 20);
    const nonIndexed = box.toNonIndexed();
    // Flip winding of every triangle to simulate inverted normals
    const pos = nonIndexed.getAttribute('position');
    for (let i = 0; i < pos.count; i += 3) {
      const x1 = pos.getX(i + 1), y1 = pos.getY(i + 1), z1 = pos.getZ(i + 1);
      const x2 = pos.getX(i + 2), y2 = pos.getY(i + 2), z2 = pos.getZ(i + 2);
      pos.setXYZ(i + 1, x2, y2, z2);
      pos.setXYZ(i + 2, x1, y1, z1);
    }

    const report = await repairMesh(nonIndexed);
    expect(report.windingFlipped).toBe(true);
    expect(report.manifoldRebuilt).toBe(true);
    const metrics = analyzeMesh(report.geometry, DEFAULT_ANALYSIS_OPTS);
    expect(metrics.isWatertight).toBe(true);
    expect(metrics.volumeCm3).toBeCloseTo(8, 1); // 2cm * 2cm * 2cm = 8 cm³

    box.dispose();
    nonIndexed.dispose();
    report.geometry.dispose();
  });

  it('exports valid binary STL (round-trips cleanly), spec-compliant 3MF ZIP, and OBJ', async () => {
    const { geometry } = await evaluateCadScript(
      `function build(cad) { return cad.roundedBox(30, 20, 10, 3); }`,
      {}
    );

    // Binary STL export + reload roundtrip
    const stlBytes = exportBinarySTL(geometry);
    expect(stlBytes.byteLength).toBeGreaterThan(84);
    const copy = new Uint8Array(stlBytes.byteLength);
    copy.set(stlBytes);
    const loaded = await loadMeshFromBuffer(copy.buffer, 'pieza.stl');
    const reloadedMetrics = analyzeMesh(loaded.geometry, DEFAULT_ANALYSIS_OPTS);
    expect(reloadedMetrics.sizeX).toBeCloseTo(30, 1);
    expect(reloadedMetrics.sizeY).toBeCloseTo(20, 1);
    expect(reloadedMetrics.sizeZ).toBeCloseTo(10, 1);
    expect(reloadedMetrics.isWatertight).toBe(true);

    // 3MF ZIP structure & XML validation
    const threemfBytes = export3MF(geometry, 'Caja Prueba');
    const entries = unzipSync(threemfBytes);
    expect(entries['[Content_Types].xml']).toBeDefined();
    expect(entries['_rels/.rels']).toBeDefined();
    expect(entries['3D/3dmodel.model']).toBeDefined();
    const modelXml = strFromU8(entries['3D/3dmodel.model']);
    expect(modelXml).toContain('unit="millimeter"');
    expect(modelXml).toContain('Caja Prueba');
    expect(modelXml).toContain('<vertices>');
    expect(modelXml).toContain('<triangles>');

    // OBJ export
    const objBytes = exportOBJ(geometry, 'Caja_Prueba');
    const objText = strFromU8(objBytes);
    expect(objText).toContain('v ');
    expect(objText).toContain('f ');

    // Drop to bed check
    const shifted = geometry.clone();
    shifted.translate(0, 0, 15);
    const dropped = dropToBed(shifted);
    dropped.computeBoundingBox();
    expect(dropped.boundingBox!.min.z).toBeCloseTo(0, 3);

    geometry.dispose();
    loaded.geometry.dispose();
    shifted.dispose();
    dropped.dispose();
  });
});
