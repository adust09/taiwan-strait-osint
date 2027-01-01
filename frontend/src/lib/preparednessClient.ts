import type * as GeoJSON from 'geojson';
import { API_BASE } from '@/lib/api';
import { CIVILIAN_ONLY_DEPLOYMENT } from '@/lib/deployment';

export type LocalizedText = Record<string, string>;
export type PrepLocale = string;

export interface PrepAudience {
  id: string;
  label: LocalizedText;
}

export interface PrepEmergencyNumber {
  id: string;
  country: 'JP' | 'TW';
  audiences: string[];
  label: LocalizedText;
  number: string;
  note?: LocalizedText;
  source?: { url?: string; label?: string };
}

export interface PrepContact {
  id: string;
  name: LocalizedText;
  phone?: string;
  alt_phone?: string;
  emergency_phone?: string;
  emergency_note?: LocalizedText;
  address?: LocalizedText;
  audiences: string[];
  url?: string;
  source_url?: string;
}

export interface PrepOfficialLink {
  id: string;
  audiences: string[];
  label: LocalizedText;
  url: string;
  description?: LocalizedText;
}

export interface PrepChecklist {
  id: string;
  title: LocalizedText;
  items: Array<{ text: LocalizedText }>;
}

export interface PrepRegion {
  id: string;
  label: LocalizedText;
  center: [number, number];
  zoom: number;
}

export interface PrepDisclaimer {
  [key: string]: string;
}

export interface PrepContent {
  disclaimer: LocalizedText;
  audiences: PrepAudience[];
  emergency_numbers: PrepEmergencyNumber[];
  contacts: PrepContact[];
  official_links: PrepOfficialLink[];
  checklists: PrepChecklist[];
  regions: PrepRegion[];
}

export interface PrepShelterIndex {
  total: number;
  source?: Record<string, unknown>;
  counties?: Array<{ name: string; count: number; source?: string }>;
  prefectures?: Array<{ code: string; name: string; emergency: number; shelter: number }>;
  total_emergency?: number;
  total_shelter?: number;
}

export interface PrepOverview {
  schema: number;
  shelters: { tw: PrepShelterIndex; jp: PrepShelterIndex };
  content: PrepContent;
}

export interface PrepAlert {
  id: string;
  country: 'TW' | 'JP' | string;
  source: string;
  publisher: string;
  category: string;
  title: string;
  summary: string;
  updated: string;
  effective?: string;
  expires?: string;
  url: string;
  priority?: number;
  magnitude?: string;
  max_intensity?: string;
  area?: string;
}

export interface PrepAlertsResponse {
  fetched_at: string;
  alerts: PrepAlert[];
  counts: { ncdr: number; jma: number };
  errors: string[];
}

export interface PrepNearResult {
  id: string;
  kind: 'air_raid' | 'emergency' | 'shelter' | string;
  country: 'TW' | 'JP' | string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  distance_km: number;
  source: string;
  municipality?: string;
  county?: string;
  category?: string;
  capacity?: number;
  floor?: string;
  note?: string;
  hazard_mask?: number;
  accepted?: string;
}

export interface PrepNearResponse {
  query: { lat: number; lng: number; country: string; limit: number };
  results: PrepNearResult[];
}

export type PrepShelterGeoJSON = GeoJSON.FeatureCollection & {
  meta?: {
    total: number;
    returned: number;
    truncated: boolean;
    limit: number;
    bbox: [number, number, number, number];
    country: string;
    kinds: string[];
    groups?: Record<string, number>;
  };
};

export interface PreparednessLayerState {
  taiwan: boolean;
  japanEmergency: boolean;
  japanShelter: boolean;
}

export const DEFAULT_PREPAREDNESS_LAYERS: PreparednessLayerState = {
  taiwan: true,
  japanEmergency: true,
  japanShelter: false,
};

export const PREPAREDNESS_LAYERS_STORAGE_KEY = 'sb_preparedness_layers_v1';

