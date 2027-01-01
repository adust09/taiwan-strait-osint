import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PreparednessPanel from '@/components/preparedness/PreparednessPanel';
import * as preparednessClient from '@/lib/preparednessClient';
import { DEFAULT_PREPAREDNESS_LAYERS, type PrepOverview } from '@/lib/preparednessClient';

const overview: PrepOverview = {
  schema: 1,
  shelters: {
    tw: { total: 80737, counties: [{ name: '臺北市', count: 22461 }] },
    jp: {
      total_emergency: 115984,
      total_shelter: 83450,
      prefectures: [{ code: '47', name: '沖縄県', emergency: 1376, shelter: 841 }],
    },
  },
  content: {
    disclaimer: { 'zh-TW': '免責', ja: '免責事項', en: 'Disclaimer' },
    audiences: [{ id: 'tw_in_tw', label: { 'zh-TW': '台湾にいる（台湾人）', ja: '台湾在住', en: 'Taiwanese in Taiwan' } }],
    emergency_numbers: [
      {
        id: 'tw_110', country: 'TW', audiences: ['tw_in_tw'],
        label: { 'zh-TW': '台湾・警察', ja: '台湾・警察', en: 'Taiwan — Police' },
        number: '110', note: { 'zh-TW': '事件', ja: '事件', en: 'Crime' },
      },
    ],
    contacts: [
      {
        id: 'jtes', name: { 'zh-TW': '窓口', ja: '窓口', en: 'Office' },
        phone: '02-2713-8000', audiences: ['tw_in_tw'], url: 'https://example.test/office',
      },
    ],
    official_links: [
      {
        id: 'tw_ncdr', audiences: ['tw_in_tw'],
        label: { 'zh-TW': '示警平台', ja: '警報', en: 'Alerts' },
        url: 'https://example.test/alerts',
        description: { 'zh-TW': '公式', ja: '公式', en: 'Official' },
      },
    ],
    checklists: [
      {
        id: 'common', title: { 'zh-TW': '準備', ja: '準備', en: 'Prepare' },
        items: [{ text: { 'zh-TW': '確認', ja: '確認', en: 'Check' } }],
      },
    ],
    regions: [
      { id: 'taiwan_sakishima', label: { 'zh-TW': '台湾・先島', ja: '台湾・先島', en: 'Taiwan & Sakishima' }, center: [123.2, 25.3], zoom: 5.2 },
    ],
  },
};

vi.mock('@/lib/preparednessClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/preparednessClient')>();
  return {
    ...actual,
    fetchPreparednessOverview: vi.fn(),
    fetchPreparednessAlerts: vi.fn(),
  };
});

describe('PreparednessPanel', () => {
  beforeEach(() => {
    vi.mocked(preparednessClient.fetchPreparednessOverview).mockResolvedValue(overview);
    vi.mocked(preparednessClient.fetchPreparednessAlerts).mockResolvedValue({
      fetched_at: '2026-12-31T00:00:00Z', alerts: [], counts: { ncdr: 0, jma: 0 }, errors: [],
    });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('renders shelter layers, nearest-search control and region shortcuts', async () => {
    render(
      <PreparednessPanel
        layers={DEFAULT_PREPAREDNESS_LAYERS}
        onLayersChange={vi.fn()}
        onFlyTo={vi.fn()}
        onSelectShelter={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByText(/Taiwan air-defence shelters/i)).toBeTruthy());
    expect(screen.getByRole('button', { name: /USE MY LOCATION/i })).toBeTruthy();
    expect(screen.getByText(/80,737/)).toBeTruthy();
    expect(screen.getByText(/115,984/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Taiwan & Sakishima/i })).toBeTruthy();
  });

  it('emits changed layer state when a shelter layer is toggled', async () => {
    const onLayersChange = vi.fn();
    render(
      <PreparednessPanel
        layers={DEFAULT_PREPAREDNESS_LAYERS}
        onLayersChange={onLayersChange}
        onFlyTo={vi.fn()}
        onSelectShelter={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByText(/Japan designated shelter/i)).toBeTruthy());
    fireEvent.click(screen.getByLabelText(/Japan designated shelter/i));
    expect(onLayersChange).toHaveBeenCalledWith({ ...DEFAULT_PREPAREDNESS_LAYERS, japanShelter: true });
  });

  it('switches to contacts and shows emergency numbers for the selected audience', async () => {
    render(
      <PreparednessPanel
        layers={DEFAULT_PREPAREDNESS_LAYERS}
        onLayersChange={vi.fn()}
        onFlyTo={vi.fn()}
        onSelectShelter={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getAllByRole('tab').length).toBe(4));
    fireEvent.click(screen.getByRole('tab', { name: /CONTACTS/i }));
    expect(screen.getByText('Taiwan — Police')).toBeTruthy();
    expect(screen.getByText('110')).toBeTruthy();
  });
});
