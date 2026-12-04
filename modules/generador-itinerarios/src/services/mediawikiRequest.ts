export type MediaWikiErrorPayload = { code?: string; info?: string };
export class MediaWikiRequestError extends Error {
  readonly status?: number;
  readonly code?: string;
  readonly retryAfterMs?: number;
  constructor(message: string, status?: number, code?: string, retryAfterMs?: number) {
    super(message);
    this.name = 'MediaWikiRequestError';
    this.status = status;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

const cache = new Map<string, { expires: number; value: unknown }>();
const queues = new Map<string, Promise<void>>();
const CACHE_TTL_MS = 5 * 60_000;
const MAX_CACHE_ENTRIES = 100;
const REQUEST_TIMEOUT_MS = 12_000;
const MAX_RETRY_WAIT_MS = 5_000;
const CLIENT_ID = 'Suite del Agente de Viajes - Generador de Itinerarios/6B (https://suite-agente-viajes-codex.vercel.app/apps/generador-itinerarios/)';

function cacheResponse(key: string, value: unknown, now = Date.now()): void {
  for (const [cachedKey, entry] of cache) if (entry.expires <= now) cache.delete(cachedKey);
  if (!cache.has(key)) while (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  cache.set(key, { expires: now + CACHE_TTL_MS, value });
}

function serialized<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>(resolve => { release = resolve; });
  queues.set(key, current);
  return previous.catch(() => undefined).then(task).finally(() => {
    release();
    if (queues.get(key) === current) queues.delete(key);
  });
}

export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined;
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new DOMException('Cancelado', 'AbortError'));
    const timer = globalThis.setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, ms);
    const abort = () => { globalThis.clearTimeout(timer); reject(signal?.reason ?? new DOMException('Cancelado', 'AbortError')); };
    signal?.addEventListener('abort', abort, { once: true });
  });
}

async function requestJson<T>(endpoint: string, params: Record<string, string>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Cancelado', 'AbortError');
  const url = new URL(endpoint);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set('format', 'json');
  url.searchParams.set('formatversion', '2');
  url.searchParams.set('origin', '*');
  url.searchParams.set('maxlag', '5');
  const cacheKey = url.toString();
  const cached = cache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.value as T;
  return serialized(endpoint, async () => {
    const secondCheck = cache.get(cacheKey);
    if (secondCheck && secondCheck.expires > Date.now()) return secondCheck.value as T;
    let attempt = 0;
    while (true) {
      if (signal?.aborted) throw signal.reason ?? new DOMException('Cancelado', 'AbortError');
      const controller = new AbortController();
      const timer = globalThis.setTimeout(() => controller.abort(new DOMException('Tiempo de espera agotado', 'TimeoutError')), REQUEST_TIMEOUT_MS);
      const abort = () => controller.abort(signal?.reason);
      signal?.addEventListener('abort', abort, { once: true });
      try {
        const response = await fetch(url, { headers: { 'Api-User-Agent': CLIENT_ID, Accept: 'application/json' }, signal: controller.signal });
        const retryAfterMs = parseRetryAfter(response.headers.get('Retry-After'));
        if ((response.status === 429 || response.status === 503) && attempt === 0) {
          const retryDelay = retryAfterMs ?? 1000;
          if (retryDelay > MAX_RETRY_WAIT_MS) throw new MediaWikiRequestError(`Wikimedia pidió esperar ${Math.ceil(retryDelay / 1000)} segundos antes de reintentar.`, response.status, undefined, retryDelay);
          attempt += 1;
          await wait(retryDelay, signal);
          continue;
        }
        if (!response.ok) throw new MediaWikiRequestError(`La consulta a Wikimedia falló (HTTP ${response.status}).`, response.status, undefined, retryAfterMs);
        const payload = await response.json() as T & { error?: MediaWikiErrorPayload };
        if (payload.error) {
          if (payload.error.code === 'ratelimited' && attempt === 0) {
            const retryDelay = retryAfterMs ?? 1000;
            if (retryDelay > MAX_RETRY_WAIT_MS) throw new MediaWikiRequestError(payload.error.info || 'Wikimedia limitó temporalmente las consultas.', response.status, payload.error.code, retryDelay);
            attempt += 1;
            await wait(retryDelay, signal);
            continue;
          }
          throw new MediaWikiRequestError(payload.error.info || 'Wikimedia devolvió un error.', undefined, payload.error.code);
        }
        cacheResponse(cacheKey, payload);
        return payload;
      } catch (error) {
        if (signal?.aborted) throw signal.reason ?? error;
        if (controller.signal.aborted && controller.signal.reason instanceof DOMException && controller.signal.reason.name === 'TimeoutError') throw new MediaWikiRequestError('La consulta a Wikimedia superó el tiempo máximo de espera.');
        throw error;
      } finally {
        globalThis.clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
      }
    }
  });
}

export function fetchWikipediaJson<T>(params: Record<string, string>, signal?: AbortSignal): Promise<T> {
  return requestJson('https://es.wikipedia.org/w/api.php', params, signal);
}

export function fetchCommonsJson<T>(params: Record<string, string>, signal?: AbortSignal): Promise<T> {
  return requestJson('https://commons.wikimedia.org/w/api.php', params, signal);
}

export async function fetchCommonsBinary(urlValue: string, signal?: AbortSignal, maxBytes = 30 * 1024 * 1024): Promise<Blob> {
  const url = new URL(urlValue);
  if (url.protocol !== 'https:' || !['upload.wikimedia.org', 'thumb.wikimedia.org'].includes(url.hostname) || !url.pathname.startsWith('/wikipedia/commons/')) throw new MediaWikiRequestError('El archivo no pertenece al servidor autorizado de Wikimedia Commons.');
  return serialized('commons-binary', async () => {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(new DOMException('Tiempo de espera agotado', 'TimeoutError')), REQUEST_TIMEOUT_MS);
    const abort = () => controller.abort(signal?.reason);
    signal?.addEventListener('abort', abort, { once: true });
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new MediaWikiRequestError(`No se pudo cargar la fotografía (HTTP ${response.status}).`, response.status);
      const contentLength = Number(response.headers.get('Content-Length') || 0);
      if (contentLength > maxBytes) throw new MediaWikiRequestError('La fotografía supera el tamaño permitido para su descarga temporal.');
      const blob = await response.blob();
      if (blob.size > maxBytes) throw new MediaWikiRequestError('La fotografía supera el tamaño permitido para su descarga temporal.');
      return blob;
    } catch (error) {
      if (signal?.aborted) throw signal.reason ?? error;
      if (controller.signal.aborted) throw new MediaWikiRequestError('La descarga de la fotografía superó el tiempo máximo de espera.');
      throw error;
    } finally {
      globalThis.clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  });
}

export function clearMediaWikiCache(): void { cache.clear(); }