export const SHELTER_HAZARD_KEYS = [
  'flood',
  'landslide',
  'storm_surge',
  'earthquake',
  'tsunami',
  'large_fire',
  'inland_flood',
  'volcano',
] as const;

export function hazardKeysFromMask(mask: number | undefined): string[] {
  if (typeof mask !== 'number' || mask <= 0) return [];
  return SHELTER_HAZARD_KEYS.filter((_, index) => (mask & (1 << index)) !== 0);
}

export function safeExternalUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function pickLocalized(value: LocalizedText | undefined | null, locale: PrepLocale): string {
  if (!value) return '';
  if (locale === 'ja') return value.ja || value.en || value['zh-TW'] || '';
  if (locale.startsWith('zh')) return value['zh-TW'] || value.en || value.ja || '';
  return value.en || value['zh-TW'] || value.ja || '';
}

export function buildPreparednessSheltersUrl(params: {
  bbox: [number, number, number, number];
  layers: PreparednessLayerState;
  limit?: number;
}): string | null {
  const [w, s, e, n] = params.bbox;
  const kinds: string[] = [];
  if (params.layers.taiwan) kinds.push('air_raid');
  if (params.layers.japanEmergency) kinds.push('emergency');
  if (params.layers.japanShelter) kinds.push('shelter');
  if (kinds.length === 0) return null;
  const country = params.layers.taiwan && (params.layers.japanEmergency || params.layers.japanShelter)
    ? 'all'
    : params.layers.taiwan ? 'tw' : 'jp';
  const query = new URLSearchParams({
    w: w.toFixed(4),
    s: s.toFixed(4),
    e: e.toFixed(4),
    n: n.toFixed(4),
    country,
    kind: kinds.join(','),
    limit: String(params.limit ?? 2500),
  });
  return `${API_BASE}/api/preparedness/shelters?${query.toString()}`;
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', signal });
  if (!response.ok) {
    throw new Error(`preparedness_http_${response.status}`);
  }
  return (await response.json()) as T;
}

let overviewPromise: Promise<PrepOverview> | null = null;

// ─── Cloudflare static deployment ──────────────────────────────────────────
// The public Cloudflare build ships the shelter snapshots as static assets
// under /data/preparedness and uses the browser to filter/sample them. Only
// live alerts call the Worker API. This keeps the free-plan deployment off
// D1 daily row-write limits and avoids Next/Node on Workers.

const STATIC_DATA_BASE = '/data/preparedness';
const staticJsonCache = new Map<string, Promise<unknown>>();

interface StaticTwRecord {
  id: string;
  n?: string;
  a?: string;
  c?: string;
  cat?: string;
  cap?: number;
  fl?: string;
  no?: string;
  src?: string;
  la: number;
  lo: number;
}

interface StaticJpRecord {
  id: string;
  k: 'emergency' | 'shelter';
  n?: string;
  a?: string;
  m?: string;
  la: number;
  lo: number;
  h?: number;
  ac?: string;
  no?: string;
}

interface StaticAreaEntry {
  code?: string;
  name: string;
  file: string;
  count?: number;
  emergency?: number;
  shelter?: number;
  bbox: [number, number, number, number] | null;
}

function parseStaticJsonResponse<T>(buffer: ArrayBuffer): Promise<T> {
  const bytes = new Uint8Array(buffer);
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (isGzip) {
    if (typeof DecompressionStream === 'undefined') {
      return Promise.reject(new Error('gzip_unsupported'));
    }
    const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).text().then((text) => JSON.parse(text) as T);
  }
  return Promise.resolve(JSON.parse(new TextDecoder().decode(bytes)) as T);
}

