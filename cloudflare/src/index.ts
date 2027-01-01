/**
 * StraitWatch Cloudflare Worker.
 *
 * Static assets (the civilian SPA + shelter snapshots) are served directly by
 * Workers Static Assets. The Worker only handles live official alerts and a
 * few small compatibility endpoints for the static frontend.
 */

interface Env {
  ASSETS: Fetcher;
}

const NCDR_FEED_URL = 'https://alerts.ncdr.nat.gov.tw/JSONAtomFeeds.ashx';
const JMA_QUAKE_URL = 'https://www.jma.go.jp/bosai/quake/data/list.json';
const ALERT_CACHE_SECONDS = 45;
const FETCH_TIMEOUT_MS = 8000;

const HIGH_PRIORITY_CATEGORIES = new Set([
  '防空', '疏散避難', '電力中斷', '停水', '行動電話中斷', '市話通訊中斷',
  '地震', '海嘯', '颱風', '強風', '道路封閉', '鐵路事故', '火山', '輻射災害',
  '淹水', '土石流及大規模崩塌', '降雨', '水庫放流',
]);

interface NcdrEntry {
  id?: string;
  title?: string;
  status?: string;
  updated?: string;
  effective?: string;
  expires?: string;
  author?: { name?: string } | string;
  category?: { '@term'?: string; term?: string } | string;
  link?: { '@href'?: string; href?: string } | string;
  summary?: { '#text'?: string; text?: string } | string;
}

interface NcdrFeed {
  entry?: NcdrEntry | NcdrEntry[];
}

interface JmaQuake {
  ctt?: string;
  eid?: string;
  rdt?: string;
  ttl?: string;
  at?: string;
  anm?: string;
  en_anm?: string;
  mag?: string;
  maxi?: string;
}

interface NormalizedAlert {
  id: string;
  country: 'TW' | 'JP';
  source: 'NCDR' | 'JMA';
  publisher: string;
  category: string;
  title: string;
  summary: string;
  updated: string;
  effective: string;
  expires: string;
  url: string;
  priority: number;
  magnitude?: string;
  max_intensity?: string;
  area?: string;
}

function jsonResponse(
  data: unknown,
  init: { status?: number; cacheControl?: string; extraHeaders?: Record<string, string> } = {},
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': init.cacheControl ?? 'no-store',
    ...(init.extraHeaders || {}),
  });
  return new Response(JSON.stringify(data), { status: init.status ?? 200, headers });
}

function textValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    for (const key of ['@term', 'term', '@href', 'href', '#text', 'text', 'name']) {
      if (typeof obj[key] === 'string') return obj[key] as string;
    }
  }
  return '';
}

function parseNcdrFeed(payload: NcdrFeed): NormalizedAlert[] {
  const raw = payload?.entry;
  const entries = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const alerts: NormalizedAlert[] = [];
  for (const entry of entries) {
    if (!entry || String(entry.status || '').toLowerCase() === 'test') continue;
    const category = textValue(entry.category);
    const publisher = textValue(entry.author) || 'NCDR';
    const link = textValue(entry.link);
    alerts.push({
      id: String(entry.id || ''),
      country: 'TW',
      source: 'NCDR',
      publisher,
      category,
      title: String(entry.title || category || ''),
      summary: textValue(entry.summary),
      updated: String(entry.updated || ''),
      effective: String(entry.effective || ''),
      expires: String(entry.expires || ''),
      url: link || 'https://alerts.ncdr.nat.gov.tw/',
      priority: HIGH_PRIORITY_CATEGORIES.has(category) ? 0 : 1,
    });
  }
  alerts.sort((a, b) => a.priority - b.priority || (b.updated || '').localeCompare(a.updated || ''));
  return alerts.slice(0, 20);
}

function parseJmaQuakes(payload: unknown): NormalizedAlert[] {
  if (!Array.isArray(payload)) return [];
  const rows: NormalizedAlert[] = [];
  for (const raw of payload.slice(0, 5)) {
    if (!raw || typeof raw !== 'object') continue;
    const quake = raw as JmaQuake;
    const area = quake.anm || quake.en_anm || '';
    if (!area) continue;
    const magnitude = quake.mag ? String(quake.mag) : '';
    rows.push({
      id: `jma-${quake.eid || quake.ctt || rows.length}`,
      country: 'JP',
      source: 'JMA',
      publisher: '気象庁',
      category: '地震',
      title: magnitude ? `M${magnitude} ${area}` : area,
      summary: [quake.maxi ? `最大震度 ${quake.maxi}` : '', quake.ttl || ''].filter(Boolean).join(' / '),
      updated: String(quake.rdt || ''),
      effective: String(quake.at || ''),
      expires: '',
      url: 'https://www.jma.go.jp/bosai/quake/',
      priority: 0,
      magnitude,
      max_intensity: quake.maxi ? String(quake.maxi) : undefined,
      area,
    });
  }
  return rows;
}

