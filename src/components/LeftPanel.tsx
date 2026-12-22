import React, { useRef, useState } from 'react';
import {
  Code2,
  Cpu,
  FolderClock,
  ImagePlus,
  KeyRound,
  Layers,
  Play,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  CadParameter,
  FalModelId,
  OrganicProvider,
  ParametricProvider,
  ParametricTemplate,
  SavedProject,
  StudioMode,
} from '../types';
import { PARAMETRIC_TEMPLATES } from '../engine/cad/templates';

interface LeftPanelProps {
  mode: StudioMode;
  onModeChange: (mode: StudioMode) => void;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onOpenSettings: () => void;

  // Parametric state
  activeTemplateId: string | null;
  cadParams: CadParameter[];
  cadValues: Record<string, number>;
  cadCode: string;
  cadError: string | null;
  onSelectTemplate: (tpl: ParametricTemplate) => void;
  onParamChange: (name: string, value: number) => void;
  onCadCodeChange: (code: string) => void;
  onRunCadCode: () => void;
  onGenerateParametricAI: (prompt: string, refImage?: string, modifyExisting?: boolean) => void;

  // Organic state
  onGenerateOrganicAI: (prompt: string, imageDataUrl?: string) => void;
  onImportMeshFile: (file: File) => void;

  // Generation progress
  isGenerating: boolean;
  generationStatus: string;
  generationPercent: number;

  // Library state
  projects: SavedProject[];
  onLoadProject: (project: SavedProject) => void;
  onDeleteProject: (id: string) => void;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
    reader.readAsDataURL(file);
  });
}