function loadStaticJson<T>(path: string): Promise<T> {
  const url = `${STATIC_DATA_BASE}/${path}`;
  let pending = staticJsonCache.get(url) as Promise<T> | undefined;
  if (!pending) {
    pending = fetch(url, { cache: 'force-cache' })
      .then((response) => {
        if (!response.ok) throw new Error(`preparedness_static_${response.status}`);
        return response.arrayBuffer();
      })
      .then((buffer) => parseStaticJsonResponse<T>(buffer))
      .catch((error) => {
        staticJsonCache.delete(url);
        throw error;
      });
    staticJsonCache.set(url, pending);
  }
  return pending;
}

function staticTwFeature(rec: StaticTwRecord): GeoJSON.Feature {
  const properties: Record<string, unknown> = {
    id: rec.id,
    type: 'shelter',
    name: rec.n || rec.a || '',
    kind: 'air_raid',
    country: 'TW',
    address: rec.a || '',
    lat: rec.la,
    lng: rec.lo,
    source: rec.src || 'npa',
  };
  if (rec.c) properties.county = rec.c;
  if (rec.cat) properties.category = rec.cat;
  if (rec.cap !== undefined && rec.cap !== null) properties.capacity = rec.cap;
  if (rec.fl) properties.floor = rec.fl;
  if (rec.no) properties.note = rec.no;
  return {
    type: 'Feature',
    id: rec.id,
    geometry: { type: 'Point', coordinates: [rec.lo, rec.la] },
    properties,
  };
}

function staticJpFeature(rec: StaticJpRecord, prefName: string): GeoJSON.Feature {
  const properties: Record<string, unknown> = {
    id: rec.id,
    type: 'shelter',
    name: rec.n || rec.a || '',
    kind: rec.k,
    country: 'JP',
    address: rec.a || '',
    lat: rec.la,
    lng: rec.lo,
    source: 'gsi',
    municipality: rec.m || '',
  };
  if (prefName) properties.prefecture = prefName;
  if (rec.h !== undefined && rec.h !== null) properties.hazard_mask = rec.h;
  if (rec.ac) properties.accepted = rec.ac;
  if (rec.no) properties.note = rec.no;
  return {
    type: 'Feature',
    id: rec.id,
    geometry: { type: 'Point', coordinates: [rec.lo, rec.la] },
    properties,
  };
}

function pointInBbox(lng: number, lat: number, bbox: [number, number, number, number]): boolean {
  return lng >= bbox[0] && lng <= bbox[2] && lat >= bbox[1] && lat <= bbox[3];
}

function bboxIntersects(a: [number, number, number, number], b: [number, number, number, number]): boolean {
  return !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]);
}

function bboxDistanceDegrees(lat: number, lng: number, bbox: [number, number, number, number] | null): number {
  if (!bbox) return 1e9;
  const [w, s, e, n] = bbox;
  const dLat = Math.max(s - lat, 0, lat - n);
  const dLng = Math.max(w - lng, 0, lng - e) * Math.cos((lat * Math.PI) / 180);
  return Math.hypot(dLat, dLng);
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const radius = 6371.0088;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lng2 - lng1) * Math.PI) / 180;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(a)));
}

function allocateQuotas(counts: number[], limit: number): number[] {
  const quotas = counts.map(() => 0);
  let remaining = limit;
  while (remaining > 0) {
    const eligible = counts
      .map((count, index) => ({ count, index }))
      .filter(({ count, index }) => count > quotas[index]);
    if (eligible.length === 0) break;
    const share = Math.max(1, Math.floor(remaining / eligible.length));
    let progressed = false;
    for (const { count, index } of eligible) {
      if (remaining <= 0) break;
      const take = Math.min(share, remaining, count - quotas[index]);
      if (take <= 0) continue;
      quotas[index] += take;
      remaining -= take;
      progressed = true;
    }
    if (!progressed) break;
  }
  return quotas;
}

function sampleEven<T>(items: T[], quota: number): T[] {
  if (items.length <= quota) return items;
  if (quota <= 0) return [];
  const step = items.length / quota;
  return Array.from({ length: quota }, (_, index) => items[Math.min(items.length - 1, Math.floor(index * step))]);
}

