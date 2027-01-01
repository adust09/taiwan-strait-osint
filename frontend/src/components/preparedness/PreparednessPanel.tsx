'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, Home, ListChecks, Phone, ShieldAlert } from 'lucide-react';
import { useTranslation } from '@/i18n';
import {
  fetchPreparednessOverview,
  pickLocalized,
  type PrepNearResult,
  type PrepOverview,
  type PreparednessLayerState,
} from '@/lib/preparednessClient';
import AlertsTab from './AlertsTab';
import ContactsTab from './ContactsTab';
import PrepareTab from './PrepareTab';
import ShelterTab from './ShelterTab';

type TabId = 'shelters' | 'alerts' | 'contacts' | 'prepare';

interface PreparednessPanelProps {
  layers: PreparednessLayerState;
  onLayersChange: (next: PreparednessLayerState) => void;
  onFlyTo: (lat: number, lng: number, zoom?: number) => void;
  onSelectShelter: (shelter: PrepNearResult) => void;
}

const TABS: Array<{ id: TabId; labelKey: string; icon: React.ReactNode }> = [
  { id: 'shelters', labelKey: 'preparedness.tabs.shelters', icon: <Home size={12} aria-hidden="true" /> },
  { id: 'alerts', labelKey: 'preparedness.tabs.alerts', icon: <ShieldAlert size={12} aria-hidden="true" /> },
  { id: 'contacts', labelKey: 'preparedness.tabs.contacts', icon: <Phone size={12} aria-hidden="true" /> },
  { id: 'prepare', labelKey: 'preparedness.tabs.prepare', icon: <ListChecks size={12} aria-hidden="true" /> },
];

export default function PreparednessPanel({
  layers,
  onLayersChange,
  onFlyTo,
  onSelectShelter,
}: PreparednessPanelProps) {
  const { t, locale } = useTranslation();
  const [tab, setTab] = useState<TabId>('shelters');
  const [overview, setOverview] = useState<PrepOverview | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchPreparednessOverview()
      .then((payload) => {
        if (!cancelled) {
          setOverview(payload);
          setError(false);
        }
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const disclaimer = overview ? pickLocalized(overview.content.disclaimer, locale) : '';

  return (
    <div className="sb-panel flex flex-col overflow-hidden" aria-label={t('preparedness.title')}>
      <div className="border-b border-[var(--border-primary)] px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="sb-title text-cyan-300">{t('preparedness.title')}</div>
            <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">{t('preparedness.subtitle')}</div>
          </div>
          <span className="rounded border border-green-500/35 bg-green-950/20 px-1.5 py-0.5 text-[9px] font-mono tracking-[0.1em] text-green-300">
            {t('preparedness.readOnly')}
          </span>
        </div>
        <div className="mt-2.5 grid grid-cols-4 gap-1" role="tablist" aria-label={t('preparedness.title')}>
          {TABS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={tab === entry.id}
              onClick={() => setTab(entry.id)}
              className={`flex flex-col items-center gap-1 rounded-lg border px-1 py-1.5 text-[9px] font-mono tracking-[0.06em] ${
                tab === entry.id
                  ? 'border-cyan-400/70 bg-cyan-500/15 text-cyan-100'
                  : 'border-[var(--border-primary)] bg-black/20 text-[var(--text-muted)] hover:border-cyan-500/40 hover:text-cyan-200'
              }`}
            >
              {entry.icon}
              <span>{t(entry.labelKey)}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="max-h-[calc(100vh-15rem)] overflow-y-auto styled-scrollbar px-3 py-3">
        {error && (
          <div role="alert" className="mb-3 flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
            <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{t('backend.offline')}</span>
          </div>
        )}
        {!overview && !error && (
          <div className="flex flex-col gap-2" aria-busy="true">
            {[80, 64, 72, 52].map((w) => (
              <span key={w} className="sb-skel h-4 rounded-md" style={{ width: `${w}%` }} />
            ))}
          </div>
        )}
        {overview && tab === 'shelters' && (
          <ShelterTab
            overview={overview}
            layers={layers}
            onLayersChange={onLayersChange}
            onFlyTo={onFlyTo}
            onSelectShelter={onSelectShelter}
          />
        )}
        {overview && tab === 'alerts' && <AlertsTab overview={overview} />}
        {overview && tab === 'contacts' && <ContactsTab overview={overview} />}
        {overview && tab === 'prepare' && <PrepareTab overview={overview} />}
      </div>

      {disclaimer && (
        <div className="border-t border-[var(--border-primary)] px-3 py-2 text-[9.5px] leading-relaxed text-[var(--text-muted)]">
          {disclaimer}
        </div>
      )}
    </div>
  );
}
