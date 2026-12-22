import type { AppSettings, FilamentMaterial, PrinterPreset } from '../types';

export const PRINTER_PRESETS: PrinterPreset[] = [
  { id: 'bambu-a1', name: 'Bambu Lab A1 / P1 / X1 (256×256×256)', bedX: 256, bedY: 256, bedZ: 256 },
  { id: 'bambu-a1-mini', name: 'Bambu Lab A1 Mini (180×180×180)', bedX: 180, bedY: 180, bedZ: 180 },
  { id: 'ender3', name: 'Creality Ender 3 / K1 (220×220×250)', bedX: 220, bedY: 220, bedZ: 250 },
  { id: 'prusa-mk4', name: 'Prusa MK4 / Core One (250×210×220)', bedX: 250, bedY: 210, bedZ: 220 },
  { id: 'large-300', name: 'Formato Grande (300×300×350)', bedX: 300, bedY: 300, bedZ: 350 },
  { id: 'custom', name: 'Personalizada', bedX: 220, bedY: 220, bedZ: 250 },
];

export const FILAMENT_MATERIALS: FilamentMaterial[] = [
  { id: 'pla', name: 'PLA', densityGPerCm3: 1.24, defaultCostPerKgUsd: 20, nozzleTempC: 210, bedTempC: 60 },
  { id: 'petg', name: 'PETG', densityGPerCm3: 1.27, defaultCostPerKgUsd: 24, nozzleTempC: 240, bedTempC: 75 },
  { id: 'abs', name: 'ABS / ASA', densityGPerCm3: 1.04, defaultCostPerKgUsd: 25, nozzleTempC: 255, bedTempC: 100 },
  { id: 'tpu', name: 'TPU 95A', densityGPerCm3: 1.21, defaultCostPerKgUsd: 32, nozzleTempC: 225, bedTempC: 50 },
];

export const DEFAULT_SETTINGS: AppSettings = {
  parametricProvider: 'gemini',
  geminiApiKey: '',
  geminiModel: 'gemini-2.5-flash',
  openaiApiKey: '',
  openaiModel: 'gpt-4.1-mini',
  anthropicApiKey: '',
  anthropicModel: 'claude-sonnet-4-20250514',

  organicProvider: 'fal',
  falApiKey: '',
  falModel: 'fal-ai/hunyuan3d/v2',
  meshyApiKey: '',
  tripoApiKey: '',

  printerPresetId: 'bambu-a1',
  customBedX: 220,
  customBedY: 220,
  customBedZ: 250,
  materialId: 'pla',
  infillPercent: 20,
  filamentCostPerKgUsd: 20,
  overhangAngleDeg: 45,
};

export function getActiveBed(settings: AppSettings): { bedX: number; bedY: number; bedZ: number; name: string } {
  if (settings.printerPresetId === 'custom') {
    return {
      bedX: Math.max(50, settings.customBedX || 220),
      bedY: Math.max(50, settings.customBedY || 220),
      bedZ: Math.max(50, settings.customBedZ || 250),
      name: `Personalizada (${settings.customBedX}×${settings.customBedY}×${settings.customBedZ})`,
    };
  }
  const found = PRINTER_PRESETS.find((p) => p.id === settings.printerPresetId) ?? PRINTER_PRESETS[0];
  return { bedX: found.bedX, bedY: found.bedY, bedZ: found.bedZ, name: found.name };
}

export function getActiveMaterial(settings: AppSettings): FilamentMaterial {
  return FILAMENT_MATERIALS.find((m) => m.id === settings.materialId) ?? FILAMENT_MATERIALS[0];
}