function buildBalancedShelterPayload(
  groups: Array<{ key: string; features: GeoJSON.Feature[] }>,
  limit: number,
  bbox: [number, number, number, number],
  country: string,
  kinds: string[],
): PrepShelterGeoJSON {
  const counts = groups.map((group) => group.features.length);
  const quotas = allocateQuotas(counts, limit);
  const features: GeoJSON.Feature[] = [];
  const groupCounts: Record<string, number> = {};
  groups.forEach((group, index) => {
    groupCounts[group.key] = group.features.length;
    features.push(...sampleEven(group.features, quotas[index]));
  });
  const total = counts.reduce((sum, count) => sum + count, 0);
  return {
    type: 'FeatureCollection',
    features,
    meta: {
      total,
      returned: features.length,
      truncated: total > features.length,
      limit,
      bbox,
      country,
      kinds,
      groups: groupCounts,
    },
  };
}

function layerKinds(layers: PreparednessLayerState): string[] {
  const kinds: string[] = [];
  if (layers.taiwan) kinds.push('air_raid');
  if (layers.japanEmergency) kinds.push('emergency');
  if (layers.japanShelter) kinds.push('shelter');
  return kinds;
}

async function fetchStaticSampleShelters(
  params: { bbox: [number, number, number, number]; layers: PreparednessLayerState; limit?: number },
): Promise<PrepShelterGeoJSON> {
  const { bbox, layers } = params;
  const kinds = layerKinds(layers);
  const limit = Math.max(1, Math.min(params.limit ?? 2500, 2500));
  if (kinds.length === 0) {
    return buildBalancedShelterPayload([], limit, bbox, 'all', kinds);
  }
  const twPromise = layers.taiwan
    ? loadStaticJson<GeoJSON.FeatureCollection>('tw_sample.json.gz')
    : Promise.resolve(null);
  const jpPromise = layers.japanEmergency || layers.japanShelter
    ? loadStaticJson<GeoJSON.FeatureCollection>('jp_sample.json.gz')
    : Promise.resolve(null);
  const [twSample, jpSample] = await Promise.all([twPromise, jpPromise]);
  const groups: Array<{ key: string; features: GeoJSON.Feature[] }> = [];
  const filterFeatures = (fc: GeoJSON.FeatureCollection | null, allowed: Set<string>) =>
    (fc?.features || []).filter((feature) => {
      if (feature.geometry?.type !== 'Point') return false;
      const [lng, lat] = feature.geometry.coordinates as [number, number];
      if (!pointInBbox(lng, lat, bbox)) return false;
      const kind = String(feature.properties?.kind || '');
      return allowed.has(kind);
    });
  if (layers.taiwan) {
    groups.push({ key: 'TW:air_raid', features: filterFeatures(twSample, new Set(['air_raid'])) });
  }
  if (layers.japanEmergency) {
    groups.push({ key: 'JP:emergency', features: filterFeatures(jpSample, new Set(['emergency'])) });
  }
  if (layers.japanShelter) {
    groups.push({ key: 'JP:shelter', features: filterFeatures(jpSample, new Set(['shelter'])) });
  }
  const country = layers.taiwan && (layers.japanEmergency || layers.japanShelter)
    ? 'all' : layers.taiwan ? 'tw' : 'jp';
  return buildBalancedShelterPayload(groups, limit, bbox, country, kinds);
}

