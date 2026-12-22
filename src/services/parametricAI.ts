import type { AppSettings, CadParameter } from '../types';
import { evaluateCadScript } from '../engine/cad/evaluator';
import { apiFetch } from './apiClient';

export interface GeneratedParametricDesign {
  name: string;
  description: string;
  params: CadParameter[];
  code: string;
}

const SYSTEM_PROMPT = `Sos un ingeniero mecánico experto en diseño CAD paramétrico para impresión 3D FDM.
Tu tarea es generar un modelo 3D paramétrico en JavaScript usando la API \`cad\` de Forma3D (basada en Manifold-3D, coordenadas en MILÍMETROS, eje Z hacia arriba).

REGLAS DE IMPRESIÓN 3D:
- Todas las medidas están en milímetros (mm).
- Paredes mínimas >= 2 mm.
- Diseñá piezas sólidas, imprimibles con mínimos voladizos y base plana apoyada en Z=0.
- Respetá exactamente las dimensiones solicitadas por el usuario y exponé las dimensiones clave como parámetros ajustables (entre 3 y 7 parámetros numéricos).

API \`cad\` DISPONIBLE DENTRO DE \`function build(cad, p)\`:
- cad.box(w, d, h, centerXY = true) // caja apoyada en Z=0
- cad.roundedBox(w, d, h, radius = 3, segments = 24) // caja con esquinas redondeadas en XY, apoyada en Z=0
- cad.cylinder(radius, height, segments = 48, topRadius?) // cilindro apoyado en Z=0
- cad.cone(bottomRadius, topRadius, height, segments = 48)
- cad.sphere(radius, segments = 36)
- cad.tube(outerRadius, innerRadius, height, segments = 48)
- cad.slot(length, width, height, segments = 24) // ranura redondeada en XY
- cad.boltHole(diameter, depth, countersinkDia = 0, countersinkDepth = 0)
- cad.polygonExtrude(points2D, height, twistDeg = 0, scaleTop = [1, 1]) // points2D = [[x,y], ...]
- cad.revolve(points2D, segments = 48, angleDeg = 360) // revolución alrededor de Z (x >= 0)
- cad.union(...shapes) // acepta múltiples sólidos o arrays
- cad.subtract(base, ...cutters) // resta cutters a base
- cad.intersect(...shapes)
- cad.hull(...shapes)
- cad.translate(shape, x, y, z)
- cad.rotate(shape, rxDeg, ryDeg, rzDeg) // ángulos en grados
- cad.scale(shape, sx, sy?, sz?)
- cad.mirror(shape, nx, ny, nz)
- cad.linearArray(shape, count, dx, dy, dz)
- cad.polarArray(shape, count, radius, startAngleDeg = 0)
- cad.placeOnBed(shape)

RESPONDE ÚNICAMENTE CON UN OBJETO JSON VÁLIDO (sin markdown extra ni explicaciones fuera del JSON) con esta estructura exacta:
{
  "name": "Nombre corto en español",
  "description": "Descripción breve en español (1 oración)",
  "params": [
    { "name": "width", "label": "Ancho", "min": 20, "max": 180, "step": 1, "defaultValue": 60, "unit": "mm" }
  ],
  "code": "function build(cad, p) { ... return solid; }"
}`;

function extractJsonObject(raw: string): GeneratedParametricDesign {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1) {
    throw new Error('La IA no devolvió un JSON válido con el diseño CAD.');
  }
  const parsed = JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Partial<GeneratedParametricDesign>;
  if (!parsed.code || typeof parsed.code !== 'string') {
    throw new Error('La respuesta de la IA no incluye código CAD válido.');
  }
  const params: CadParameter[] = Array.isArray(parsed.params)
    ? parsed.params
        .filter((p) => p && typeof p.name === 'string' && typeof p.defaultValue === 'number')
        .map((p) => ({
          name: p.name,
          label: p.label || p.name,
          min: Number.isFinite(p.min) ? p.min : Math.max(0.5, p.defaultValue * 0.25),
          max: Number.isFinite(p.max) ? p.max : Math.max(p.defaultValue * 2, p.defaultValue + 20),
          step: Number.isFinite(p.step) && p.step > 0 ? p.step : 1,
          defaultValue: p.defaultValue,
          unit: p.unit ?? 'mm',
        }))
    : [];

  return {
    name: parsed.name?.trim() || 'Pieza Paramétrica IA',
    description: parsed.description?.trim() || 'Diseño paramétrico generado con IA.',
    params,
    code: parsed.code,
  };
}

