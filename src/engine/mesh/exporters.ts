import * as THREE from 'three';
import { zipSync, strToU8 } from 'fflate';

/**
 * Exports a Three.js BufferGeometry (assumed Z-up, units in millimeters)
 * to a compact binary STL buffer ready for any 3D printing slicer.
 */
export function exportBinarySTL(geometry: THREE.BufferGeometry): Uint8Array {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = nonIndexed.getAttribute('position');
  if (!pos || pos.count < 3) {
    throw new Error('La geometría no contiene triángulos válidos para exportar.');
  }

  const triangleCount = Math.floor(pos.count / 3);
  const bufferLength = 84 + triangleCount * 50;
  const arrayBuffer = new ArrayBuffer(bufferLength);
  const view = new DataView(arrayBuffer);

  // 80-byte ASCII header
  const header = 'Forma3D Binary STL - Units: millimeters (Z-Up)';
  for (let i = 0; i < 80; i++) {
    view.setUint8(i, i < header.length ? header.charCodeAt(i) : 0x20);
  }

  view.setUint32(80, triangleCount, true);

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const cb = new THREE.Vector3();
  const ab = new THREE.Vector3();

  let offset = 84;
  for (let i = 0; i < triangleCount; i++) {
    const i3 = i * 3;
    a.fromBufferAttribute(pos, i3);
    b.fromBufferAttribute(pos, i3 + 1);
    c.fromBufferAttribute(pos, i3 + 2);

    cb.subVectors(c, b);
    ab.subVectors(a, b);
    cb.cross(ab).normalize();
    if (!Number.isFinite(cb.x) || !Number.isFinite(cb.y) || !Number.isFinite(cb.z)) {
      cb.set(0, 0, 1);
    }

    // Normal
    view.setFloat32(offset, cb.x, true); offset += 4;
    view.setFloat32(offset, cb.y, true); offset += 4;
    view.setFloat32(offset, cb.z, true); offset += 4;

    // Vertex 1
    view.setFloat32(offset, a.x, true); offset += 4;
    view.setFloat32(offset, a.y, true); offset += 4;
    view.setFloat32(offset, a.z, true); offset += 4;

    // Vertex 2
    view.setFloat32(offset, b.x, true); offset += 4;
    view.setFloat32(offset, b.y, true); offset += 4;
    view.setFloat32(offset, b.z, true); offset += 4;

    // Vertex 3
    view.setFloat32(offset, c.x, true); offset += 4;
    view.setFloat32(offset, c.y, true); offset += 4;
    view.setFloat32(offset, c.z, true); offset += 4;

    // Attribute byte count
    view.setUint16(offset, 0, true); offset += 2;
  }

  if (geometry.index) {
    nonIndexed.dispose();
  }

  return new Uint8Array(arrayBuffer);
}

/**
 * Exports a Three.js BufferGeometry (Z-up, millimeters) to a valid 3MF archive
 * following the 3MF Core Specification v1.2.3 (compatible with Bambu Studio,
 * OrcaSlicer, PrusaSlicer, and UltiMaker Cura).
 */
export function export3MF(geometry: THREE.BufferGeometry, modelName = 'Forma3D_Model'): Uint8Array {
  const pos = geometry.getAttribute('position');
  if (!pos || pos.count < 3) {
    throw new Error('La geometría no contiene triángulos válidos para exportar a 3MF.');
  }

  // Deduplicate vertices with 1e-4 mm precision for compact & clean 3MF meshes
  const quantScale = 10000;
  const vertexMap = new Map<string, number>();
  const uniqueVertices: [number, number, number][] = [];
  const triangles: [number, number, number][] = [];

  const getVertexIndex = (x: number, y: number, z: number): number => {
    const key = `${Math.round(x * quantScale)},${Math.round(y * quantScale)},${Math.round(z * quantScale)}`;
    const existing = vertexMap.get(key);
    if (existing !== undefined) return existing;
    const idx = uniqueVertices.length;
    vertexMap.set(key, idx);
    uniqueVertices.push([x, y, z]);
    return idx;
  };

  const index = geometry.index;
  const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);

  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3;
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

    const v0 = getVertexIndex(pos.getX(i0), pos.getY(i0), pos.getZ(i0));
    const v1 = getVertexIndex(pos.getX(i1), pos.getY(i1), pos.getZ(i1));
    const v2 = getVertexIndex(pos.getX(i2), pos.getY(i2), pos.getZ(i2));

    if (v0 !== v1 && v1 !== v2 && v2 !== v0) {
      triangles.push([v0, v1, v2]);
    }
  }

  const escapeXml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const safeName = escapeXml(modelName.slice(0, 100));
  const vertexLines = new Array<string>(uniqueVertices.length);
  for (let i = 0; i < uniqueVertices.length; i++) {
    const [x, y, z] = uniqueVertices[i];
    vertexLines[i] = `          <vertex x="${x.toFixed(4)}" y="${y.toFixed(4)}" z="${z.toFixed(4)}" />`;
  }

  const triLines = new Array<string>(triangles.length);
  for (let i = 0; i < triangles.length; i++) {
    const [v1, v2, v3] = triangles[i];
    triLines[i] = `          <triangle v1="${v1}" v2="${v2}" v3="${v3}" />`;
  }

  const nowIso = new Date().toISOString();
  const modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="es-AR" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <metadata name="Title">${safeName}</metadata>
  <metadata name="Application">Forma3D Studio</metadata>
  <metadata name="CreationDate">${nowIso}</metadata>
  <resources>
    <object id="1" name="${safeName}" type="model">
      <mesh>
        <vertices>
${vertexLines.join('\n')}
        </vertices>
        <triangles>
${triLines.join('\n')}
        </triangles>
      </mesh>
    </object>
  </resources>
  <build>
    <item objectid="1" />
  </build>
</model>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />
</Relationships>`;

  return zipSync(
    {
      '[Content_Types].xml': strToU8(contentTypesXml),
      '_rels/.rels': strToU8(relsXml),
      '3D/3dmodel.model': strToU8(modelXml),
    },
    { level: 6 }
  );
}

/**
 * Exports a Three.js BufferGeometry (Z-up, millimeters) to Wavefront OBJ.
 */
export function exportOBJ(geometry: THREE.BufferGeometry, modelName = 'Forma3D_Model'): Uint8Array {
  const pos = geometry.getAttribute('position');
  if (!pos || pos.count < 3) {
    throw new Error('La geometría no contiene triángulos válidos para exportar a OBJ.');
  }

  const lines: string[] = [
    '# Exportado por Forma3D Studio (Unidades: milímetros, Z-Up)',
    `o ${modelName.replace(/\s+/g, '_')}`,
  ];

  const index = geometry.index;
  for (let i = 0; i < pos.count; i++) {
    lines.push(`v ${pos.getX(i).toFixed(4)} ${pos.getY(i).toFixed(4)} ${pos.getZ(i).toFixed(4)}`);
  }

  const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
  for (let t = 0; t < triCount; t++) {
    const a = (index ? index.getX(t * 3) : t * 3) + 1;
    const b = (index ? index.getX(t * 3 + 1) : t * 3 + 1) + 1;
    const c = (index ? index.getX(t * 3 + 2) : t * 3 + 2) + 1;
    lines.push(`f ${a} ${b} ${c}`);
  }

  return strToU8(lines.join('\n') + '\n');
}
