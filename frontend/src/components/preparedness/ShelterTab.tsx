'use client';

import React, { useCallback, useState } from 'react';
import { ExternalLink, Loader2, LocateFixed, MapPin } from 'lucide-react';
import { useTranslation } from '@/i18n';
import {
  fetchPreparednessNear,
  pickLocalized,
  shelterKindKey,
  type PrepNearResult,
  type PrepOverview,
  type PreparednessLayerState,
} from '@/lib/preparednessClient';

interface ShelterTabProps {
  overview: PrepOverview;
  layers: PreparednessLayerState;
  onLayersChange: (next: PreparednessLayerState) => void;
  onFlyTo: (lat: number, lng: number, zoom?: number) => void;
  onSelectShelter: (shelter: PrepNearResult) => void;
}

function toggleClass(active: boolean): string {
  return active
    ? 'border-cyan-400/70 bg-cyan-500/15 text-cyan-100'
    : 'border-[var(--border-primary)] bg-black/20 text-[var(--text-muted)] hover:border-cyan-500/40';
}

export default function ShelterTab({
  overview,
  layers,
  onLayersChange,
  onFlyTo,
  onSelectShelter,
}: ShelterTabProps) {
  const { t, locale } = useTranslation();
  const [status, setStatus] = useState<'idle' | 'locating' | 'loading' | 'ok' | 'error'>('idle');
  const [errorKey, setErrorKey] = useState<'locationDenied' | 'locationUnavailable' | 'fetchFailed' | null>(null);
  const [results, setResults] = useState<PrepNearResult[]>([]);

  const locate = useCallback(() => {
    setErrorKey(null);
    setResults([]);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setStatus('error');
      setErrorKey('locationUnavailable');
      return;
    }
    setStatus('locating');
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        setStatus('loading');
        try {
          const payload = await fetchPreparednessNear({
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            limit: 8,
          });
          setResults(payload.results || []);
          setStatus('ok');
        } catch {
          setResults([]);
          setStatus('error');
          setErrorKey('fetchFailed');
        }
      },
      (error) => {
        setResults([]);
        setStatus('error');
        setErrorKey(error.code === 1 ? 'locationDenied' : 'locationUnavailable');
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 },
    );
  }, []);

  const counts = {
    tw: overview.shelters.tw.total,
    jpEmergency: overview.shelters.jp.total_emergency ?? 0,
    jpShelter: overview.shelters.jp.total_shelter ?? 0,
  };
  const regions = overview.content.regions || [];
  const kindLabel = (kind: string | undefined) => t(`preparedness.kinds.${shelterKindKey(kind)}`);

  return (
    <div className="flex flex-col gap-3 text-[12px]">
      <section className="flex flex-col gap-2">
        <div className="text-[10px] font-mono tracking-[0.16em] text-[var(--text-muted)]">
          {t('preparedness.shelters.title').toUpperCase()}
        </div>
        <button
          type="button"
          onClick={locate}
          disabled={status === 'locating' || status === 'loading'}
          className="flex items-center justify-center gap-2 rounded-lg border border-cyan-400/50 bg-cyan-500/10 px-3 py-2 text-[11px] font-mono font-bold tracking-[0.14em] text-cyan-100 hover:bg-cyan-500/20 disabled:opacity-50"
        >
          {status === 'locating' || status === 'loading' ? (
            <Loader2 size={14} className="animate-spin" aria-hidden="true" />
          ) : (
            <LocateFixed size={14} aria-hidden="true" />
          )}
          {status === 'locating' || status === 'loading'
            ? t('preparedness.shelters.locating')
            : t('preparedness.shelters.geolocate')}
        </button>
        {status === 'error' && errorKey && (
          <p role="alert" className="text-[11px] leading-relaxed text-amber-300/90">
            {t(`preparedness.shelters.${errorKey}`)}
          </p>
        )}
        {status === 'ok' && results.length === 0 && (
          <p className="text-[11px] text-[var(--text-muted)]">{t('preparedness.shelters.noResults')}</p>
        )}
        {status === 'ok' && results.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <div className="text-[10px] font-mono tracking-[0.14em] text-[var(--text-muted)]">
              {t('preparedness.shelters.nearest').toUpperCase()}
            </div>
            {results.map((shelter) => (
              <button
                key={`${shelter.id}-${shelter.country}`}
                type="button"
                onClick={() => {
                  onSelectShelter(shelter);
                  onFlyTo(shelter.lat, shelter.lng, 14);
                }}
                className="group rounded-lg border border-[var(--border-primary)] bg-black/25 px-2.5 py-2 text-left hover:border-cyan-400/60 hover:bg-cyan-500/10"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-semibold leading-snug text-[var(--text-primary)] group-hover:text-cyan-100">
                    {shelter.name}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-cyan-300">
                    {shelter.distance_km.toFixed(1)} km
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[var(--text-muted)]">
                  <span className="rounded border border-cyan-500/25 px-1.5 py-0.5 text-cyan-300/90">
                    {kindLabel(shelter.kind)}
                  </span>
                  {shelter.county && <span>{shelter.county}</span>}
                  {shelter.municipality && <span>{shelter.municipality}</span>}
                </div>
                {shelter.address && (
                  <div className="mt-1 line-clamp-2 text-[10.5px] leading-snug text-[var(--text-muted)]">
                    {shelter.address}
                  </div>
                )}
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2 border-t border-[var(--border-primary)] pt-3">
        <div className="text-[10px] font-mono tracking-[0.16em] text-[var(--text-muted)]">
          {t('preparedness.shelters.region').toUpperCase()}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {regions.map((region) => (
            <button
              key={region.id}
              type="button"
              onClick={() => onFlyTo(region.center[1], region.center[0], region.zoom)}
              className="rounded-lg border border-[var(--border-primary)] bg-black/20 px-2 py-1.5 text-[11px] text-[var(--text-primary)] hover:border-cyan-400/50 hover:text-cyan-100"
            >
              {pickLocalized(region.label, locale)}
            </button>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-2 border-t border-[var(--border-primary)] pt-3">
        <div className="text-[10px] font-mono tracking-[0.16em] text-[var(--text-muted)]">
          {t('preparedness.shelters.layers').toUpperCase()}
        </div>
        {(
          [
            [
              'taiwan',
              'preparedness.shelters.twAirRaid',
              counts.tw,
            ],
            [
              'japanEmergency',
              'preparedness.shelters.jpEmergency',
              counts.jpEmergency,
            ],
            [
              'japanShelter',
              'preparedness.shelters.jpShelter',
              counts.jpShelter,
            ],
          ] as const
        ).map(([key, labelKey, count]) => (
          <label
            key={key}
            className={`flex cursor-pointer items-start justify-between gap-2 rounded-lg border px-2.5 py-2 ${toggleClass(layers[key])}`}
          >
            <span className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={layers[key]}
                onChange={(event) => onLayersChange({ ...layers, [key]: event.target.checked })}
                className="mt-0.5 h-3.5 w-3.5 accent-cyan-400"
              />
              <span
                aria-hidden="true"
                className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full border border-black/40"
                style={{
                  backgroundColor:
                    key === 'taiwan' ? '#f59e0b' : key === 'japanEmergency' ? '#22c55e' : '#38bdf8',
                }}
              />
              <span className="leading-snug">{t(labelKey)}</span>
            </span>
            <span className="shrink-0 font-mono text-[10px] opacity-80">{count.toLocaleString()}</span>
          </label>
        ))}
        <p className="text-[10px] leading-relaxed text-[var(--text-muted)]">
          {t('preparedness.shelters.zoomHint')}
        </p>
        <p className="text-[10px] leading-relaxed text-[var(--text-muted)]">
          {t('preparedness.shelters.japanOnlyNote')}
        </p>
      </section>

      <p className="border-t border-[var(--border-primary)] pt-2 text-[10px] leading-relaxed text-amber-200/80">
        {t('preparedness.shelters.disclaimer')}
      </p>
      <a
        href="https://adr.npa.gov.tw/adr-web/ShelterInfo.html"
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-1.5 text-[10.5px] text-cyan-300 hover:text-cyan-100"
      >
        <MapPin size={11} aria-hidden="true" />
        {t('preparedness.shelters.officialMap')}
        <ExternalLink size={10} aria-hidden="true" />
      </a>
    </div>
  );
}
