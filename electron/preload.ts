import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('forma3d', {
  isDesktop: true,
  platform: process.platform,
  saveBinaryFile: (options: {
    defaultName: string;
    extension: 'stl' | '3mf' | 'obj';
    data: Uint8Array;
  }) => ipcRenderer.invoke('forma3d:save-binary', options),
  openPathInOS: (filePath: string) => ipcRenderer.invoke('forma3d:open-path', filePath),
  loadSettings: () => ipcRenderer.invoke('forma3d:load-settings'),
  saveSettings: (settings: unknown) => ipcRenderer.invoke('forma3d:save-settings', settings),
  listProjects: () => ipcRenderer.invoke('forma3d:list-projects'),
  saveProject: (project: unknown) => ipcRenderer.invoke('forma3d:save-project', project),
  deleteProject: (id: string) => ipcRenderer.invoke('forma3d:delete-project', id),
  httpFetch: (request: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    responseType?: 'json' | 'text' | 'arraybuffer';
  }) => ipcRenderer.invoke('forma3d:http-fetch', request),
});