async function fetchStaticShelters(params: {
  bbox: [number, number, number, number];
  layers: PreparednessLayerState;
  limit?: number;
}): Promise<PrepShelterGeoJSON> {
  const { bbox, layers } = params;
  const [w, s, e, n] = bbox;
  const kinds = layerKinds(layers);
  if (kinds.length === 0) {
    return buildBalancedShelterPayload([], params.limit ?? 2500, bbox, 'all', kinds);
  }
  const width = e - w;
  const height = n - s;
  // Low zoom: use the precomputed evenly sampled overview layer.
  if (width > 2.5 || height > 2.5 || width <= 0) {
    return fetchStaticSampleShelters(params);
  }
  const limit = Math.max(1, Math.min(params.limit ?? 2500, 2500));
  try {
    const [twIndex, jpIndex] = await Promise.all([
      layers.taiwan
        ? loadStaticJson<{ counties: StaticAreaEntry[] }>('tw_counties_index.json')
        : Promise.resolve(null),
      layers.japanEmergency || layers.japanShelter
        ? loadStaticJson<{ prefectures: StaticAreaEntry[] }>('jp_prefs_index.json')
        : Promise.resolve(null),
    ]);
    const groups: Array<{ key: string; features: GeoJSON.Feature[] }> = [];
    if (layers.taiwan && twIndex) {
      const counties = twIndex.counties.filter((county) =>
        county.bbox && bboxIntersects(county.bbox, bbox) && (county.count || 0) > 0,
      );
      if (counties.length > 8) return fetchStaticSampleShelters(params);
      const payloads = await Promise.all(
        counties.map((county) => loadStaticJson<{ records: StaticTwRecord[] }>(county.file)),
      );
      const features: GeoJSON.Feature[] = [];
      payloads.forEach((payload) => {
        for (const rec of payload.records || []) {
          if (!pointInBbox(rec.lo, rec.la, bbox)) continue;
          features.push(staticTwFeature(rec));
        }
      });
      groups.push({ key: 'TW:air_raid', features });
    }
    if (jpIndex) {
      const prefs = jpIndex.prefectures.filter((pref) =>
        pref.bbox && bboxIntersects(pref.bbox, bbox)
        && ((layers.japanEmergency && (pref.emergency || 0) > 0) || (layers.japanShelter && (pref.shelter || 0) > 0)),
      );
      if (prefs.length > 10) return fetchStaticSampleShelters(params);
      const payloads = await Promise.all(
        prefs.map((pref) => loadStaticJson<{ e?: StaticJpRecord[]; s?: StaticJpRecord[] }>(pref.file)),
      );
      const emergency: GeoJSON.Feature[] = [];
      const shelter: GeoJSON.Feature[] = [];
      payloads.forEach((payload, index) => {
        const prefName = prefs[index].name;
        if (layers.japanEmergency) {
          for (const rec of payload.e || []) {
            if (pointInBbox(rec.lo, rec.la, bbox)) emergency.push(staticJpFeature(rec, prefName));
          }
        }
        if (layers.japanShelter) {
          for (const rec of payload.s || []) {
            if (pointInBbox(rec.lo, rec.la, bbox)) shelter.push(staticJpFeature({ ...rec, k: 'shelter' }, prefName));
          }
        }
      });
      if (layers.japanEmergency) groups.push({ key: 'JP:emergency', features: emergency });
      if (layers.japanShelter) groups.push({ key: 'JP:shelter', features: shelter });
    }
    const country = layers.taiwan && (layers.japanEmergency || layers.japanShelter)
      ? 'all' : layers.taiwan ? 'tw' : 'jp';
    return buildBalancedShelterPayload(groups, limit, bbox, country, kinds);
  } catch {
    return fetchStaticSampleShelters(params);
  }
}

function nearRowFromTw(rec: StaticTwRecord, lat: number, lng: number): PrepNearResult {
  const row: PrepNearResult = {
    id: rec.id,
    kind: 'air_raid',
    country: 'TW',
    name: rec.n || rec.a || '',
    address: rec.a || '',
    lat: rec.la,
    lng: rec.lo,
    distance_km: Math.round(haversineKm(lat, lng, rec.la, rec.lo) * 100) / 100,
    source: rec.src || 'npa',
  };
  if (rec.c) row.county = rec.c;
  if (rec.cat) row.category = rec.cat;
  if (rec.cap !== undefined && rec.cap !== null) row.capacity = rec.cap;
  if (rec.fl) row.floor = rec.fl;
  if (rec.no) row.note = rec.no;
  return row;
}

