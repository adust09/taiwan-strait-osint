import type * as GeoJSON from 'geojson';
import { API_BASE } from '@/lib/api';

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

export function fetchPreparednessOverview(): Promise<PrepOverview> {
  if (!overviewPromise) {
    overviewPromise = fetchJson<PrepOverview>(`${API_BASE}/api/preparedness/overview`).catch((error) => {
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
