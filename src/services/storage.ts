import type { AppSettings, SavedProject } from '../types';
import { DEFAULT_SETTINGS } from '../constants/presets';

const SETTINGS_KEY = 'forma3d.settings.v1';
const PROJECTS_KEY = 'forma3d.projects.v1';

export async function loadSettings(): Promise<AppSettings> {
  try {
    if (window.forma3d?.loadSettings) {
      const disk = await window.forma3d.loadSettings();
      return { ...DEFAULT_SETTINGS, ...(disk ?? {}) };
    }
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  if (window.forma3d?.saveSettings) {
    await window.forma3d.saveSettings(settings);
    return;
  }
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export async function listProjects(): Promise<SavedProject[]> {
  try {
    if (window.forma3d?.listProjects) {
      return await window.forma3d.listProjects();
    }
    const raw = localStorage.getItem(PROJECTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedProject[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveProject(project: SavedProject): Promise<void> {
  if (window.forma3d?.saveProject) {
    await window.forma3d.saveProject(project);
    return;
  }
  const existing = await listProjects();
  const filtered = existing.filter((p) => p.id !== project.id);
  const updated = [project, ...filtered].slice(0, 30);
  localStorage.setItem(PROJECTS_KEY, JSON.stringify(updated));
}

export async function deleteProject(id: string): Promise<void> {
  if (window.forma3d?.deleteProject) {
    await window.forma3d.deleteProject(id);
    return;
  }
  const existing = await listProjects();
  const updated = existing.filter((p) => p.id !== id);
  localStorage.setItem(PROJECTS_KEY, JSON.stringify(updated));
}