export const LeftPanel: React.FC<LeftPanelProps> = ({
  mode,
  onModeChange,
  settings,
  onUpdateSettings,
  onOpenSettings,
  activeTemplateId,
  cadParams,
  cadValues,
  cadCode,
  cadError,
  onSelectTemplate,
  onParamChange,
  onCadCodeChange,
  onRunCadCode,
  onGenerateParametricAI,
  onGenerateOrganicAI,
  onImportMeshFile,
  isGenerating,
  generationStatus,
  generationPercent,
  projects,
  onLoadProject,
  onDeleteProject,
}) => {
  const [cadPrompt, setCadPrompt] = useState('');
  const [cadRefImage, setCadRefImage] = useState<string | undefined>(undefined);
  const [modifyCurrentCad, setModifyCurrentCad] = useState(false);
  const [showCodeEditor, setShowCodeEditor] = useState(false);

  const [organicPrompt, setOrganicPrompt] = useState('');
  const [organicImage, setOrganicImage] = useState<string | undefined>(undefined);
  const [isDraggingImage, setIsDraggingImage] = useState(false);

  const organicImgInputRef = useRef<HTMLInputElement | null>(null);
  const cadImgInputRef = useRef<HTMLInputElement | null>(null);
  const localMeshInputRef = useRef<HTMLInputElement | null>(null);

  const hasParametricKey =
    (settings.parametricProvider === 'gemini' && Boolean(settings.geminiApiKey.trim())) ||
    (settings.parametricProvider === 'openai' && Boolean(settings.openaiApiKey.trim())) ||
    (settings.parametricProvider === 'anthropic' && Boolean(settings.anthropicApiKey.trim()));

  const hasOrganicKey =
    (settings.organicProvider === 'fal' && Boolean(settings.falApiKey.trim())) ||
    (settings.organicProvider === 'meshy' && Boolean(settings.meshyApiKey.trim())) ||
    (settings.organicProvider === 'tripo' && Boolean(settings.tripoApiKey.trim()));

  const handleOrganicImageFile = async (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const dataUrl = await readFileAsDataUrl(file);
    setOrganicImage(dataUrl);
  };

  return (
    <aside className="side-panel">
      <div className="panel-header">
        <div className="segmented-control" style={{ width: '100%' }}>
          <button
            id="tab-parametric"
            className={`segmented-btn ${mode === 'parametric' ? 'active accent-active' : ''}`}
            style={{ flex: 1 }}
            onClick={() => onModeChange('parametric')}
          >
            <Cpu size={13} />
            Técnico
          </button>
          <button
            id="tab-organic"
            className={`segmented-btn ${mode === 'organic' ? 'active accent-active' : ''}`}
            style={{ flex: 1 }}
            onClick={() => onModeChange('organic')}
          >
            <Sparkles size={13} />
            Orgánico
          </button>
          <button
            id="tab-library"
            className={`segmented-btn ${mode === 'library' ? 'active accent-active' : ''}`}
            style={{ flex: 1 }}
            onClick={() => onModeChange('library')}
          >
            <FolderClock size={13} />
            Biblioteca
          </button>
        </div>
      </div>

      <div className="panel-scroll">
        {/* ================= PARAMETRIC CAD MODE ================= */}
        {mode === 'parametric' && (
          <>
            <section className="section-block">
              <div className="section-header">
                <h2 className="section-title">
                  <Sparkles size={13} />
                  Diseño Paramétrico con IA
                </h2>
                <select
                  id="parametric-provider-select"
                  className="select-input"
                  style={{ width: 112, height: 26, fontSize: 11.5 }}
                  value={settings.parametricProvider}
                  onChange={(e) =>
                    onUpdateSettings({ parametricProvider: e.target.value as ParametricProvider })
                  }
                  aria-label="Proveedor de IA paramétrica"
                >
                  <option value="gemini">Gemini</option>
                  <option value="openai">OpenAI</option>
                  <option value="anthropic">Claude</option>
                </select>
              </div>

              <textarea
                id="cad-prompt-input"
                className="textarea-input"
                placeholder="Ej: Soporte de pared para router de 140×32 mm con 2 orificios para tornillos de 4 mm y ranuras de ventilación..."
                value={cadPrompt}
                onChange={(e) => setCadPrompt(e.target.value)}
                disabled={isGenerating}
              />

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <input
                  ref={cadImgInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setCadRefImage(await readFileAsDataUrl(f));
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => cadImgInputRef.current?.click()}
                  disabled={isGenerating}
                >
                  <ImagePlus size={13} />
                  {cadRefImage ? 'Cambiar boceto' : 'Adjuntar boceto'}
                </button>

                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11.5,
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={modifyCurrentCad}
                    onChange={(e) => setModifyCurrentCad(e.target.checked)}
                  />
                  Editar pieza actual
                </label>
              </div>

              {cadRefImage && (
                <div style={{ position: 'relative', display: 'inline-block' }}>
                  <img
                    src={cadRefImage}
                    alt="Boceto de referencia"
                    style={{ width: '100%', maxHeight: 96, objectFit: 'cover', borderRadius: 6 }}
                  />
                  <button
                    className="btn btn-sm btn-icon"
                    style={{ position: 'absolute', top: 4, right: 4, width: 24, height: 24 }}
                    onClick={() => setCadRefImage(undefined)}
                    title="Quitar boceto"
                  >
                    <X size={12} />
                  </button>
                </div>
              )}

              {!hasParametricKey ? (
                <button id="btn-configure-cad-key" className="btn btn-block" onClick={onOpenSettings}>
                  <KeyRound size={14} />
                  Configurar API Key ({settings.parametricProvider.toUpperCase()})
                </button>
              ) : (
                <button
                  id="btn-generate-cad"
                  className="btn btn-primary btn-block"
                  disabled={isGenerating || !cadPrompt.trim()}
                  onClick={() => onGenerateParametricAI(cadPrompt, cadRefImage, modifyCurrentCad)}
                >
                  <Sparkles size={14} />
                  {isGenerating ? 'Generando pieza...' : 'Generar Pieza Exacta'}
                </button>
              )}

              {isGenerating && (
                <div className="progress-box">
                  <div style={{ fontSize: 11.5, color: 'var(--text-primary)' }}>{generationStatus}</div>
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${generationPercent}%` }} />
                  </div>
                </div>
              )}
            </section>

            {/* Live Parametric Sliders */}
            <section className="section-block">
              <div className="section-header">
                <h2 className="section-title">
                  <Sliders size={13} />
                  Parámetros en Vivo
                </h2>
                <button
                  id="btn-toggle-code"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setShowCodeEditor((v) => !v)}
                >
                  <Code2 size={13} />
                  {showCodeEditor ? 'Ocultar código' : 'Código'}
                </button>
              </div>

              {cadParams.length === 0 ? (
                <p className="helper-text">
                  Este script no expone parámetros ajustables. Podés editar el código CAD directamente.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                  {cadParams.map((p) => {
                    const val = cadValues[p.name] ?? p.defaultValue;
                    return (
                      <div key={p.name} className="param-row">
                        <div className="param-header">
                          <label className="param-label" htmlFor={`param-${p.name}`}>
                            {p.label}
                          </label>
                          <span className="param-value">
                            {Number(val).toFixed(p.step < 1 ? (p.step < 0.1 ? 2 : 1) : 0)}
                            {p.unit ? ` ${p.unit}` : ''}
                          </span>
                        </div>
                        <input
                          id={`param-${p.name}`}
                          type="range"
                          className="studio-slider"
                          min={p.min}
                          max={p.max}
                          step={p.step}
                          value={val}
                          onChange={(e) => onParamChange(p.name, parseFloat(e.target.value))}
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              {showCodeEditor && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
                  <textarea
                    id="cad-code-editor"
                    className="textarea-input code-textarea"
                    value={cadCode}
                    onChange={(e) => onCadCodeChange(e.target.value)}
                    spellCheck={false}
                  />
                  {cadError && (
                    <div className="status-banner danger" style={{ fontSize: 11.5 }}>
                      {cadError}
                    </div>
                  )}
                  <button id="btn-run-cad-code" className="btn btn-sm" onClick={onRunCadCode}>
                    <Play size={13} />
                    Compilar script CAD
                  </button>
                </div>
              )}
            </section>

            {/* Offline Built-in Templates */}
            <section className="section-block">
              <div className="section-header">
                <h2 className="section-title">
                  <Layers size={13} />
                  Plantillas Offline (Listas)
                </h2>
              </div>
              <div className="template-grid">
                {PARAMETRIC_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    id={`tpl-${tpl.id}`}
                    className={`template-card ${activeTemplateId === tpl.id ? 'active' : ''}`}
                    onClick={() => onSelectTemplate(tpl)}
                    title={tpl.description}
                  >
                    <span className="template-cat">{tpl.category}</span>
                    <span className="template-name">{tpl.name}</span>
                  </button>
                ))}
              </div>
            </section>
          </>
        )}

        {/* ================= ORGANIC IMAGE/TEXT -> 3D MODE ================= */}
        {mode === 'organic' && (
          <>
            <section className="section-block">
              <div className="section-header">
                <h2 className="section-title">
                  <Sparkles size={13} />
                  Generador Orgánico 3D
                </h2>
              </div>

              <div>
                <div className="field-label">Proveedor de malla 3D</div>
                <select
                  id="organic-provider-select"
                  className="select-input"
                  value={settings.organicProvider}
                  onChange={(e) =>
                    onUpdateSettings({ organicProvider: e.target.value as OrganicProvider })
                  }
                >
                  <option value="fal">fal.ai (Hunyuan3D v2 / TRELLIS / TripoSR)</option>
                  <option value="meshy">Meshy API (Text & Image to 3D)</option>
                  <option value="tripo">Tripo3D API v2</option>
                </select>
              </div>

              {settings.organicProvider === 'fal' && (
                <div>
                  <div className="field-label">Modelo en fal.ai</div>
                  <select
                    id="fal-model-select"
                    className="select-input"
                    value={settings.falModel}
                    onChange={(e) => onUpdateSettings({ falModel: e.target.value as FalModelId })}
                  >
                    <option value="fal-ai/hunyuan3d/v2">Hunyuan3D v2 (Alta fidelidad)</option>
                    <option value="fal-ai/trellis">TRELLIS (Excelente topología)</option>
                    <option value="fal-ai/triposr">TripoSR (Ultra rápido)</option>
                  </select>
                </div>
              )}

              <div>
                <div className="field-label">
                  <span>Imagen de referencia (Imagen → 3D)</span>
                  {organicImage && (
                    <button
                      className="btn btn-sm btn-ghost"
                      style={{ height: 22, padding: '0 6px' }}
                      onClick={() => setOrganicImage(undefined)}
                    >
                      Quitar
                    </button>
                  )}
                </div>
                <input
                  ref={organicImgInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) await handleOrganicImageFile(f);
                    e.target.value = '';
                  }}
                />
                <div
                  id="organic-image-dropzone"
                  className={`dropzone ${isDraggingImage ? 'dragging' : ''}`}
                  onClick={() => organicImgInputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingImage(true);
                  }}
                  onDragLeave={() => setIsDraggingImage(false)}
                  onDrop={async (e) => {
                    e.preventDefault();
                    setIsDraggingImage(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) await handleOrganicImageFile(file);
                  }}
                >
                  {organicImage ? (
                    <img src={organicImage} alt="Imagen cargada" className="dropzone-preview" />
                  ) : (
                    <>
                      <ImagePlus size={22} />
                      <div style={{ fontSize: 12, fontWeight: 500 }}>
                        Arrastrá una foto o hacé clic para subir
                      </div>
                      <span className="helper-text">PNG, JPG o WebP con fondo limpio</span>
                    </>
                  )}
                </div>
              </div>

              <div>
                <div className="field-label">Prompt de texto (Texto → 3D)</div>
                <textarea
                  id="organic-prompt-input"
                  className="textarea-input"
                  placeholder="Ej: Miniatura estilizada de un zorro astronauta sentado sobre una roca, estilo escultura para impresión 3D..."
                  value={organicPrompt}
                  onChange={(e) => setOrganicPrompt(e.target.value)}
                  disabled={isGenerating}
                />
                <p className="helper-text" style={{ marginTop: 5 }}>
                  Consejo: si cargás una imagen con fondo liso, la geometría suele salir mucho más fiel que solo con texto.
                </p>
              </div>

              {!hasOrganicKey ? (
                <button id="btn-configure-organic-key" className="btn btn-block" onClick={onOpenSettings}>
                  <KeyRound size={14} />
                  Configurar API Key ({settings.organicProvider.toUpperCase()})
                </button>
              ) : (
                <button
                  id="btn-generate-organic"
                  className="btn btn-primary btn-block"
                  disabled={isGenerating || (!organicImage && !organicPrompt.trim())}
                  onClick={() => onGenerateOrganicAI(organicPrompt, organicImage)}
                >
                  <Sparkles size={14} />
                  {isGenerating ? 'Generando malla 3D...' : 'Generar Modelo 3D'}
                </button>
              )}

              {isGenerating && (
                <div className="progress-box">
                  <div style={{ fontSize: 11.5, color: 'var(--text-primary)' }}>{generationStatus}</div>
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${generationPercent}%` }} />
                  </div>
                </div>
              )}
            </section>

            {/* Quick Local Mesh Import */}
            <section className="section-block">
              <h2 className="section-title">
                <Upload size={13} />
                Importar Modelo Existente
              </h2>
              <p className="helper-text">
                ¿Ya generaste un <code>.glb</code>, <code>.obj</code> o <code>.stl</code> en otro lado? Cargalo acá para repararlo, cortar la base plana y exportarlo a <code>.3mf</code>.
              </p>
              <input
                ref={localMeshInputRef}
                type="file"
                accept=".stl,.obj,.glb,.gltf"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onImportMeshFile(f);
                  e.target.value = '';
                }}
              />
              <button className="btn btn-block" onClick={() => localMeshInputRef.current?.click()}>
                <Upload size={14} />
                Cargar archivo .STL / .OBJ / .GLB
              </button>
            </section>
          </>
        )}

        {/* ================= PROJECT LIBRARY MODE ================= */}
        {mode === 'library' && (
          <section className="section-block">
            <div className="section-header">
              <h2 className="section-title">
                <FolderClock size={13} />
                Proyectos Guardados ({projects.length})
              </h2>
            </div>

            {projects.length === 0 ? (
              <p className="helper-text">
                Todavía no guardaste proyectos. Usá el botón <strong>Guardar</strong> en la barra superior para conservar tus modelos paramétricos u orgánicos localmente.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {projects.map((proj) => (
                  <div key={proj.id} className="project-item">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontWeight: 600,
                          fontSize: 12.5,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {proj.name}
                      </div>
                      <div className="helper-text mono" style={{ fontSize: 10.5 }}>
                        {proj.source === 'parametric'
                          ? 'CAD'
                          : proj.source === 'organic'
                            ? 'IA 3D'
                            : 'Importado'}{' '}
                        · {proj.dimensionsLabel}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 5 }}>
                      <button
                        className="btn btn-sm"
                        onClick={() => onLoadProject(proj)}
                        title="Abrir proyecto"
                      >
                        Abrir
                      </button>
                      <button
                        className="btn btn-sm btn-ghost btn-icon"
                        onClick={() => onDeleteProject(proj.id)}
                        title="Eliminar"
                        aria-label={`Eliminar ${proj.name}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </aside>
  );
};
