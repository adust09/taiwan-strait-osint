import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_PREPAREDNESS_LAYERS,
  PREPAREDNESS_LAYERS_STORAGE_KEY,
  buildPreparednessSheltersUrl,
  hazardKeysFromMask,
  loadPreparednessLayers,
  pickLocalized,
  safeExternalUrl,
  savePreparednessLayers,
} from '@/lib/preparednessClient';
import { APP_MODE_STORAGE_KEY, loadAppMode, saveAppMode } from '@/lib/appMode';

describe('preparednessClient', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('allows only absolute http(s) URLs for external links', () => {
    expect(safeExternalUrl('https://example.org/path')).toBe('https://example.org/path');
    expect(safeExternalUrl(' http://example.org ')).toBe('http://example.org/');
    expect(safeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(safeExternalUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(safeExternalUrl('/relative/path')).toBeNull();
    expect(safeExternalUrl('')).toBeNull();
    expect(safeExternalUrl(null)).toBeNull();
  });

  it('picks Traditional Chinese, Japanese and English text with fallbacks', () => {
    const value = { 'zh-TW': '避難所', ja: '避難所', en: 'Shelter' };
    expect(pickLocalized(value, 'zh-TW')).toBe('避難所');
    expect(pickLocalized(value, 'ja')).toBe('避難所');
    expect(pickLocalized(value, 'en')).toBe('Shelter');
    expect(pickLocalized({ en: 'Only English' }, 'ja')).toBe('Only English');
    expect(pickLocalized(undefined, 'ja')).toBe('');
  });

  it('builds a kind-filtered shelter request only when a layer is enabled', () => {
    const bbox: [number, number, number, number] = [121.4, 25.0, 121.6, 25.1];
    const url = buildPreparednessSheltersUrl({ bbox, layers: DEFAULT_PREPAREDNESS_LAYERS });
    expect(url).toContain('/api/preparedness/shelters?');
    expect(url).toContain('country=all');
    expect(url).toContain('kind=air_raid%2Cemergency');
    expect(url).not.toContain('shelter%2C');

    const jpOnly = buildPreparednessSheltersUrl({
      bbox,
      layers: { taiwan: false, japanEmergency: false, japanShelter: true },
    });
    expect(jpOnly).toContain('country=jp');
    expect(jpOnly).toContain('kind=shelter');

    expect(
      buildPreparednessSheltersUrl({
        bbox,
        layers: { taiwan: false, japanEmergency: false, japanShelter: false },
      }),
    ).toBeNull();
  });

  it('decodes GSI hazard bitmasks', () => {
    expect(hazardKeysFromMask(undefined)).toEqual([]);
    expect(hazardKeysFromMask(0)).toEqual([]);
    expect(hazardKeysFromMask(1 << 3)).toEqual(['earthquake']);
    expect(hazardKeysFromMask((1 << 0) | (1 << 4))).toEqual(['flood', 'tsunami']);
  });

  it('persists and restores preparedness layer state', () => {
    expect(loadPreparednessLayers()).toEqual(DEFAULT_PREPAREDNESS_LAYERS);
    const next = { taiwan: false, japanEmergency: true, japanShelter: true };
    savePreparednessLayers(next);
    expect(JSON.parse(localStorage.getItem(PREPAREDNESS_LAYERS_STORAGE_KEY) || '{}')).toEqual(next);
    expect(loadPreparednessLayers()).toEqual(next);
  });

  it('defaults to civilian mode and persists analyst mode', () => {
    expect(loadAppMode()).toBe('civilian');
    saveAppMode('analyst');
    expect(localStorage.getItem(APP_MODE_STORAGE_KEY)).toBe('analyst');
    expect(loadAppMode()).toBe('analyst');
  });
});