async function callLlm(
  settings: AppSettings,
  userMessage: string,
  imageDataUrl?: string
): Promise<string> {
  const provider = settings.parametricProvider;

  if (provider === 'gemini') {
    const key = settings.geminiApiKey.trim();
    if (!key) throw new Error('Configurá tu API key de Gemini en Ajustes para generar piezas técnicas con IA.');
    const model = settings.geminiModel || 'gemini-2.5-flash';
    const parts: Array<Record<string, unknown>> = [{ text: userMessage }];
    if (imageDataUrl) {
      const match = imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
      }
    }
    const res = await apiFetch<{
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      error?: { message?: string };
    }>({
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
        },
      }),
    });
    if (!res.ok) {
      throw new Error(res.data?.error?.message || `Error Gemini HTTP ${res.status}: ${res.text?.slice(0, 200)}`);
    }
    const text = res.data?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    if (!text) throw new Error('Gemini devolvió una respuesta vacía.');
    return text;
  }

  if (provider === 'openai') {
    const key = settings.openaiApiKey.trim();
    if (!key) throw new Error('Configurá tu API key de OpenAI en Ajustes para generar piezas técnicas con IA.');
    const model = settings.openaiModel || 'gpt-4.1-mini';
    const content: unknown = imageDataUrl
      ? [
          { type: 'text', text: userMessage },
          { type: 'image_url', image_url: { url: imageDataUrl } },
        ]
      : userMessage;

    const res = await apiFetch<{
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string };
    }>({
      url: 'https://api.openai.com/v1/chat/completions',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content },
        ],
      }),
    });
    if (!res.ok) {
      throw new Error(res.data?.error?.message || `Error OpenAI HTTP ${res.status}: ${res.text?.slice(0, 200)}`);
    }
    const text = res.data?.choices?.[0]?.message?.content ?? '';
    if (!text) throw new Error('OpenAI devolvió una respuesta vacía.');
    return text;
  }

  // Anthropic Claude
  const key = settings.anthropicApiKey.trim();
  if (!key) throw new Error('Configurá tu API key de Anthropic (Claude) en Ajustes para generar piezas técnicas con IA.');
  const model = settings.anthropicModel || 'claude-sonnet-4-20250514';
  const contentBlocks: Array<Record<string, unknown>> = [];
  if (imageDataUrl) {
    const match = imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (match) {
      contentBlocks.push({
        type: 'image',
        source: { type: 'base64', media_type: match[1], data: match[2] },
      });
    }
  }
  contentBlocks.push({ type: 'text', text: userMessage });

  const res = await apiFetch<{
    content?: Array<{ type: string; text?: string }>;
    error?: { message?: string };
  }>({
    url: 'https://api.anthropic.com/v1/messages',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      temperature: 0.2,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: contentBlocks }],
    }),
  });
  if (!res.ok) {
    throw new Error(res.data?.error?.message || `Error Anthropic HTTP ${res.status}: ${res.text?.slice(0, 200)}`);
  }
  const text = res.data?.content?.find((c) => c.type === 'text')?.text ?? '';
  if (!text) throw new Error('Claude devolvió una respuesta vacía.');
  return text;
}

/**
 * Generates a parametric CAD design from a natural-language prompt (and optional sketch/reference image),
 * compiles it with manifold-3d to verify it works, and performs 1 automatic repair pass if compilation fails.
 */
export async function generateParametricWithAI(
  settings: AppSettings,
  prompt: string,
  options?: {
    imageDataUrl?: string;
    currentCode?: string;
    onProgress?: (status: string) => void;
  }
): Promise<GeneratedParametricDesign> {
  options?.onProgress?.('Enviando especificaciones al modelo de IA...');

  const baseMessage = options?.currentCode
    ? `Modificá o mejorá el siguiente diseño CAD según esta instrucción del usuario: "${prompt}".\n\nCódigo actual:\n${options.currentCode}`
    : `Diseñá una pieza 3D imprimible y paramétrica para esta solicitud: "${prompt}".`;

  const raw1 = await callLlm(settings, baseMessage, options?.imageDataUrl);
  const design1 = extractJsonObject(raw1);

  options?.onProgress?.('Compilando y validando geometría sólida...');
  const defaultValues = Object.fromEntries(design1.params.map((p) => [p.name, p.defaultValue]));

  try {
    const { geometry } = await evaluateCadScript(design1.code, defaultValues);
    geometry.dispose();
    return design1;
  } catch (err) {
    // Automatic self-repair retry
    const errMsg = err instanceof Error ? err.message : String(err);
    options?.onProgress?.('Corrigiendo automáticamente un detalle del script CAD...');
    const repairMsg = `El código anterior falló al compilar en Manifold-3D con el error: "${errMsg}".
Corregí el JSON manteniendo los parámetros y devolvé una versión válida y sólida para: "${prompt}".

Código con error:
${design1.code}`;

    const raw2 = await callLlm(settings, repairMsg);
    const design2 = extractJsonObject(raw2);
    const vals2 = Object.fromEntries(design2.params.map((p) => [p.name, p.defaultValue]));
    const { geometry } = await evaluateCadScript(design2.code, vals2);
    geometry.dispose();
    return design2;
  }
}