async function fetchJsonWithTimeout(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Taiwan-Strait-Preparedness/1.0 (open-source preparedness dashboard)',
        Accept: 'application/json, application/atom+json, */*',
      },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`upstream_${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAlertsPayload(): Promise<{
  fetched_at: string;
  alerts: NormalizedAlert[];
  counts: { ncdr: number; jma: number };
  errors: string[];
  sources: { ncdr: string; jma: string };
}> {
  const errors: string[] = [];
  let ncdr: NormalizedAlert[] = [];
  let jma: NormalizedAlert[] = [];
  const [ncdrResult, jmaResult] = await Promise.allSettled([
    fetchJsonWithTimeout(NCDR_FEED_URL),
    fetchJsonWithTimeout(JMA_QUAKE_URL),
  ]);
  if (ncdrResult.status === 'fulfilled') {
    ncdr = parseNcdrFeed(ncdrResult.value as NcdrFeed);
  } else {
    errors.push('ncdr_unavailable');
  }
  if (jmaResult.status === 'fulfilled') {
    jma = parseJmaQuakes(jmaResult.value);
  } else {
    errors.push('jma_unavailable');
  }
  return {
    fetched_at: new Date().toISOString(),
    alerts: [...ncdr, ...jma],
    counts: { ncdr: ncdr.length, jma: jma.length },
    errors,
    sources: { ncdr: NCDR_FEED_URL, jma: JMA_QUAKE_URL },
  };
}

async function handleAlerts(request: Request, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const bypassCache = url.searchParams.get('refresh') === 'true' || url.searchParams.get('refresh') === '1';
  const cache = caches.default;
  const cacheKey = new Request(`${url.origin}/api/preparedness/alerts`, { method: 'GET' });
  if (!bypassCache) {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
  }
  let payload: Awaited<ReturnType<typeof fetchAlertsPayload>>;
  try {
    payload = await fetchAlertsPayload();
  } catch {
    payload = {
      fetched_at: new Date().toISOString(),
      alerts: [],
      counts: { ncdr: 0, jma: 0 },
      errors: ['alerts_unavailable'],
      sources: { ncdr: NCDR_FEED_URL, jma: JMA_QUAKE_URL },
    };
  }
  const response = jsonResponse(payload, {
    cacheControl: `public, max-age=${ALERT_CACHE_SECONDS}, stale-while-revalidate=90`,
  });
  if (payload.alerts.length > 0 || payload.errors.length === 0) {
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
  }
  return response;
}

function handleAdminSession(request: Request): Response {
  if (request.method === 'GET') {
    return jsonResponse({ ok: true, hasSession: false }, { cacheControl: 'no-store' });
  }
  if (request.method === 'POST') {
    return jsonResponse(
      { ok: false, detail: 'Analyst mode is not available on the public Cloudflare deployment.' },
      { status: 403, cacheControl: 'no-store' },
    );
  }
  if (request.method === 'DELETE') {
    return jsonResponse({ ok: true }, { cacheControl: 'no-store' });
  }
  return jsonResponse({ detail: 'Method not allowed' }, { status: 405, cacheControl: 'no-store' });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path.startsWith('/api/')) {
      if (path === '/api/preparedness/alerts') return handleAlerts(request, ctx);
      if (path === '/api/basemap-config') {
        return jsonResponse({ carto: { configured: false, key: '' } }, { cacheControl: 'public, max-age=300' });
      }
      if (path === '/api/admin/session') return handleAdminSession(request);
      if (path === '/api/ai/timemachine/hourly-index') {
        return jsonResponse({ hours: {} }, { cacheControl: 'public, max-age=60' });
      }
      if (path === '/api/ai/timemachine/snapshots') {
        return jsonResponse({ snapshots: [] }, { cacheControl: 'public, max-age=60' });
      }
      if (path === '/api/layers') {
        return jsonResponse({ layers: {}, overrides: {} }, { cacheControl: 'no-store' });
      }
      if (path === '/api/health') {
        return jsonResponse(
          { status: 'ok', service: 'straitwatch', mode: 'civilian', version: '1.0.0' },
          { cacheControl: 'no-store' },
        );
      }
      if (path === '/api/live-data/fast' || path === '/api/live-data/slow' || path === '/api/bootstrap/critical') {
        return jsonResponse(
          { mode: 'snapshot', layers: {}, layer_versions: {}, layer_totals: {}, last_updated: null },
          { cacheControl: 'public, max-age=30' },
        );
      }
      return jsonResponse(
        { detail: 'Not available in the public Cloudflare deployment' },
        { status: 404, cacheControl: 'no-store' },
      );
    }

    return env.ASSETS.fetch(request);
  },
};
