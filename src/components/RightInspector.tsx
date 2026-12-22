import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  CheckCircle2,
  Crosshair,
  Download,
  ExternalLink,
  Flame,
  Layers,
  Lock,
  RotateCw,
  Scissors,
  Unlock,
  Wrench,
} from 'lucide-react';
import type { AppSettings, FilamentMaterialId, MeshMetrics, ViewportDisplayMode } from '../types';
import { FILAMENT_MATERIALS } from '../constants/presets';

interface RightInspectorProps {
  metrics: MeshMetrics | null;
  settings: AppSettings;
  displayMode: ViewportDisplayMode;
  onDisplayModeChange: (mode: ViewportDisplayMode) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;

  // Mesh operations
  onRepairMesh: () => void;
  onDropToBed: () => void;
  onCenterXY: () => void;
  onRotate90: (axis: 'x' | 'y' | 'z') => void;
  onApplyScale: (x: number, y: number, z: number) => void;
  planeCutMm: number;
  onPlaneCutPreviewChange: (mm: number) => void;
  onApplyPlaneCut: () => void;
  onAddPlinth: (shape: 'circle' | 'rect') => void;

  // Exports
  onExport: (format: '3mf' | 'stl' | 'obj') => void;
  lastExportedPath: string | null;
  onOpenLastExportInSlicer: () => void;
  isBusy: boolean;
}

