import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type {
  AppSettings,
  CadParameter,
  MeshMetrics,
  ParametricTemplate,
  SavedProject,
  StudioMode,
  ToastMessage,
  ViewportDisplayMode,
} from './types';
import { DEFAULT_SETTINGS, getActiveBed, getActiveMaterial } from './constants/presets';
import { PARAMETRIC_TEMPLATES } from './engine/cad/templates';
import { evaluateCadScript } from './engine/cad/evaluator';
import { analyzeMesh } from './engine/mesh/analyzer';
import {
  addBasePlinth,
  centerXY,
  dropToBed,
  planeCutBottom,
  repairMesh,
  rotateGeometry90,
  scaleToDimensions,
} from './engine/mesh/operations';
import { export3MF, exportBinarySTL, exportOBJ } from './engine/mesh/exporters';
import { loadMeshFromBuffer, loadSTLFromBase64, uint8ArrayToBase64 } from './engine/mesh/loaders';
import { generateParametricWithAI } from './services/parametricAI';
import { generateOrganicWithAI } from './services/organicAI';
import {
  deleteProject as deleteProjectFromStore,
  listProjects,
  loadSettings,
  saveProject as saveProjectToStore,
  saveSettings,
} from './services/storage';
import { TopBar } from './components/TopBar';
import { LeftPanel } from './components/LeftPanel';
import { Viewport3D } from './components/Viewport3D';
import { RightInspector } from './components/RightInspector';
import { SettingsModal } from './components/SettingsModal';
import { ToastStack } from './components/Toast';

function sanitizeFilename(name: string): string {
  const cleaned = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'Forma3D_Pieza';
}

