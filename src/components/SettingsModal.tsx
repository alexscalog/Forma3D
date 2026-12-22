import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Printer, X } from 'lucide-react';
import type { AppSettings, FalModelId, OrganicProvider, ParametricProvider } from '../types';
import { PRINTER_PRESETS } from '../constants/presets';

interface SettingsModalProps {
  settings: AppSettings;
  onSave: (next: AppSettings) => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ settings, onSave, onClose }) => {
  const [draft, setDraft] = useState<AppSettings>({ ...settings });
  const [tab, setTab] = useState<'apis' | 'printer'>('apis');
  const [showKeys, setShowKeys] = useState(false);

  const patch = (p: Partial<AppSettings>) => setDraft((prev) => ({ ...prev, ...p }));

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-window" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-header">
          <h2 className="modal-title">Ajustes de Forma3D</h2>
          <button className="btn btn-sm btn-ghost btn-icon" onClick={onClose} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: '10px 18px 0' }}>
          <div className="segmented-control">
            <button
              className={`segmented-btn ${tab === 'apis' ? 'active accent-active' : ''}`}
              onClick={() => setTab('apis')}
            >
              <KeyRound size={13} />
              APIs de Inteligencia Artificial
            </button>
            <button
              className={`segmented-btn ${tab === 'printer' ? 'active accent-active' : ''}`}
              onClick={() => setTab('printer')}
            >
              <Printer size={13} />
              Impresora y Filamento
            </button>
          </div>
        </div>

        <div className="modal-body">
          {tab === 'apis' && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <p className="helper-text">
                  Tus API keys se guardan únicamente en tu computadora y nunca se comparten con terceros.
                </p>
                <button className="btn btn-sm btn-ghost" onClick={() => setShowKeys((v) => !v)}>
                  {showKeys ? <EyeOff size={13} /> : <Eye size={13} />}
                  {showKeys ? 'Ocultar' : 'Mostrar'}
                </button>
              </div>

              {/* Parametric LLM Keys */}
              <div className="section-block">
                <h3 className="section-title">Modo Técnico / CAD Paramétrico (Medidas exactas)</h3>

                <div>
                  <div className="field-label">Proveedor activo</div>
                  <select
                    className="select-input"
                    value={draft.parametricProvider}
                    onChange={(e) => patch({ parametricProvider: e.target.value as ParametricProvider })}
                  >
                    <option value="gemini">Google Gemini (Recomendado)</option>
                    <option value="openai">OpenAI (GPT-4.1 / GPT-4o)</option>
                    <option value="anthropic">Anthropic (Claude Sonnet)</option>
                  </select>
                </div>

                <div className="row-2">
                  <div>
                    <div className="field-label">Gemini API Key</div>
                    <input
                      type={showKeys ? 'text' : 'password'}
                      className="text-input mono"
                      placeholder="AIza..."
                      value={draft.geminiApiKey}
                      onChange={(e) => patch({ geminiApiKey: e.target.value })}
                    />
                  </div>
                  <div>
                    <div className="field-label">Modelo Gemini</div>
                    <input
                      type="text"
                      className="text-input mono"
                      value={draft.geminiModel}
                      onChange={(e) => patch({ geminiModel: e.target.value })}
                    />
                  </div>
                </div>

                <div className="row-2">
                  <div>
                    <div className="field-label">OpenAI API Key</div>
                    <input
                      type={showKeys ? 'text' : 'password'}
                      className="text-input mono"
                      placeholder="sk-..."
                      value={draft.openaiApiKey}
                      onChange={(e) => patch({ openaiApiKey: e.target.value })}
                    />
                  </div>
                  <div>
                    <div className="field-label">Modelo OpenAI</div>
                    <input
                      type="text"
                      className="text-input mono"
                      value={draft.openaiModel}
                      onChange={(e) => patch({ openaiModel: e.target.value })}
                    />
                  </div>
                </div>

                <div className="row-2">
                  <div>
                    <div className="field-label">Anthropic API Key</div>
                    <input
                      type={showKeys ? 'text' : 'password'}
                      className="text-input mono"
                      placeholder="sk-ant-..."
                      value={draft.anthropicApiKey}
                      onChange={(e) => patch({ anthropicApiKey: e.target.value })}
                    />
                  </div>
                  <div>
                    <div className="field-label">Modelo Claude</div>
                    <input
                      type="text"
                      className="text-input mono"
                      value={draft.anthropicModel}
                      onChange={(e) => patch({ anthropicModel: e.target.value })}
                    />
                  </div>
                </div>
              </div>

              {/* Organic 3D APIs */}
              <div className="section-block">
                <h3 className="section-title">Modo Orgánico (Imagen → 3D / Prompt → 3D)</h3>

                <div className="row-2">
                  <div>
                    <div className="field-label">Proveedor activo</div>
                    <select
                      className="select-input"
                      value={draft.organicProvider}
                      onChange={(e) => patch({ organicProvider: e.target.value as OrganicProvider })}
                    >
                      <option value="fal">fal.ai (Hunyuan3D / TRELLIS / TripoSR)</option>
                      <option value="meshy">Meshy API</option>
                      <option value="tripo">Tripo3D API</option>
                    </select>
                  </div>
                  <div>
                    <div className="field-label">Modelo fal.ai</div>
                    <select
                      className="select-input"
                      value={draft.falModel}
                      onChange={(e) => patch({ falModel: e.target.value as FalModelId })}
                    >
                      <option value="fal-ai/hunyuan3d/v2">Hunyuan3D v2</option>
                      <option value="fal-ai/trellis">TRELLIS</option>
                      <option value="fal-ai/triposr">TripoSR</option>
                    </select>
                  </div>
                </div>

                <div>
                  <div className="field-label">fal.ai API Key</div>
                  <input
                    type={showKeys ? 'text' : 'password'}
                    className="text-input mono"
                    placeholder="xxxxxxxx-xxxx:xxxxxxxx..."
                    value={draft.falApiKey}
                    onChange={(e) => patch({ falApiKey: e.target.value })}
                  />
                </div>

                <div className="row-2">
                  <div>
                    <div className="field-label">Meshy API Key</div>
                    <input
                      type={showKeys ? 'text' : 'password'}
                      className="text-input mono"
                      placeholder="msy_..."
                      value={draft.meshyApiKey}
                      onChange={(e) => patch({ meshyApiKey: e.target.value })}
                    />
                  </div>
                  <div>
                    <div className="field-label">Tripo3D API Key</div>
                    <input
                      type={showKeys ? 'text' : 'password'}
                      className="text-input mono"
                      placeholder="tsk_..."
                      value={draft.tripoApiKey}
                      onChange={(e) => patch({ tripoApiKey: e.target.value })}
                    />
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === 'printer' && (
            <div className="section-block">
              <h3 className="section-title">Cama de Impresión y Parámetros</h3>

              <div>
                <div className="field-label">Perfil de impresora</div>
                <select
                  className="select-input"
                  value={draft.printerPresetId}
                  onChange={(e) => patch({ printerPresetId: e.target.value })}
                >
                  {PRINTER_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              {draft.printerPresetId === 'custom' && (
                <div className="dim-grid">
                  <div className="dim-field">
                    <span className="dim-tag">Cama X (mm)</span>
                    <input
                      className="dim-input"
                      type="number"
                      min={80}
                      max={600}
                      value={draft.customBedX}
                      onChange={(e) => patch({ customBedX: Number(e.target.value) })}
                    />
                  </div>
                  <div className="dim-field">
                    <span className="dim-tag">Cama Y (mm)</span>
                    <input
                      className="dim-input"
                      type="number"
                      min={80}
                      max={600}
                      value={draft.customBedY}
                      onChange={(e) => patch({ customBedY: Number(e.target.value) })}
                    />
                  </div>
                  <div className="dim-field">
                    <span className="dim-tag">Altura Z (mm)</span>
                    <input
                      className="dim-input"
                      type="number"
                      min={80}
                      max={700}
                      value={draft.customBedZ}
                      onChange={(e) => patch({ customBedZ: Number(e.target.value) })}
                    />
                  </div>
                </div>
              )}

              <div className="row-2">
                <div>
                  <div className="field-label">Costo filamento (US$ / kg)</div>
                  <input
                    className="text-input mono"
                    type="number"
                    min={1}
                    max={200}
                    step={1}
                    value={draft.filamentCostPerKgUsd}
                    onChange={(e) => patch({ filamentCostPerKgUsd: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <div className="field-label">Ángulo alerta voladizos (°)</div>
                  <input
                    className="text-input mono"
                    type="number"
                    min={25}
                    max={75}
                    step={5}
                    value={draft.overhangAngleDeg}
                    onChange={(e) => patch({ overhangAngleDeg: Number(e.target.value) })}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button
            id="btn-save-settings"
            className="btn btn-primary"
            onClick={() => {
              onSave(draft);
              onClose();
            }}
          >
            Guardar ajustes
          </button>
        </div>
      </div>
    </div>
  );
};
