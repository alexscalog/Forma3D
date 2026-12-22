import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } from 'electron';
import * as fs from 'fs';
import * as path from 'path';

const isDev = !app.isPackaged && Boolean(process.env.VITE_DEV_SERVER_URL);

const SECRET_KEYS = [
  'geminiApiKey',
  'openaiApiKey',
  'anthropicApiKey',
  'falApiKey',
  'meshyApiKey',
  'tripoApiKey',
] as const;

function getSettingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json');
}

function getProjectsDir(): string {
  const dir = path.join(app.getPath('userData'), 'projects');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 680,
    title: 'Forma3D — Estudio de Impresión 3D',
    backgroundColor: '#0f1115',
    autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'dist', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

// ================= IPC HANDLERS =================

ipcMain.handle(
  'forma3d:save-binary',
  async (
    _event,
    options: { defaultName: string; extension: 'stl' | '3mf' | 'obj'; data: Uint8Array }
  ) => {
    const filterNames: Record<string, string> = {
      '3mf': 'Archivo 3MF para Impresión 3D',
      stl: 'Archivo STL Binario',
      obj: 'Malla Wavefront OBJ',
    };

    const res = await dialog.showSaveDialog({
      title: 'Exportar archivo para impresión 3D',
      defaultPath: path.join(app.getPath('documents'), options.defaultName),
      filters: [
        { name: filterNames[options.extension] || 'Modelo 3D', extensions: [options.extension] },
        { name: 'Todos los archivos', extensions: ['*'] },
      ],
    });

    if (res.canceled || !res.filePath) {
      return { canceled: true };
    }

    fs.writeFileSync(res.filePath, Buffer.from(options.data));
    return { canceled: false, filePath: res.filePath };
  }
);

ipcMain.handle('forma3d:open-path', async (_event, filePath: string) => {
  try {
    const errMsg = await shell.openPath(filePath);
    if (errMsg) return { ok: false, error: errMsg };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle('forma3d:load-settings', async () => {
  const file = getSettingsPath();
  if (!fs.existsSync(file)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf-8')) as Record<string, unknown>;
    const canDecrypt = safeStorage.isEncryptionAvailable();
    for (const k of SECRET_KEYS) {
      const val = raw[k];
      if (typeof val === 'string' && val.startsWith('enc:') && canDecrypt) {
        try {
          raw[k] = safeStorage.decryptString(Buffer.from(val.slice(4), 'base64'));
        } catch {
          raw[k] = '';
        }
      }
    }
    return raw;
  } catch {
    return null;
  }
});

ipcMain.handle('forma3d:save-settings', async (_event, settings: Record<string, unknown>) => {
  const toStore: Record<string, unknown> = { ...settings };
  const canEncrypt = safeStorage.isEncryptionAvailable();
  for (const k of SECRET_KEYS) {
    const val = toStore[k];
    if (typeof val === 'string' && val.length > 0 && canEncrypt) {
      toStore[k] = 'enc:' + safeStorage.encryptString(val).toString('base64');
    }
  }
  fs.writeFileSync(getSettingsPath(), JSON.stringify(toStore, null, 2), 'utf-8');
});

ipcMain.handle('forma3d:list-projects', async () => {
  const dir = getProjectsDir();
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  const projects: Array<{ updatedAt?: string }> = [];
  for (const f of files) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf-8'));
      projects.push(data);
    } catch {
      // skip corrupt project file
    }
  }
  projects.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  return projects;
});

ipcMain.handle('forma3d:save-project', async (_event, project: { id: string }) => {
  const safeId = project.id.replace(/[^a-zA-Z0-9_-]/g, '');
  const target = path.join(getProjectsDir(), `${safeId}.json`);
  fs.writeFileSync(target, JSON.stringify(project), 'utf-8');
});

ipcMain.handle('forma3d:delete-project', async (_event, id: string) => {
  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '');
  const target = path.join(getProjectsDir(), `${safeId}.json`);
  if (fs.existsSync(target)) {
    fs.unlinkSync(target);
  }
});

ipcMain.handle(
  'forma3d:http-fetch',
  async (
    _event,
    request: {
      url: string;
      method?: string;
      headers?: Record<string, string>;
      body?: string;
      responseType?: 'json' | 'text' | 'arraybuffer';
    }
  ) => {
    const parsedUrl = new URL(request.url);
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      throw new Error('Protocolo HTTP no permitido.');
    }

    const res = await fetch(request.url, {
      method: request.method ?? 'GET',
      headers: request.headers,
      body: request.body,
    });

    const responseType = request.responseType ?? 'json';
    if (responseType === 'arraybuffer') {
      const ab = await res.arrayBuffer();
      return {
        ok: res.ok,
        status: res.status,
        statusText: res.statusText,
        base64: Buffer.from(ab).toString('base64'),
      };
    }

    const text = await res.text();
    if (responseType === 'text') {
      return { ok: res.ok, status: res.status, statusText: res.statusText, text };
    }

    let data: unknown;
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      // keep raw text
    }

    return { ok: res.ok, status: res.status, statusText: res.statusText, data, text };
  }
);

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
