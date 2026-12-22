export type StudioMode = 'parametric' | 'organic' | 'library';

export type ViewportDisplayMode = 'solid' | 'wireframe' | 'overhang' | 'xray';

export type CameraPreset = 'iso' | 'front' | 'top' | 'side' | 'fit';

export type ParametricProvider = 'gemini' | 'openai' | 'anthropic';

export type OrganicProvider = 'fal' | 'meshy' | 'tripo';

export type FalModelId =
  | 'fal-ai/hunyuan3d/v2'
  | 'fal-ai/trellis'
  | 'fal-ai/triposr';

export type FilamentMaterialId = 'pla' | 'petg' | 'abs' | 'tpu';

export interface FilamentMaterial {
  id: FilamentMaterialId;
  name: string;
  densityGPerCm3: number;
  defaultCostPerKgUsd: number;
  nozzleTempC: number;
  bedTempC: number;
}

export interface PrinterPreset {
  id: string;
  name: string;
  bedX: number; // mm
  bedY: number; // mm
  bedZ: number; // mm
}

export interface CadParameter {
  name: string;
  label: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  unit?: string;
}

export interface ParametricTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  params: CadParameter[];
  code: string;
}

export interface MeshMetrics {
  triangleCount: number;
  vertexCount: number;
  sizeX: number; // mm
  sizeY: number; // mm
  sizeZ: number; // mm
  minZ: number;  // mm
  maxZ: number;  // mm
  volumeCm3: number;
  surfaceAreaCm2: number;
  isWatertight: boolean;
  openEdgeCount: number;
  nonManifoldEdgeCount: number;
  overhangPercent: number;
  overhangFaceCount: number;
  fitsInBed: boolean;
  estimatedWeightG: number;
  estimatedCostUsd: number;
}

export interface AppSettings {
  // Parametric LLM providers
  parametricProvider: ParametricProvider;
  geminiApiKey: string;
  geminiModel: string;
  openaiApiKey: string;
  openaiModel: string;
  anthropicApiKey: string;
  anthropicModel: string;

  // Organic 3D providers
  organicProvider: OrganicProvider;
  falApiKey: string;
  falModel: FalModelId;
  meshyApiKey: string;
  tripoApiKey: string;

  // Printer & Material
  printerPresetId: string;
  customBedX: number;
  customBedY: number;
  customBedZ: number;
  materialId: FilamentMaterialId;
  infillPercent: number;
  filamentCostPerKgUsd: number;
  overhangAngleDeg: number;
}

export interface SavedProject {
  id: string;
  name: string;
  source: 'parametric' | 'organic' | 'imported';
  createdAt: string;
  updatedAt: string;
  prompt?: string;
  provider?: string;
  // For parametric models
  cadCode?: string;
  cadParams?: CadParameter[];
  cadValues?: Record<string, number>;
  // For organic / imported models (base64 binary STL)
  stlBase64?: string;
  // Summary snapshot
  dimensionsLabel: string;
  triangleCount: number;
}

export interface ToastMessage {
  id: string;
  type: 'info' | 'success' | 'warning' | 'error';
  title: string;
  detail?: string;
}

export interface ElectronBridge {
  isDesktop: boolean;
  platform: string;
  saveBinaryFile: (options: {
    defaultName: string;
    extension: 'stl' | '3mf' | 'obj';
    data: Uint8Array;
  }) => Promise<{ canceled: boolean; filePath?: string }>;
  openPathInOS: (filePath: string) => Promise<{ ok: boolean; error?: string }>;
  loadSettings: () => Promise<Partial<AppSettings> | null>;
  saveSettings: (settings: AppSettings) => Promise<void>;
  listProjects: () => Promise<SavedProject[]>;
  saveProject: (project: SavedProject) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  httpFetch: (request: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    responseType?: 'json' | 'text' | 'arraybuffer';
  }) => Promise<{
    ok: boolean;
    status: number;
    statusText: string;
    data?: unknown;
    base64?: string;
    text?: string;
  }>;
}

declare global {
  interface Window {
    forma3d?: ElectronBridge;
  }
}