function nearRowFromJp(rec: StaticJpRecord, lat: number, lng: number): PrepNearResult {
  const row: PrepNearResult = {
    id: rec.id,
    kind: rec.k,
    country: 'JP',
    name: rec.n || rec.a || '',
    address: rec.a || '',
    lat: rec.la,
    lng: rec.lo,
    distance_km: Math.round(haversineKm(lat, lng, rec.la, rec.lo) * 100) / 100,
    source: 'gsi',
  };
  if (rec.m) row.municipality = rec.m;
  if (rec.h !== undefined && rec.h !== null) row.hazard_mask = rec.h;
  if (rec.ac) row.accepted = rec.ac;
  if (rec.no) row.note = rec.no;
  return row;
}

async function fetchStaticNear(params: {
  lat: number;
  lng: number;
  limit?: number;
  country?: 'auto' | 'all' | 'tw' | 'jp';
  kind?: string;
}): Promise<PrepNearResponse> {
  const { lat, lng } = params;
  if (!(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180)) {
    throw new Error('invalid_coordinates');
  }
  const limit = Math.max(1, Math.min(params.limit ?? 10, 30));
  const allowed = new Set(
    (params.kind || 'air_raid,emergency,shelter')
      .split(',')
      .map((part) => part.trim())
      .filter((part) => ['air_raid', 'emergency', 'shelter'].includes(part)),
  );
  if (allowed.size === 0) {
    allowed.add('air_raid'); allowed.add('emergency'); allowed.add('shelter');
  }
  let selected = (params.country || 'auto').toLowerCase();
  if (!['auto', 'all', 'tw', 'taiwan', 'jp', 'japan'].includes(selected)) selected = 'auto';
  if (selected === 'auto') {
    selected = lat >= 21 && lat <= 26.5 && lng >= 118 && lng <= 123 ? 'tw' : 'jp';
  }
  const results: PrepNearResult[] = [];

  const loadTw = async () => {
    if (!allowed.has('air_raid')) return;
    const index = await loadStaticJson<{ counties: StaticAreaEntry[] }>('tw_counties_index.json');
    const ranked = index.counties
      .map((county) => ({ county, dist: bboxDistanceDegrees(lat, lng, county.bbox) }))
      .sort((a, b) => a.dist - b.dist);
    const selectedCounties = ranked.filter((entry) => entry.dist <= 0.8).slice(0, 4);
    const picked = selectedCounties.length ? selectedCounties : ranked.slice(0, 2);
    const payloads = await Promise.all(
      picked.map((entry) => loadStaticJson<{ records: StaticTwRecord[] }>(entry.county.file)),
    );
    payloads.forEach((payload) => {
      for (const rec of payload.records || []) results.push(nearRowFromTw(rec, lat, lng));
    });
  };

  const loadJp = async () => {
    const kinds = new Set<string>();
    if (allowed.has('emergency')) kinds.add('emergency');
    if (allowed.has('shelter')) kinds.add('shelter');
    if (kinds.size === 0) return;
    const index = await loadStaticJson<{ prefectures: StaticAreaEntry[] }>('jp_prefs_index.json');
    const ranked = index.prefectures
      .filter((pref) =>
        (kinds.has('emergency') && (pref.emergency || 0) > 0)
        || (kinds.has('shelter') && (pref.shelter || 0) > 0),
      )
      .map((pref) => ({ pref, dist: bboxDistanceDegrees(lat, lng, pref.bbox) }))
      .sort((a, b) => a.dist - b.dist);
    const selectedPrefs = ranked.filter((entry) => entry.dist <= 0.8).slice(0, 4);
    const picked = selectedPrefs.length ? selectedPrefs : ranked.slice(0, 3);
    const payloads = await Promise.all(
      picked.map((entry) => loadStaticJson<{ e?: StaticJpRecord[]; s?: StaticJpRecord[] }>(entry.pref.file)),
    );
    payloads.forEach((payload) => {
      if (kinds.has('emergency')) {
        for (const rec of payload.e || []) results.push(nearRowFromJp({ ...rec, k: 'emergency' }, lat, lng));
      }
      if (kinds.has('shelter')) {
        for (const rec of payload.s || []) results.push(nearRowFromJp({ ...rec, k: 'shelter' }, lat, lng));
      }
    });
  };

  if (selected === 'all' || selected === 'tw' || selected === 'taiwan') await loadTw();
  if (selected === 'all' || selected === 'jp' || selected === 'japan') await loadJp();
  results.sort((a, b) => a.distance_km - b.distance_km);
  return {
    query: { lat, lng, country: selected, limit },
    results: results.slice(0, limit),
  };
}

