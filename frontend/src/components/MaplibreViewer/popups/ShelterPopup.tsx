'use client';

import React from 'react';
import { ExternalLink, MapPin } from 'lucide-react';
import { HudAwarePopup as Popup } from '@/components/map/HudAwarePopup';
import { useTranslation } from '@/i18n';
import { hazardKeysFromMask, shelterKindKey } from '@/lib/preparednessClient';

export interface ShelterPopupProps {
  shelter: Record<string, unknown>;
  onClose: () => void;
}

const KIND_COLOR: Record<string, string> = {
  air_raid: '#f59e0b',
  emergency: '#22c55e',
  shelter: '#38bdf8',
};

function asString(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value);
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function ShelterPopup({ shelter, onClose }: ShelterPopupProps) {
  const { t } = useTranslation();
  const lat = asNumber(shelter.lat);
  const lng = asNumber(shelter.lng);
  if (lat === null || lng === null) return null;

  const kind = shelterKindKey(asString(shelter.kind));
  const accent = KIND_COLOR[kind] || '#38bdf8';
  const name = asString(shelter.name) || asString(shelter.address);
  const address = asString(shelter.address);
  const municipality = asString(shelter.municipality) || asString(shelter.county);
  const capacity = shelter.capacity !== undefined && shelter.capacity !== null ? asString(shelter.capacity) : '';
  const floor = asString(shelter.floor);
  const category = asString(shelter.category);
  const note = asString(shelter.note);
  const accepted = asString(shelter.accepted);
  const source = asString(shelter.source);
  const country = asString(shelter.country);
  const hazardMask = asNumber(shelter.hazard_mask) ?? undefined;
  const hazards = hazardKeysFromMask(hazardMask).map((key) => t(`preparedness.hazards.${key}`));
  const sourceUrl = country === 'JP'
    ? 'https://www.gsi.go.jp/bousaichiri/hinanbasho.html'
    : 'https://adr.npa.gov.tw/adr-web/ShelterInfo.html';
  const sourceLabel = country === 'JP'
    ? 'GSI (Japan)'
    : source && source !== 'npa' && source !== 'npa-map'
      ? source
      : 'NPA / local open data (Taiwan)';

  return (
    <Popup
      longitude={lng}
      latitude={lat}
      closeButton={false}
      closeOnClick={false}
      onClose={onClose}
      className="threat-popup"
      maxWidth="340px"
    >
      <div
        className="map-popup min-w-[240px] bg-[#0a1424]"
        style={{ borderColor: `${accent}66` }}
      >
        <div className="flex items-start justify-between gap-2 border-b pb-1" style={{ borderColor: `${accent}33` }}>
          <div className="map-popup-title flex items-start gap-1.5" style={{ color: accent }}>
            <MapPin size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{name}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-[10px] text-[var(--text-muted)] hover:text-white"
          >
            ✕
          </button>
        </div>
        <div className="mt-1.5 text-[10px] font-mono tracking-wide" style={{ color: accent }}>
          {t(`preparedness.kinds.${kind}`)}
        </div>
        {address && (
          <div className="map-popup-row text-[11px]">
            <span className="text-[var(--text-muted)]">{t('preparedness.popup.address')}: </span>
            <span className="text-white">{address}</span>
          </div>
        )}
        {municipality && municipality !== address && (
          <div className="map-popup-row text-[11px]">
            <span className="text-[var(--text-muted)]">{t('preparedness.popup.municipality')}: </span>
            <span className="text-white">{municipality}</span>
          </div>
        )}
        {category && (
          <div className="map-popup-row text-[11px]">
            <span className="text-[var(--text-muted)]">{t('preparedness.popup.category')}: </span>
            <span className="text-white">{category}</span>
          </div>
        )}
        {capacity && (
          <div className="map-popup-row text-[11px]">
            <span className="text-[var(--text-muted)]">{t('preparedness.popup.capacity')}: </span>
            <span className="text-white">{capacity}</span>
          </div>
        )}
        {floor && (
          <div className="map-popup-row text-[11px]">
            <span className="text-[var(--text-muted)]">{t('preparedness.popup.floor')}: </span>
            <span className="text-white">{floor}</span>
          </div>
        )}
        {hazards.length > 0 && (
          <div className="map-popup-row text-[11px]">
            <span className="text-[var(--text-muted)]">{t('preparedness.popup.hazards')}: </span>
            <span className="text-white">{hazards.join(' / ')}</span>
          </div>
        )}
        {accepted && (
          <div className="map-popup-row text-[11px]">
            <span className="text-[var(--text-muted)]">{t('preparedness.popup.accepted')}: </span>
            <span className="text-white">{accepted}</span>
          </div>
        )}
        {note && (
          <div className="map-popup-row text-[11px]">
            <span className="text-[var(--text-muted)]">{t('preparedness.popup.note')}: </span>
            <span className="text-white">{note}</span>
          </div>
        )}
        <div className="mt-2 border-t border-white/10 pt-1.5 text-[9.5px] leading-relaxed text-[var(--text-muted)]">
          {t('preparedness.popup.disclaimer')}
        </div>
        <a
          href={sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 inline-flex items-center gap-1 text-[10px] text-cyan-300 hover:text-cyan-100"
        >
          {t('preparedness.popup.source')}: {sourceLabel}
          <ExternalLink size={9} aria-hidden="true" />
        </a>
      </div>
    </Popup>
  );
}