export const RightInspector: React.FC<RightInspectorProps> = ({
  metrics,
  settings,
  displayMode,
  onDisplayModeChange,
  onUpdateSettings,
  onRepairMesh,
  onDropToBed,
  onCenterXY,
  onRotate90,
  onApplyScale,
  planeCutMm,
  onPlaneCutPreviewChange,
  onApplyPlaneCut,
  onAddPlinth,
  onExport,
  lastExportedPath,
  onOpenLastExportInSlicer,
  isBusy,
}) => {
  const [lockAspect, setLockAspect] = useState(true);
  const [dimX, setDimX] = useState('0');
  const [dimY, setDimY] = useState('0');
  const [dimZ, setDimZ] = useState('0');

  useEffect(() => {
    if (!metrics) return;
    setDimX(metrics.sizeX.toFixed(1));
    setDimY(metrics.sizeY.toFixed(1));
    setDimZ(metrics.sizeZ.toFixed(1));
  }, [metrics?.sizeX, metrics?.sizeY, metrics?.sizeZ]);

  const handleDimensionEdit = (axis: 'x' | 'y' | 'z', raw: string) => {
    const val = parseFloat(raw);
    if (axis === 'x') setDimX(raw);
    if (axis === 'y') setDimY(raw);
    if (axis === 'z') setDimZ(raw);

    if (!lockAspect || !metrics || !Number.isFinite(val) || val <= 0) return;

    if (axis === 'x' && metrics.sizeX > 0) {
      const ratio = val / metrics.sizeX;
      setDimY((metrics.sizeY * ratio).toFixed(1));
      setDimZ((metrics.sizeZ * ratio).toFixed(1));
    } else if (axis === 'y' && metrics.sizeY > 0) {
      const ratio = val / metrics.sizeY;
      setDimX((metrics.sizeX * ratio).toFixed(1));
      setDimZ((metrics.sizeZ * ratio).toFixed(1));
    } else if (axis === 'z' && metrics.sizeZ > 0) {
      const ratio = val / metrics.sizeZ;
      setDimX((metrics.sizeX * ratio).toFixed(1));
      setDimY((metrics.sizeY * ratio).toFixed(1));
    }
  };

  const commitScale = () => {
    const x = parseFloat(dimX);
    const y = parseFloat(dimY);
    const z = parseFloat(dimZ);
    if (x > 0 && y > 0 && z > 0) {
      onApplyScale(x, y, z);
    }
  };

  const maxCut = metrics ? Math.max(1, Number((metrics.sizeZ * 0.6).toFixed(1))) : 20;

  return (
    <aside className="side-panel right">
      <div className="panel-scroll">
        {/* ================= PRINT-READY DIAGNOSTICS ================= */}
        <section className="section-block">
          <div className="section-header">
            <h2 className="section-title">Diagnóstico Print-Ready</h2>
          </div>

          {!metrics ? (
            <p className="helper-text">Cargá o generá un modelo 3D para analizar su imprimibilidad.</p>
          ) : (
            <>
              <div className={`status-banner ${metrics.isWatertight ? 'ok' : 'warn'}`}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  {metrics.isWatertight ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
                  {metrics.isWatertight
                    ? 'Malla cerrada (Watertight)'
                    : `${metrics.openEdgeCount} bordes abiertos`}
                </span>
                {!metrics.isWatertight && (
                  <button
                    id="btn-repair-mesh"
                    className="btn btn-sm"
                    onClick={onRepairMesh}
                    disabled={isBusy}
                  >
                    <Wrench size={12} />
                    Reparar
                  </button>
                )}
              </div>

              {!metrics.fitsInBed && (
                <div className="status-banner danger">
                  <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <AlertTriangle size={15} />
                    Excede el volumen de la cama
                  </span>
                </div>
              )}

              <div className="metrics-grid">
                <div className="metric-cell">
                  <span className="metric-label">Volumen</span>
                  <span className="metric-value">{metrics.volumeCm3.toFixed(1)} cm³</span>
                </div>
                <div className="metric-cell">
                  <span className="metric-label">Triángulos</span>
                  <span className="metric-value">{metrics.triangleCount.toLocaleString('es-AR')}</span>
                </div>
                <div className="metric-cell">
                  <span className="metric-label">Filamento est.</span>
                  <span className="metric-value">{metrics.estimatedWeightG.toFixed(1)} g</span>
                </div>
                <div className="metric-cell">
                  <span className="metric-label">Costo est.</span>
                  <span className="metric-value">US$ {metrics.estimatedCostUsd.toFixed(2)}</span>
                </div>
              </div>

              {/* Overhang Alert / Toggle */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '7px 9px',
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 6,
                }}
              >
                <div style={{ fontSize: 12 }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Voladizos &gt;{settings.overhangAngleDeg}°: </span>
                  <strong
                    className="mono"
                    style={{ color: metrics.overhangPercent > 8 ? '#f87171' : '#34d399' }}
                  >
                    {metrics.overhangPercent.toFixed(1)}%
                  </strong>
                </div>
                <button
                  id="btn-toggle-overhang"
                  className={`btn btn-sm ${displayMode === 'overhang' ? 'btn-primary' : ''}`}
                  onClick={() =>
                    onDisplayModeChange(displayMode === 'overhang' ? 'solid' : 'overhang')
                  }
                >
                  <Flame size={12} />
                  {displayMode === 'overhang' ? 'Ocultar' : 'Ver zonas'}
                </button>
              </div>

              {/* Material & Infill quick controls */}
              <div className="row-2">
                <div>
                  <div className="field-label" style={{ fontSize: 11 }}>Material</div>
                  <select
                    id="material-select"
                    className="select-input"
                    style={{ height: 30, fontSize: 12 }}
                    value={settings.materialId}
                    onChange={(e) =>
                      onUpdateSettings({ materialId: e.target.value as FilamentMaterialId })
                    }
                  >
                    {FILAMENT_MATERIALS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <div className="field-label" style={{ fontSize: 11 }}>
                    Relleno ({settings.infillPercent}%)
                  </div>
                  <input
                    type="range"
                    className="studio-slider"
                    style={{ marginTop: 8 }}
                    min={5}
                    max={100}
                    step={5}
                    value={settings.infillPercent}
                    onChange={(e) => onUpdateSettings({ infillPercent: Number(e.target.value) })}
                  />
                </div>
              </div>
            </>
          )}
        </section>

        {/* ================= TRANSFORM & PREPARE ================= */}
        <section className="section-block">
          <div className="section-header">
            <h2 className="section-title">Preparación en Cama</h2>
            <button
              className="btn btn-sm btn-ghost"
              disabled={!metrics || isBusy}
              onClick={onRepairMesh}
              title="Soldar vértices, orientar normales y reconstruir sólido"
            >
              <Wrench size={12} />
              Reparar
            </button>
          </div>

          <div className="row-2">
            <button
              id="btn-drop-bed"
              className="btn btn-sm"
              disabled={!metrics || isBusy}
              onClick={onDropToBed}
            >
              <ArrowDownToLine size={13} />
              Apoyar Z=0
            </button>
            <button
              id="btn-center-xy"
              className="btn btn-sm"
              disabled={!metrics || isBusy}
              onClick={onCenterXY}
            >
              <Crosshair size={13} />
              Centrar XY
            </button>
          </div>

          {/* Quick 90 deg rotations */}
          <div>
            <div className="field-label" style={{ fontSize: 11 }}>Rotar 90°</div>
            <div className="row-3">
              <button
                className="btn btn-sm"
                disabled={!metrics || isBusy}
                onClick={() => onRotate90('x')}
              >
                <RotateCw size={12} /> X
              </button>
              <button
                className="btn btn-sm"
                disabled={!metrics || isBusy}
                onClick={() => onRotate90('y')}
              >
                <RotateCw size={12} /> Y
              </button>
              <button
                className="btn btn-sm"
                disabled={!metrics || isBusy}
                onClick={() => onRotate90('z')}
              >
                <RotateCw size={12} /> Z
              </button>
            </div>
          </div>

          <div className="divider" />

          {/* Exact mm Scale */}
          <div>
            <div className="field-label" style={{ fontSize: 11 }}>
              <span>Escala exacta (mm)</span>
              <button
                className="btn btn-sm btn-ghost"
                style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                onClick={() => setLockAspect((v) => !v)}
                title="Bloquear proporción"
              >
                {lockAspect ? <Lock size={11} /> : <Unlock size={11} />}
                {lockAspect ? 'Proporcional' : 'Libre'}
              </button>
            </div>
            <div className="dim-grid">
              <div className="dim-field">
                <span className="dim-tag">X (mm)</span>
                <input
                  id="scale-x-input"
                  className="dim-input"
                  type="number"
                  step="0.5"
                  min="1"
                  value={dimX}
                  onChange={(e) => handleDimensionEdit('x', e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && commitScale()}
                />
              </div>
              <div className="dim-field">
                <span className="dim-tag">Y (mm)</span>
                <input
                  id="scale-y-input"
                  className="dim-input"
                  type="number"
                  step="0.5"
                  min="1"
                  value={dimY}
                  onChange={(e) => handleDimensionEdit('y', e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && commitScale()}
                />
              </div>
              <div className="dim-field">
                <span className="dim-tag">Z (mm)</span>
                <input
                  id="scale-z-input"
                  className="dim-input"
                  type="number"
                  step="0.5"
                  min="1"
                  value={dimZ}
                  onChange={(e) => handleDimensionEdit('z', e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && commitScale()}
                />
              </div>
            </div>
            <button
              id="btn-apply-scale"
              className="btn btn-sm btn-block"
              style={{ marginTop: 7 }}
              disabled={!metrics || isBusy}
              onClick={commitScale}
            >
              Aplicar medidas
            </button>
          </div>

          <div className="divider" />

          {/* Interactive Base Plane Cut */}
          <div>
            <div className="param-header">
              <span className="field-label" style={{ margin: 0, fontSize: 11.5 }}>
                <Scissors size={12} style={{ marginRight: 5 }} />
                Corte plano de base
              </span>
              <span className="param-value">{planeCutMm.toFixed(1)} mm</span>
            </div>
            <input
              id="plane-cut-slider"
              type="range"
              className="studio-slider"
              style={{ marginTop: 6 }}
              min={0}
              max={maxCut}
              step={0.5}
              value={planeCutMm}
              disabled={!metrics || isBusy}
              onChange={(e) => onPlaneCutPreviewChange(parseFloat(e.target.value))}
            />
            <button
              id="btn-apply-plane-cut"
              className="btn btn-sm btn-block"
              style={{ marginTop: 7 }}
              disabled={!metrics || isBusy || planeCutMm <= 0}
              onClick={onApplyPlaneCut}
            >
              <Scissors size={12} />
              Cortar base a {planeCutMm.toFixed(1)} mm
            </button>
          </div>

          <div className="divider" />

          {/* Add solid base plinth */}
          <div>
            <div className="field-label" style={{ fontSize: 11 }}>
              <Layers size={12} style={{ marginRight: 5 }} />
              Añadir pedestal sólido (+4 mm)
            </div>
            <div className="row-2">
              <button
                id="btn-plinth-circle"
                className="btn btn-sm"
                disabled={!metrics || isBusy}
                onClick={() => onAddPlinth('circle')}
              >
                Base circular
              </button>
              <button
                id="btn-plinth-rect"
                className="btn btn-sm"
                disabled={!metrics || isBusy}
                onClick={() => onAddPlinth('rect')}
              >
                Base rectangular
              </button>
            </div>
          </div>
        </section>

        {/* ================= EXPORT FOR SLICER ================= */}
        <section className="section-block">
          <div className="section-header">
            <h2 className="section-title">Exportar para Slicer</h2>
          </div>

          <button
            id="btn-export-3mf"
            className="btn btn-primary btn-block"
            disabled={!metrics || isBusy}
            onClick={() => onExport('3mf')}
          >
            <Download size={14} />
            Exportar .3MF (Recomendado)
          </button>

          <div className="row-2">
            <button
              id="btn-export-stl"
              className="btn btn-sm"
              disabled={!metrics || isBusy}
              onClick={() => onExport('stl')}
            >
              <Download size={13} />
              .STL Binario
            </button>
            <button
              id="btn-export-obj"
              className="btn btn-sm"
              disabled={!metrics || isBusy}
              onClick={() => onExport('obj')}
            >
              <Download size={13} />
              .OBJ
            </button>
          </div>

          {lastExportedPath && window.forma3d?.isDesktop && (
            <button
              id="btn-open-in-slicer"
              className="btn btn-sm btn-ok btn-block"
              onClick={onOpenLastExportInSlicer}
            >
              <ExternalLink size={13} />
              Abrir en tu Slicer
            </button>
          )}

          <p className="helper-text">
            Escala exacta en milímetros (Z-Up), compatible con Bambu Studio, OrcaSlicer, PrusaSlicer y Cura.
          </p>
        </section>
      </div>
    </aside>
  );
};