function downloadBlobInBrowser(bytes: Uint8Array, filename: string, mimeType: string) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const App: React.FC = () => {
  const initialTemplate = PARAMETRIC_TEMPLATES[0];

  const [mode, setMode] = useState<StudioMode>('parametric');
  const [displayMode, setDisplayMode] = useState<ViewportDisplayMode>('solid');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Active model state
  const [modelName, setModelName] = useState(initialTemplate.name);
  const [modelSource, setModelSource] = useState<'parametric' | 'organic' | 'imported'>('parametric');
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(initialTemplate.id);
  const [cadParams, setCadParams] = useState<CadParameter[]>(initialTemplate.params);
  const [cadValues, setCadValues] = useState<Record<string, number>>(() =>
    Object.fromEntries(initialTemplate.params.map((p) => [p.name, p.defaultValue]))
  );
  const [cadCode, setCadCode] = useState(initialTemplate.code);
  const [cadError, setCadError] = useState<string | null>(null);

  const [geometry, setGeometry] = useState<THREE.BufferGeometry | null>(null);
  const geometryRef = useRef<THREE.BufferGeometry | null>(null);

  const [isCompiling, setIsCompiling] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationStatus, setGenerationStatus] = useState('');
  const [generationPercent, setGenerationPercent] = useState(0);

  const [planeCutMm, setPlaneCutMm] = useState(0);
  const [lastExportedPath, setLastExportedPath] = useState<string | null>(null);
  const [projects, setProjects] = useState<SavedProject[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback(
    (type: ToastMessage['type'], title: string, detail?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, title, detail }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4600);
    },
    []
  );

  const replaceGeometry = useCallback((next: THREE.BufferGeometry) => {
    const prev = geometryRef.current;
    geometryRef.current = next;
    setGeometry(next);
    setPlaneCutMm(0);
    if (prev && prev !== next) {
      // Dispose previous geometry after React swaps references
      setTimeout(() => prev.dispose(), 120);
    }
  }, []);

  // Load persisted settings & project library on mount
  useEffect(() => {
    loadSettings().then(setSettings);
    listProjects().then(setProjects);
  }, []);

  // Compile parametric CAD script helper
  const compileCad = useCallback(
    async (codeToRun: string, valuesToUse: Record<string, number>) => {
      setIsCompiling(true);
      setCadError(null);
      try {
        const { geometry: nextGeom } = await evaluateCadScript(codeToRun, valuesToUse);
        replaceGeometry(nextGeom);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setCadError(msg);
      } finally {
        setIsCompiling(false);
      }
    },
    [replaceGeometry]
  );

  // Initial compilation on startup
  useEffect(() => {
    compileCad(initialTemplate.code, Object.fromEntries(initialTemplate.params.map((p) => [p.name, p.defaultValue])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced live slider compilation when parametric values change
  const compileTimerRef = useRef<number | null>(null);
  const handleParamChange = (name: string, value: number) => {
    const nextValues = { ...cadValues, [name]: value };
    setCadValues(nextValues);
    setModelSource('parametric');
    if (compileTimerRef.current) window.clearTimeout(compileTimerRef.current);
    compileTimerRef.current = window.setTimeout(() => {
      compileCad(cadCode, nextValues);
    }, 35);
  };

  const handleSelectTemplate = (tpl: ParametricTemplate) => {
    const defaults = Object.fromEntries(tpl.params.map((p) => [p.name, p.defaultValue]));
    setActiveTemplateId(tpl.id);
    setModelName(tpl.name);
    setModelSource('parametric');
    setCadParams(tpl.params);
    setCadValues(defaults);
    setCadCode(tpl.code);
    compileCad(tpl.code, defaults);
  };

  const handleUpdateSettings = (patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  };

  const activeBed = useMemo(() => getActiveBed(settings), [settings]);
  const activeMaterial = useMemo(() => getActiveMaterial(settings), [settings]);

  const metrics: MeshMetrics | null = useMemo(() => {
    if (!geometry) return null;
    return analyzeMesh(geometry, {
      bedX: activeBed.bedX,
      bedY: activeBed.bedY,
      bedZ: activeBed.bedZ,
      material: activeMaterial,
      infillPercent: settings.infillPercent,
      costPerKgUsd: settings.filamentCostPerKgUsd,
      overhangAngleDeg: settings.overhangAngleDeg,
    });
  }, [
    geometry,
    activeBed.bedX,
    activeBed.bedY,
    activeBed.bedZ,
    activeMaterial,
    settings.infillPercent,
    settings.filamentCostPerKgUsd,
    settings.overhangAngleDeg,
  ]);

  // ================= AI GENERATION =================
  const handleGenerateParametricAI = async (
    prompt: string,
    refImage?: string,
    modifyExisting?: boolean
  ) => {
    setIsGenerating(true);
    setGenerationStatus('Conectando con la IA de diseño CAD...');
    setGenerationPercent(25);
    try {
      const design = await generateParametricWithAI(settings, prompt, {
        imageDataUrl: refImage,
        currentCode: modifyExisting ? cadCode : undefined,
        onProgress: (st) => {
          setGenerationStatus(st);
          setGenerationPercent((p) => Math.min(85, p + 25));
        },
      });
      const defaults = Object.fromEntries(design.params.map((p) => [p.name, p.defaultValue]));
      setActiveTemplateId(null);
      setModelName(design.name);
      setModelSource('parametric');
      setCadParams(design.params);
      setCadValues(defaults);
      setCadCode(design.code);
      setGenerationPercent(95);
      await compileCad(design.code, defaults);
      pushToast('success', `Pieza generada: ${design.name}`, design.description);
    } catch (err) {
      pushToast('error', 'Error al generar pieza CAD', err instanceof Error ? err.message : String(err));
    } finally {
      setIsGenerating(false);
      setGenerationStatus('');
      setGenerationPercent(0);
    }
  };

  const handleGenerateOrganicAI = async (prompt: string, imageDataUrl?: string) => {
    setIsGenerating(true);
    setGenerationStatus('Iniciando generación 3D...');
    setGenerationPercent(10);
    try {
      const res = await generateOrganicWithAI(settings, {
        prompt,
        imageDataUrl,
        onProgress: (status, pct) => {
          setGenerationStatus(status);
          if (pct !== undefined) setGenerationPercent(pct);
        },
      });
      replaceGeometry(res.geometry);
      setActiveTemplateId(null);
      setModelSource('organic');
      setModelName(prompt.trim() ? prompt.trim().slice(0, 38) : 'Modelo Orgánico 3D');
      pushToast(
        'success',
        'Modelo 3D generado y listo para preparar',
        res.autoScaledFromMeters
          ? `Importado desde ${res.providerLabel} y escalado automáticamente a 80 mm.`
          : `Importado desde ${res.providerLabel}.`
      );
    } catch (err) {
      pushToast('error', 'Error al generar modelo orgánico', err instanceof Error ? err.message : String(err));
    } finally {
      setIsGenerating(false);
      setGenerationStatus('');
      setGenerationPercent(0);
    }
  };

  // ================= IMPORT LOCAL MESH =================
  const handleImportFile = async (file: File) => {
    setIsBusy(true);
    try {
      const buffer = await file.arrayBuffer();
      const loaded = await loadMeshFromBuffer(buffer, file.name);
      replaceGeometry(loaded.geometry);
      setActiveTemplateId(null);
      setModelSource('imported');
      setModelName(file.name.replace(/\.[^.]+$/, ''));
      pushToast(
        'success',
        `Archivo importado: ${file.name}`,
        loaded.autoScaledFromMeters
          ? 'Se normalizó la escala a 80 mm sobre la cama (Z=0).'
          : 'Posicionado en el centro de la cama (Z=0).'
      );
    } catch (err) {
      pushToast('error', 'No se pudo importar el archivo', err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
    }
  };

  // ================= PRINT-READY OPERATIONS =================
  const handleRepairMesh = async () => {
    if (!geometry) return;
    setIsBusy(true);
    try {
      const report = await repairMesh(geometry);
      replaceGeometry(report.geometry);
      const notes: string[] = [];
      if (report.weldedVerticesRemoved > 0) notes.push(`${report.weldedVerticesRemoved} vértices soldados`);
      if (report.windingFlipped) notes.push('normales invertidas corregidas');
      if (report.manifoldRebuilt) notes.push('sólido manifold reconstruido');
      pushToast(
        'success',
        'Malla reparada',
        notes.length > 0 ? notes.join(' · ') : 'La geometría fue verificada y normalizada.'
      );
    } catch (err) {
      pushToast('error', 'Error al reparar la malla', err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleDropToBed = () => {
    if (!geometry) return;
    replaceGeometry(dropToBed(geometry));
    pushToast('info', 'Pieza apoyada en la cama (Z = 0)');
  };

  const handleCenterXY = () => {
    if (!geometry) return;
    replaceGeometry(centerXY(geometry));
    pushToast('info', 'Pieza centrada en la cama');
  };

  const handleRotate90 = (axis: 'x' | 'y' | 'z') => {
    if (!geometry) return;
    replaceGeometry(rotateGeometry90(geometry, axis, 90));
  };

  const handleApplyScale = (x: number, y: number, z: number) => {
    if (!geometry) return;
    replaceGeometry(scaleToDimensions(geometry, x, y, z));
    pushToast('success', `Medidas aplicadas: ${x.toFixed(1)}×${y.toFixed(1)}×${z.toFixed(1)} mm`);
  };

  const handleApplyPlaneCut = async () => {
    if (!geometry || planeCutMm <= 0) return;
    setIsBusy(true);
    try {
      const sliced = await planeCutBottom(geometry, planeCutMm);
      replaceGeometry(sliced);
      pushToast('success', `Base cortada plana (-${planeCutMm.toFixed(1)} mm)`, 'La pieza quedó apoyada en Z = 0.');
    } catch (err) {
      pushToast('error', 'Error en corte plano', err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleAddPlinth = async (shape: 'circle' | 'rect') => {
    if (!geometry) return;
    setIsBusy(true);
    try {
      const updated = await addBasePlinth(geometry, shape, 4, 4);
      replaceGeometry(updated);
      pushToast(
        'success',
        shape === 'circle' ? 'Base circular añadida (+4 mm)' : 'Base rectangular añadida (+4 mm)'
      );
    } catch (err) {
      pushToast('error', 'No se pudo añadir la base', err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
    }
  };

  // ================= EXPORT =================
  const handleExport = async (format: '3mf' | 'stl' | 'obj') => {
    if (!geometry) return;
    setIsBusy(true);
    try {
      const safeName = sanitizeFilename(modelName);
      const bytes =
        format === '3mf'
          ? export3MF(geometry, modelName)
          : format === 'stl'
            ? exportBinarySTL(geometry)
            : exportOBJ(geometry, modelName);

      if (window.forma3d?.saveBinaryFile) {
        const res = await window.forma3d.saveBinaryFile({
          defaultName: `${safeName}.${format}`,
          extension: format,
          data: bytes,
        });
        if (!res.canceled && res.filePath) {
          setLastExportedPath(res.filePath);
          pushToast('success', `Exportado .${format.toUpperCase()} listo para imprimir`, res.filePath);
        }
      } else {
        const mime =
          format === '3mf'
            ? 'model/3mf'
            : format === 'stl'
              ? 'model/stl'
              : 'text/plain';
        downloadBlobInBrowser(bytes, `${safeName}.${format}`, mime);
        pushToast('success', `Archivo ${safeName}.${format} descargado`, 'Escala exacta en milímetros (Z-Up).');
      }
    } catch (err) {
      pushToast('error', 'Error al exportar', err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleOpenLastExportInSlicer = async () => {
    if (!lastExportedPath || !window.forma3d?.openPathInOS) return;
    const res = await window.forma3d.openPathInOS(lastExportedPath);
    if (!res.ok) {
      pushToast(
        'warning',
        'No se pudo abrir automáticamente el Slicer',
        res.error || 'Abrí el archivo manualmente desde Bambu Studio, OrcaSlicer o PrusaSlicer.'
      );
    }
  };

  // ================= LOCAL PROJECT LIBRARY =================
  const handleSaveProject = async () => {
    if (!geometry || !metrics) return;
    try {
      const now = new Date().toISOString();
      const project: SavedProject = {
        id: `proj_${Date.now()}`,
        name: modelName.trim() || 'Pieza sin título',
        source: modelSource,
        createdAt: now,
        updatedAt: now,
        dimensionsLabel: `${metrics.sizeX.toFixed(0)}×${metrics.sizeY.toFixed(0)}×${metrics.sizeZ.toFixed(0)} mm`,
        triangleCount: metrics.triangleCount,
      };

      if (modelSource === 'parametric') {
        project.cadCode = cadCode;
        project.cadParams = cadParams;
        project.cadValues = cadValues;
      } else {
        const stl = exportBinarySTL(geometry);
        project.stlBase64 = uint8ArrayToBase64(stl);
      }

      await saveProjectToStore(project);
      setProjects(await listProjects());
      pushToast('success', 'Guardado en tu Biblioteca local', project.name);
    } catch (err) {
      pushToast('error', 'Error al guardar proyecto', err instanceof Error ? err.message : String(err));
    }
  };

  const handleLoadProject = async (proj: SavedProject) => {
    setModelName(proj.name);
    setModelSource(proj.source);
    setActiveTemplateId(null);

    if (proj.source === 'parametric' && proj.cadCode) {
      const params = proj.cadParams ?? [];
      const values = proj.cadValues ?? Object.fromEntries(params.map((p) => [p.name, p.defaultValue]));
      setCadParams(params);
      setCadValues(values);
      setCadCode(proj.cadCode);
      setMode('parametric');
      await compileCad(proj.cadCode, values);
      pushToast('info', `Proyecto cargado: ${proj.name}`);
      return;
    }

    if (proj.stlBase64) {
      const geom = loadSTLFromBase64(proj.stlBase64);
      replaceGeometry(geom);
      pushToast('info', `Modelo cargado: ${proj.name}`);
    }
  };

  const handleDeleteProject = async (id: string) => {
    await deleteProjectFromStore(id);
    setProjects(await listProjects());
    pushToast('info', 'Proyecto eliminado de la Biblioteca');
  };

  return (
    <div className="app-shell">
      <TopBar
        modelName={modelName}
        onModelNameChange={setModelName}
        displayMode={displayMode}
        onDisplayModeChange={setDisplayMode}
        settings={settings}
        onPrinterPresetChange={(printerPresetId) => handleUpdateSettings({ printerPresetId })}
        onImportFile={handleImportFile}
        onSaveProject={handleSaveProject}
        onExportQuick3MF={() => handleExport('3mf')}
        onOpenSettings={() => setSettingsOpen(true)}
        hasGeometry={Boolean(geometry)}
      />

      <main className="workspace-body">
        <LeftPanel
          mode={mode}
          onModeChange={setMode}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onOpenSettings={() => setSettingsOpen(true)}
          activeTemplateId={activeTemplateId}
          cadParams={cadParams}
          cadValues={cadValues}
          cadCode={cadCode}
          cadError={cadError}
          onSelectTemplate={handleSelectTemplate}
          onParamChange={handleParamChange}
          onCadCodeChange={setCadCode}
          onRunCadCode={() => compileCad(cadCode, cadValues)}
          onGenerateParametricAI={handleGenerateParametricAI}
          onGenerateOrganicAI={handleGenerateOrganicAI}
          onImportMeshFile={handleImportFile}
          isGenerating={isGenerating}
          generationStatus={generationStatus}
          generationPercent={generationPercent}
          projects={projects}
          onLoadProject={handleLoadProject}
          onDeleteProject={handleDeleteProject}
        />

        <Viewport3D
          geometry={geometry}
          displayMode={displayMode}
          bedX={activeBed.bedX}
          bedY={activeBed.bedY}
          bedZ={activeBed.bedZ}
          overhangAngleDeg={settings.overhangAngleDeg}
          planeCutPreviewMm={planeCutMm}
          metrics={metrics}
          isCompiling={isCompiling}
        />

        <RightInspector
          metrics={metrics}
          settings={settings}
          displayMode={displayMode}
          onDisplayModeChange={setDisplayMode}
          onUpdateSettings={handleUpdateSettings}
          onRepairMesh={handleRepairMesh}
          onDropToBed={handleDropToBed}
          onCenterXY={handleCenterXY}
          onRotate90={handleRotate90}
          onApplyScale={handleApplyScale}
          planeCutMm={planeCutMm}
          onPlaneCutPreviewChange={setPlaneCutMm}
          onApplyPlaneCut={handleApplyPlaneCut}
          onAddPlinth={handleAddPlinth}
          onExport={handleExport}
          lastExportedPath={lastExportedPath}
          onOpenLastExportInSlicer={handleOpenLastExportInSlicer}
          isBusy={isBusy || isGenerating}
        />
      </main>

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          onSave={(next) => {
            setSettings(next);
            saveSettings(next);
            pushToast('success', 'Ajustes guardados localmente');
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
};

export default App;
