import React, { useRef } from 'react';
import {
  Box,
  Download,
  Flame,
  FolderOpen,
  Grid,
  Save,
  Scan,
  Settings,
} from 'lucide-react';
import type { AppSettings, ViewportDisplayMode } from '../types';
import { PRINTER_PRESETS } from '../constants/presets';

interface TopBarProps {
  modelName: string;
  onModelNameChange: (name: string) => void;
  displayMode: ViewportDisplayMode;
  onDisplayModeChange: (mode: ViewportDisplayMode) => void;
  settings: AppSettings;
  onPrinterPresetChange: (presetId: string) => void;
  onImportFile: (file: File) => void;
  onSaveProject: () => void;
  onExportQuick3MF: () => void;
  onOpenSettings: () => void;
  hasGeometry: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  modelName,
  onModelNameChange,
  displayMode,
  onDisplayModeChange,
  settings,
  onPrinterPresetChange,
  onImportFile,
  onSaveProject,
  onExportQuick3MF,
  onOpenSettings,
  hasGeometry,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand-group">
          <img src="./icon.png" alt="Forma3D" className="brand-icon" />
          <div>
            <h1 className="brand-title">Forma3D</h1>
            <div className="brand-tag">Estudio Print-Ready</div>
          </div>
        </div>

        <input
          id="model-name-input"
          className="model-name-input"
          type="text"
          value={modelName}
          onChange={(e) => onModelNameChange(e.target.value)}
          aria-label="Nombre del modelo"
          placeholder="Nombre de la pieza..."
        />
      </div>

      <div className="topbar-center">
        <div className="segmented-control" role="tablist" aria-label="Modo de visualización 3D">
          <button
            id="view-solid"
            className={`segmented-btn ${displayMode === 'solid' ? 'active' : ''}`}
            onClick={() => onDisplayModeChange('solid')}
            title="Vista sólida"
          >
            <Box size={13} />
            Sólido
          </button>
          <button
            id="view-overhang"
            className={`segmented-btn ${displayMode === 'overhang' ? 'active accent-active' : ''}`}
            onClick={() => onDisplayModeChange('overhang')}
            title="Mapa de calor de voladizos"
          >
            <Flame size={13} />
            Voladizos
          </button>
          <button
            id="view-wireframe"
            className={`segmented-btn ${displayMode === 'wireframe' ? 'active' : ''}`}
            onClick={() => onDisplayModeChange('wireframe')}
            title="Malla de triángulos"
          >
            <Grid size={13} />
            Malla
          </button>
          <button
            id="view-xray"
            className={`segmented-btn ${displayMode === 'xray' ? 'active' : ''}`}
            onClick={() => onDisplayModeChange('xray')}
            title="Vista translúcida"
          >
            <Scan size={13} />
            Rayos X
          </button>
        </div>

        <select
          id="printer-preset-select"
          className="select-input"
          style={{ width: 218 }}
          value={settings.printerPresetId}
          onChange={(e) => onPrinterPresetChange(e.target.value)}
          aria-label="Impresora 3D activa"
        >
          {PRINTER_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      <div className="topbar-right">
        <input
          ref={fileInputRef}
          type="file"
          accept=".stl,.obj,.glb,.gltf"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onImportFile(file);
            e.target.value = '';
          }}
        />
        <button
          id="btn-import-mesh"
          className="btn btn-sm"
          onClick={() => fileInputRef.current?.click()}
          title="Importar archivo .STL, .OBJ o .GLB"
        >
          <FolderOpen size={14} />
          Importar
        </button>

        <button
          id="btn-save-project"
          className="btn btn-sm"
          disabled={!hasGeometry}
          onClick={onSaveProject}
          title="Guardar en Biblioteca local"
        >
          <Save size={14} />
          Guardar
        </button>

        <button
          id="btn-export-quick-3mf"
          className="btn btn-sm btn-primary"
          disabled={!hasGeometry}
          onClick={onExportQuick3MF}
          title="Exportar archivo .3MF listo para el slicer"
        >
          <Download size={14} />
          Exportar .3MF
        </button>

        <button
          id="btn-open-settings"
          className="btn btn-sm btn-icon"
          onClick={onOpenSettings}
          title="Ajustes y API Keys"
          aria-label="Ajustes"
        >
          <Settings size={15} />
        </button>
      </div>
    </header>
  );
};
