import type { ParametricTemplate } from '../../types';

export const PARAMETRIC_TEMPLATES: ParametricTemplate[] = [
  {
    id: 'enclosure-box',
    name: 'Caja con Tapa a Presión',
    category: 'Carcasas',
    description: 'Caja rectangular con esquinas redondeadas y tapa encastrable con holgura calibrada para impresión 3D.',
    params: [
      { name: 'width', label: 'Ancho (X)', min: 30, max: 180, step: 1, defaultValue: 80, unit: 'mm' },
      { name: 'depth', label: 'Profundidad (Y)', min: 30, max: 180, step: 1, defaultValue: 55, unit: 'mm' },
      { name: 'height', label: 'Altura caja (Z)', min: 15, max: 120, step: 1, defaultValue: 32, unit: 'mm' },
      { name: 'wall', label: 'Espesor pared', min: 1.6, max: 6, step: 0.2, defaultValue: 2.4, unit: 'mm' },
      { name: 'radius', label: 'Radio esquinas', min: 0, max: 15, step: 0.5, defaultValue: 5, unit: 'mm' },
      { name: 'clearance', label: 'Holgura tapa', min: 0.1, max: 0.8, step: 0.05, defaultValue: 0.25, unit: 'mm' },
    ],
    code: `function build(cad, p) {
  const { width, depth, height, wall, radius, clearance } = p;
  const innerW = Math.max(8, width - wall * 2);
  const innerD = Math.max(8, depth - wall * 2);
  const innerR = Math.max(0.5, radius - wall);

  // Cuerpo de la caja
  const outer = cad.roundedBox(width, depth, height, radius);
  const cavity = cad.translate(
    cad.roundedBox(innerW, innerD, height, innerR),
    0, 0, wall
  );
  const baseBox = cad.subtract(outer, cavity);

  // Tapa a presión colocada al lado en la cama
  const lidTop = cad.roundedBox(width, depth, wall, radius);
  const lipW = Math.max(6, innerW - clearance * 2);
  const lipD = Math.max(6, innerD - clearance * 2);
  const lipR = Math.max(0.5, innerR - clearance);
  const lipHeight = 3.2;
  const lipOuter = cad.translate(
    cad.roundedBox(lipW, lipD, lipHeight, lipR),
    0, 0, wall
  );
  const lipHole = cad.translate(
    cad.roundedBox(Math.max(4, lipW - wall * 1.6), Math.max(4, lipD - wall * 1.6), lipHeight + 2, Math.max(0.5, lipR - wall)),
    0, 0, wall - 0.5
  );
  const lid = cad.translate(
    cad.union(lidTop, cad.subtract(lipOuter, lipHole)),
    width + 10, 0, 0
  );

  return cad.union(baseBox, lid);
}`,
  },
  {
    id: 'l-bracket',
    name: 'Soporte en L Reforzado',
    category: 'Mecánica',
    description: 'Escuadra estructural con nervios laterales de refuerzo y perforaciones avellanadas para tornillos.',
    params: [
      { name: 'width', label: 'Ancho', min: 20, max: 120, step: 1, defaultValue: 40, unit: 'mm' },
      { name: 'legA', label: 'Brazo horizontal', min: 25, max: 140, step: 1, defaultValue: 55, unit: 'mm' },
      { name: 'legB', label: 'Brazo vertical', min: 25, max: 140, step: 1, defaultValue: 55, unit: 'mm' },
      { name: 'thickness', label: 'Espesor', min: 3, max: 12, step: 0.5, defaultValue: 5, unit: 'mm' },
      { name: 'holeDia', label: 'Diámetro tornillo', min: 3, max: 10, step: 0.2, defaultValue: 4.4, unit: 'mm' },
      { name: 'ribThickness', label: 'Espesor nervios', min: 2, max: 8, step: 0.5, defaultValue: 3.5, unit: 'mm' },
    ],
    code: `function build(cad, p) {
  const { width, legA, legB, thickness, holeDia, ribThickness } = p;

  // Brazo base (en plano XY) y brazo vertical (en plano XZ)
  const baseLeg = cad.translate(cad.box(legA, width, thickness, false), 0, -width / 2, 0);
  const vertLeg = cad.translate(cad.box(thickness, width, legB, false), 0, -width / 2, 0);

  // Nervios triangulares laterales
  const ribSpanA = Math.max(10, legA - thickness - 4);
  const ribSpanB = Math.max(10, legB - thickness - 4);
  const ribProfile = cad.polygonExtrude(
    [
      [thickness, thickness],
      [thickness + ribSpanA, thickness],
      [thickness, thickness + ribSpanB],
    ],
    ribThickness
  );
  const rib = cad.rotate(ribProfile, 90, 0, 0);
  const ribLeft = cad.translate(rib, 0, -width / 2 + ribThickness, 0);
  const ribRight = cad.translate(rib, 0, width / 2, 0);

  let bracket = cad.union(baseLeg, vertLeg, ribLeft, ribRight);

  // Agujeros avellanados (2 en cada brazo)
  const holeOffsetY = Math.min(width * 0.26, (width - ribThickness * 2 - holeDia * 2) / 2);
  const ys = holeOffsetY > 4 ? [-holeOffsetY, holeOffsetY] : [0];

  const baseX = thickness + (legA - thickness) * 0.62;
  const vertZ = thickness + (legB - thickness) * 0.62;

  const holes = [];
  for (const y of ys) {
    const hBase = cad.translate(
      cad.boltHole(holeDia, thickness + 1, holeDia * 1.75, Math.min(2.5, thickness * 0.45)),
      baseX, y, -0.5
    );
    const hVert = cad.translate(
      cad.rotate(
        cad.boltHole(holeDia, thickness + 1, holeDia * 1.75, Math.min(2.5, thickness * 0.45)),
        0, 90, 0
      ),
      -0.5, y, vertZ
    );
    holes.push(hBase, hVert);
  }

  return cad.subtract(bracket, holes);
}`,
  },
  {
    id: 'phone-stand',
    name: 'Soporte de Celular Ergonómico',
    category: 'Escritorio',
    description: 'Base estable con ángulo ajustable, labio frontal antideslizante y canal pasacables inferior.',
    params: [
      { name: 'width', label: 'Ancho soporte', min: 50, max: 110, step: 1, defaultValue: 74, unit: 'mm' },
      { name: 'backHeight', label: 'Altura respaldo', min: 65, max: 140, step: 1, defaultValue: 96, unit: 'mm' },
      { name: 'baseDepth', label: 'Profundidad base', min: 55, max: 120, step: 1, defaultValue: 82, unit: 'mm' },
      { name: 'thickness', label: 'Espesor', min: 3, max: 8, step: 0.5, defaultValue: 5, unit: 'mm' },
      { name: 'phoneGap', label: 'Espacio teléfono', min: 10, max: 22, step: 0.5, defaultValue: 14, unit: 'mm' },
      { name: 'cableSlot', label: 'Ranura cable', min: 10, max: 30, step: 1, defaultValue: 18, unit: 'mm' },
    ],
    code: `function build(cad, p) {
  const { width, backHeight, baseDepth, thickness, phoneGap, cableSlot } = p;

  // Perfil lateral extruido (sin voladizos extremos, imprimible de costado o vertical)
  const lipH = 14;
  const backTiltX = backHeight * 0.34;
  const trayX = phoneGap + thickness;

  const profile = [
    [0, 0],
    [baseDepth, 0],
    [baseDepth, thickness],
    [trayX + thickness, thickness],
    [trayX + thickness + backTiltX, backHeight],
    [trayX + backTiltX, backHeight],
    [trayX, thickness + 2],
    [thickness, thickness + 2],
    [thickness, lipH],
    [0, lipH],
  ];

  // Extruimos en Z y rotamos para que quede erguido sobre la cama
  const extruded = cad.polygonExtrude(profile, width);
  let stand = cad.rotate(extruded, 90, 0, 0);
  stand = cad.placeOnBed(stand);

  // Recorte central para cable de carga
  const cutout = cad.translate(
    cad.box(phoneGap + thickness * 4, cableSlot, backHeight * 0.55, true),
    -baseDepth * 0.28, 0, thickness + 2
  );

  return cad.subtract(stand, cutout);
}`,
  },
  {
    id: 'desk-organizer',
    name: 'Organizador Modular',
    category: 'Hogar',
    description: 'Bandeja organizadora con grilla configurable de compartimentos y bordes suaves.',
    params: [
      { name: 'width', label: 'Ancho total (X)', min: 50, max: 220, step: 2, defaultValue: 120, unit: 'mm' },
      { name: 'depth', label: 'Profundidad (Y)', min: 40, max: 180, step: 2, defaultValue: 84, unit: 'mm' },
      { name: 'height', label: 'Altura (Z)', min: 15, max: 100, step: 1, defaultValue: 36, unit: 'mm' },
      { name: 'cols', label: 'Columnas', min: 1, max: 5, step: 1, defaultValue: 3, unit: '' },
      { name: 'rows', label: 'Filas', min: 1, max: 4, step: 1, defaultValue: 2, unit: '' },
      { name: 'wall', label: 'Espesor paredes', min: 1.6, max: 5, step: 0.2, defaultValue: 2.4, unit: 'mm' },
    ],
    code: `function build(cad, p) {
  const { width, depth, height, cols, rows, wall } = p;
  const c = Math.max(1, Math.round(cols));
  const r = Math.max(1, Math.round(rows));

  const outer = cad.roundedBox(width, depth, height, 6);
  const cellW = (width - wall * (c + 1)) / c;
  const cellD = (depth - wall * (r + 1)) / r;

  const pockets = [];
  for (let i = 0; i < c; i++) {
    for (let j = 0; j < r; j++) {
      const cx = -width / 2 + wall + cellW / 2 + i * (cellW + wall);
      const cy = -depth / 2 + wall + cellD / 2 + j * (cellD + wall);
      pockets.push(
        cad.translate(
          cad.roundedBox(Math.max(4, cellW), Math.max(4, cellD), height + 2, 2.5),
          cx, cy, wall
        )
      );
    }
  }

  return cad.subtract(outer, pockets);
}`,
  },
  {
    id: 'pipe-adapter',
    name: 'Adaptador / Reductor de Tubo',
    category: 'Repuestos',
    description: 'Acople cónico estanco para conectar mangueras, aspiradoras o conductos de distinto diámetro.',
    params: [
      { name: 'bottomDia', label: 'Diámetro inf. ext.', min: 16, max: 110, step: 0.5, defaultValue: 44, unit: 'mm' },
      { name: 'topDia', label: 'Diámetro sup. ext.', min: 12, max: 110, step: 0.5, defaultValue: 32, unit: 'mm' },
      { name: 'wall', label: 'Espesor pared', min: 1.6, max: 6, step: 0.2, defaultValue: 2.6, unit: 'mm' },
      { name: 'collarH', label: 'Largo de acoples', min: 10, max: 50, step: 1, defaultValue: 24, unit: 'mm' },
      { name: 'transH', label: 'Largo transición', min: 10, max: 60, step: 1, defaultValue: 26, unit: 'mm' },
    ],
    code: `function build(cad, p) {
  const { bottomDia, topDia, wall, collarH, transH } = p;
  const r1 = bottomDia / 2;
  const r2 = topDia / 2;
  const r1i = Math.max(3, r1 - wall);
  const r2i = Math.max(3, r2 - wall);

  const outerBottom = cad.cylinder(r1, collarH, 64);
  const outerMid = cad.translate(cad.cone(r1, r2, transH, 64), 0, 0, collarH);
  const outerTop = cad.translate(cad.cylinder(r2, collarH, 64), 0, 0, collarH + transH);
  const outer = cad.union(outerBottom, outerMid, outerTop);

  const innerBottom = cad.translate(cad.cylinder(r1i, collarH + 1, 64), 0, 0, -1);
  const innerMid = cad.translate(cad.cone(r1i, r2i, transH + 0.4, 64), 0, 0, collarH - 0.2);
  const innerTop = cad.translate(cad.cylinder(r2i, collarH + 1.5, 64), 0, 0, collarH + transH);
  const inner = cad.union(innerBottom, innerMid, innerTop);

  return cad.subtract(outer, inner);
}`,
  },
  {
    id: 'wall-hook',
    name: 'Gancho de Pared / Auriculares',
    category: 'Hogar',
    description: 'Perchero compacto de alta resistencia con dos perforaciones para tornillos y tope frontal.',
    params: [
      { name: 'baseWidth', label: 'Ancho placa', min: 18, max: 60, step: 1, defaultValue: 28, unit: 'mm' },
      { name: 'baseHeight', label: 'Altura placa', min: 45, max: 110, step: 1, defaultValue: 68, unit: 'mm' },
      { name: 'hookLength', label: 'Largo gancho', min: 25, max: 90, step: 1, defaultValue: 48, unit: 'mm' },
      { name: 'thickness', label: 'Espesor', min: 4, max: 10, step: 0.5, defaultValue: 6, unit: 'mm' },
      { name: 'screwDia', label: 'Diámetro tornillo', min: 3, max: 8, step: 0.2, defaultValue: 4.4, unit: 'mm' },
    ],
    code: `function build(cad, p) {
  const { baseWidth, baseHeight, hookLength, thickness, screwDia } = p;

  // Placa trasera redondeada
  const plate = cad.rotate(
    cad.roundedBox(baseWidth, baseHeight, thickness, 5),
    90, 0, 0
  );
  const positionedPlate = cad.translate(plate, 0, thickness, baseHeight / 2);

  // Brazo del gancho + tope superior
  const armW = Math.max(10, baseWidth * 0.6);
  const arm = cad.translate(
    cad.roundedBox(armW, hookLength, thickness, 3),
    0, thickness + hookLength / 2 - 2, thickness * 1.4
  );
  const tip = cad.translate(
    cad.roundedBox(armW, thickness, 16, 2.5),
    0, thickness + hookLength - thickness / 2 - 2, thickness * 1.4
  );

  // Nervio diagonal de refuerzo
  const gusset = cad.translate(
    cad.rotate(
      cad.polygonExtrude(
        [
          [0, 0],
          [hookLength * 0.55, 0],
          [0, baseHeight * 0.35],
        ],
        Math.max(4, armW * 0.35)
      ),
      90, 0, 90
    ),
    -Math.max(4, armW * 0.35) / 2,
    thickness - 1,
    thickness * 2.2
  );

  const solid = cad.union(positionedPlate, arm, tip, gusset);

  // Dos tornillos avellanados en la placa
  const h1 = cad.translate(
    cad.rotate(cad.boltHole(screwDia, thickness + 2, screwDia * 1.8, 2.2), -90, 0, 0),
    0, -0.5, baseHeight * 0.78
  );
  const h2 = cad.translate(
    cad.rotate(cad.boltHole(screwDia, thickness + 2, screwDia * 1.8, 2.2), -90, 0, 0),
    0, -0.5, baseHeight * 0.52
  );

  return cad.subtract(solid, h1, h2);
}`,
  },
];
