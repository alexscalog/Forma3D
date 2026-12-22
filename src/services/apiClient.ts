export interface ApiFetchRequest {
  url: string;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  headers?: Record<string, string>;
  body?: string;
  responseType?: 'json' | 'text' | 'arraybuffer';
}

export interface ApiFetchResponse<T = unknown> {
  ok: boolean;
  status: number;
  statusText: string;
  data?: T;
  text?: string;
  buffer?: ArrayBuffer;
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Performs HTTP requests via Electron main-process IPC when running on desktop
 * (avoiding CORS restrictions on 3D APIs & Anthropic), with a standard browser fetch fallback.
 */
export async function apiFetch<T = unknown>(
  req: ApiFetchRequest
): Promise<ApiFetchResponse<T>> {
  const responseType = req.responseType ?? 'json';

  if (typeof window !== 'undefined' && window.forma3d?.httpFetch) {
    const res = await window.forma3d.httpFetch({
      url: req.url,
      method: req.method ?? 'GET',
      headers: req.headers,
      body: req.body,
      responseType,
    });
    return {
      ok: res.ok,
      status: res.status,
      statusText: res.statusText,
      data: res.data as T | undefined,
      text: res.text,
      buffer: res.base64 ? base64ToArrayBuffer(res.base64) : undefined,
    };
  }

  const res = await fetch(req.url, {
    method: req.method ?? 'GET',
    headers: req.headers,
    body: req.body,
  });

  if (responseType === 'arraybuffer') {
    const buffer = await res.arrayBuffer();
    return { ok: res.ok, status: res.status, statusText: res.statusText, buffer };
  }

  const text = await res.text();
  if (responseType === 'text') {
    return { ok: res.ok, status: res.status, statusText: res.statusText, text };
  }

  let data: T | undefined;
  try {
    data = text ? (JSON.parse(text) as T) : undefined;
  } catch {
    // Non-JSON error body
  }

  return { ok: res.ok, status: res.status, statusText: res.statusText, data, text };
}
