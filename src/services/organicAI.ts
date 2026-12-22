import * as THREE from 'three';
import type { AppSettings } from '../types';
import { loadMeshFromBuffer } from '../engine/mesh/loaders';
import { apiFetch } from './apiClient';

export interface OrganicGenerationRequest {
  prompt: string;
  imageDataUrl?: string;
  onProgress?: (status: string, percent?: number) => void;
}

export interface OrganicGenerationResult {
  geometry: THREE.BufferGeometry;
  providerLabel: string;
  autoScaledFromMeters: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function downloadAndParseModel(
  url: string,
  filenameHint: string,
  providerLabel: string,
  onProgress?: (status: string, percent?: number) => void
): Promise<OrganicGenerationResult> {
  onProgress?.('Descargando malla 3D generada...', 92);
  const res = await apiFetch({ url, method: 'GET', responseType: 'arraybuffer' });
  if (!res.ok || !res.buffer) {
    throw new Error(`No se pudo descargar el archivo 3D (HTTP ${res.status}).`);
  }
  onProgress?.('Normalizando escala a milímetros y orientando sobre la cama...', 97);
  const loaded = await loadMeshFromBuffer(res.buffer, filenameHint);
  return {
    geometry: loaded.geometry,
    providerLabel,
    autoScaledFromMeters: loaded.autoScaledFromMeters,
  };
}

/**
 * fal.ai connector supporting Hunyuan3D v2, TRELLIS, and TripoSR.
 * If only a text prompt is given, automatically generates a clean studio reference image via Flux Schnell first,
 * then converts that image to a high-detail 3D mesh.
 */
async function generateWithFal(
  settings: AppSettings,
  req: OrganicGenerationRequest
): Promise<OrganicGenerationResult> {
  const key = settings.falApiKey.trim();
  if (!key) {
    throw new Error('Configurá tu API key de fal.ai en Ajustes para generar modelos orgánicos 3D.');
  }

  const headers = {
    Authorization: `Key ${key}`,
    'Content-Type': 'application/json',
  };

  let imageUrl = req.imageDataUrl;

  if (!imageUrl) {
    if (!req.prompt.trim()) {
      throw new Error('Subí una imagen o escribí un prompt para generar el modelo 3D.');
    }
    req.onProgress?.('Generando imagen de referencia en estudio (Flux)...', 15);
    const imgRes = await apiFetch<{ images?: Array<{ url: string }>; detail?: string }>({
      url: 'https://fal.run/fal-ai/flux/schnell',
      method: 'POST',
      headers,
      body: JSON.stringify({
        prompt: `${req.prompt.trim()}, single isolated 3D printable object, neutral clean studio background, soft even lighting, centered full body view, high geometric detail`,
        image_size: 'square_hd',
        num_images: 1,
      }),
    });
    if (!imgRes.ok || !imgRes.data?.images?.[0]?.url) {
      throw new Error(imgRes.data?.detail || `Error al generar imagen base en fal.ai (HTTP ${imgRes.status}).`);
    }
    imageUrl = imgRes.data.images[0].url;
  }

  const modelId = settings.falModel || 'fal-ai/hunyuan3d/v2';
  req.onProgress?.(`Enviando a ${modelId} (cola de generación 3D)...`, 30);

  const payload: Record<string, unknown> =
    modelId === 'fal-ai/hunyuan3d/v2'
      ? { input_image_url: imageUrl, textured_mesh: false }
      : { image_url: imageUrl };

  const submitRes = await apiFetch<{
    request_id?: string;
    status_url?: string;
    response_url?: string;
    detail?: string;
  }>({
    url: `https://queue.fal.run/${modelId}`,
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!submitRes.ok || !submitRes.data?.status_url || !submitRes.data?.response_url) {
    throw new Error(
      submitRes.data?.detail || `No se pudo iniciar la tarea en fal.ai (HTTP ${submitRes.status}).`
    );
  }

  const { status_url, response_url } = submitRes.data;

  // Poll until completed (up to 4 minutes)
  for (let attempt = 0; attempt < 120; attempt++) {
    await sleep(2000);
    const st = await apiFetch<{ status?: string; queue_position?: number }>({
      url: status_url,
      method: 'GET',
      headers: { Authorization: `Key ${key}` },
    });

    const state = st.data?.status;
    if (state === 'COMPLETED') break;
    if (state === 'FAILED') {
      throw new Error('La generación 3D en fal.ai falló. Probá con otra imagen o modelo.');
    }

    const pct = Math.min(88, 35 + Math.round((attempt / 45) * 50));
    req.onProgress?.(
      state === 'IN_QUEUE'
        ? `En cola de fal.ai (posición ${st.data?.queue_position ?? '?'})...`
        : 'Reconstruyendo geometría 3D...',
      pct
    );
  }

  const resultRes = await apiFetch<{
    model_mesh?: { url?: string };
    mesh?: { url?: string };
    model_glb?: { url?: string };
  }>({
    url: response_url,
    method: 'GET',
    headers: { Authorization: `Key ${key}` },
  });

  const glbUrl =
    resultRes.data?.model_mesh?.url ||
    resultRes.data?.mesh?.url ||
    resultRes.data?.model_glb?.url;

  if (!glbUrl) {
    throw new Error('fal.ai completó la tarea pero no devolvió una URL de malla 3D.');
  }

  const ext = glbUrl.toLowerCase().includes('.obj') ? 'model.obj' : 'model.glb';
  return downloadAndParseModel(glbUrl, ext, `fal.ai (${modelId})`, req.onProgress);
}

/**
 * Meshy API connector (Text-to-3D v2 and Image-to-3D v1).
 */
async function generateWithMeshy(
  settings: AppSettings,
  req: OrganicGenerationRequest
): Promise<OrganicGenerationResult> {
  const key = settings.meshyApiKey.trim();
  if (!key) {
    throw new Error('Configurá tu API key de Meshy en Ajustes para generar modelos orgánicos 3D.');
  }

  const headers = {
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
  };

  const isImage = Boolean(req.imageDataUrl);
  const endpoint = isImage
    ? 'https://api.meshy.ai/openapi/v1/image-to-3d'
    : 'https://api.meshy.ai/openapi/v2/text-to-3d';

  const body = isImage
    ? {
        image_url: req.imageDataUrl,
        ai_model: 'meshy-4',
        topology: 'triangle',
        should_remesh: true,
      }
    : {
        mode: 'preview',
        prompt: req.prompt.trim(),
        ai_model: 'meshy-4',
        topology: 'triangle',
      };

  req.onProgress?.('Enviando solicitud a Meshy...', 15);
  const createRes = await apiFetch<{ result?: string; message?: string }>({
    url: endpoint,
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  if (!createRes.ok || !createRes.data?.result) {
    throw new Error(createRes.data?.message || `Error Meshy HTTP ${createRes.status}: ${createRes.text?.slice(0, 180)}`);
  }

  const taskId = createRes.data.result;
  const pollUrl = `${endpoint}/${encodeURIComponent(taskId)}`;

  for (let attempt = 0; attempt < 150; attempt++) {
    await sleep(2500);
    const poll = await apiFetch<{
      status?: string;
      progress?: number;
      model_urls?: { glb?: string; obj?: string };
      task_error?: { message?: string };
    }>({
      url: pollUrl,
      method: 'GET',
      headers: { Authorization: `Bearer ${key}` },
    });

    const status = poll.data?.status;
    if (status === 'SUCCEEDED') {
      const url = poll.data?.model_urls?.glb || poll.data?.model_urls?.obj;
      if (!url) throw new Error('Meshy finalizó sin devolver archivo GLB/OBJ.');
      const hint = poll.data?.model_urls?.glb ? 'meshy.glb' : 'meshy.obj';
      return downloadAndParseModel(url, hint, 'Meshy API', req.onProgress);
    }
    if (status === 'FAILED' || status === 'EXPIRED') {
      throw new Error(poll.data?.task_error?.message || 'La tarea de Meshy falló.');
    }

    const pct = Math.max(20, Math.min(89, poll.data?.progress ?? 25));
    req.onProgress?.(`Meshy generando modelo 3D (${pct}%)...`, pct);
  }

  throw new Error('Tiempo de espera agotado con Meshy.');
}

/**
 * Tripo3D OpenAPI v2 connector (Text-to-3D & Image-to-3D).
 */
async function generateWithTripo(
  settings: AppSettings,
  req: OrganicGenerationRequest
): Promise<OrganicGenerationResult> {
  const key = settings.tripoApiKey.trim();
  if (!key) {
    throw new Error('Configurá tu API key de Tripo3D en Ajustes para generar modelos orgánicos 3D.');
  }

  const headers = {
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
  };

  let taskPayload: Record<string, unknown>;
  if (req.imageDataUrl) {
    // Extract raw base64 and file type for Tripo image_to_model
    const match = req.imageDataUrl.match(/^data:image\/([^;]+);base64,(.+)$/);
    if (!match) throw new Error('Formato de imagen no válido para Tripo3D.');
    const imgType = match[1] === 'jpeg' ? 'jpg' : match[1];
    taskPayload = {
      type: 'image_to_model',
      file: { type: imgType, url: req.imageDataUrl },
    };
  } else {
    if (!req.prompt.trim()) throw new Error('Escribí un prompt o cargá una imagen para Tripo3D.');
    taskPayload = {
      type: 'text_to_model',
      prompt: req.prompt.trim(),
    };
  }

  req.onProgress?.('Creando tarea en Tripo3D...', 15);
  const createRes = await apiFetch<{
    code?: number;
    message?: string;
    data?: { task_id?: string };
  }>({
    url: 'https://api.tripo3d.ai/v2/openapi/task',
    method: 'POST',
    headers,
    body: JSON.stringify(taskPayload),
  });

  if (!createRes.ok || !createRes.data?.data?.task_id) {
    throw new Error(createRes.data?.message || `Error Tripo3D HTTP ${createRes.status}`);
  }

  const taskId = createRes.data.data.task_id;
  for (let attempt = 0; attempt < 150; attempt++) {
    await sleep(2000);
    const poll = await apiFetch<{
      data?: {
        status?: string;
        progress?: number;
        output?: { model?: string; pbr_model?: string };
      };
    }>({
      url: `https://api.tripo3d.ai/v2/openapi/task/${encodeURIComponent(taskId)}`,
      method: 'GET',
      headers: { Authorization: `Bearer ${key}` },
    });

    const d = poll.data?.data;
    if (d?.status === 'success') {
      const modelUrl = d.output?.model || d.output?.pbr_model;
      if (!modelUrl) throw new Error('Tripo3D finalizó sin URL de modelo.');
      return downloadAndParseModel(modelUrl, 'tripo.glb', 'Tripo3D API', req.onProgress);
    }
    if (d?.status === 'failed' || d?.status === 'cancelled') {
      throw new Error('La generación en Tripo3D falló o fue cancelada.');
    }

    const pct = Math.max(20, Math.min(89, d?.progress ?? 30));
    req.onProgress?.(`Tripo3D generando geometría (${pct}%)...`, pct);
  }

  throw new Error('Tiempo de espera agotado con Tripo3D.');
}

export async function generateOrganicWithAI(
  settings: AppSettings,
  req: OrganicGenerationRequest
): Promise<OrganicGenerationResult> {
  if (settings.organicProvider === 'meshy') {
    return generateWithMeshy(settings, req);
  }
  if (settings.organicProvider === 'tripo') {
    return generateWithTripo(settings, req);
  }
  return generateWithFal(settings, req);
}