export function fetchPreparednessOverview(): Promise<PrepOverview> {
  if (!overviewPromise) {
    overviewPromise = (CIVILIAN_ONLY_DEPLOYMENT
      ? loadStaticJson<PrepOverview>('overview.json')
      : fetchJson<PrepOverview>(`${API_BASE}/api/preparedness/overview`)
    ).catch((error) => {
      overviewPromise = null;
      throw error;
    });
  }
  return overviewPromise;
}

export function fetchPreparednessShelters(params: {
  bbox: [number, number, number, number];
  layers: PreparednessLayerState;
  limit?: number;
  signal?: AbortSignal;
}): Promise<PrepShelterGeoJSON> {
  if (CIVILIAN_ONLY_DEPLOYMENT) {
    return fetchStaticShelters(params);
  }
  const url = buildPreparednessSheltersUrl(params);
  if (!url) return Promise.resolve({ type: 'FeatureCollection', features: [] });
  return fetchJson<PrepShelterGeoJSON>(url, params.signal);
}

export function fetchPreparednessNear(params: {
  lat: number;
  lng: number;
  limit?: number;
  country?: 'auto' | 'all' | 'tw' | 'jp';
  kind?: string;
  signal?: AbortSignal;
}): Promise<PrepNearResponse> {
  if (CIVILIAN_ONLY_DEPLOYMENT) {
    return fetchStaticNear(params);
  }
  const query = new URLSearchParams({
    lat: String(params.lat),
    lng: String(params.lng),
    limit: String(params.limit ?? 10),
    country: params.country ?? 'auto',
  });
  if (params.kind) query.set('kind', params.kind);
  return fetchJson<PrepNearResponse>(`${API_BASE}/api/preparedness/shelters/near?${query.toString()}`, params.signal);
}

export function fetchPreparednessAlerts(refresh = false): Promise<PrepAlertsResponse> {
  const query = refresh ? '?refresh=true' : '';
  return fetchJson<PrepAlertsResponse>(`${API_BASE}/api/preparedness/alerts${query}`);
}

export function shelterKindKey(kind: string | undefined): 'air_raid' | 'emergency' | 'shelter' {
  if (kind === 'air_raid' || kind === 'shelter') return kind;
  return 'emergency';
}

export function loadPreparednessLayers(): PreparednessLayerState {
  if (typeof window === 'undefined') return { ...DEFAULT_PREPAREDNESS_LAYERS };
  try {
    const raw = localStorage.getItem(PREPAREDNESS_LAYERS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREPAREDNESS_LAYERS };
    const parsed = JSON.parse(raw) as Partial<PreparednessLayerState>;
    return {
      taiwan: typeof parsed.taiwan === 'boolean' ? parsed.taiwan : true,
      japanEmergency: typeof parsed.japanEmergency === 'boolean' ? parsed.japanEmergency : true,
      japanShelter: typeof parsed.japanShelter === 'boolean' ? parsed.japanShelter : false,
    };
  } catch {
    return { ...DEFAULT_PREPAREDNESS_LAYERS };
  }
}

export function savePreparednessLayers(layers: PreparednessLayerState): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PREPAREDNESS_LAYERS_STORAGE_KEY, JSON.stringify(layers));
  } catch {
    /* ignore quota / private mode */
  }
}
