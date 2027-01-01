'use client';

import React from 'react';
import { Languages, Lock, Shield, UserRound } from 'lucide-react';
import { LOCALES, useTranslation, type Locale } from '@/i18n';
import type { AppMode } from '@/lib/appMode';
import { CIVILIAN_ONLY_DEPLOYMENT } from '@/lib/deployment';

interface ModeSwitchProps {
  mode: AppMode;
  onRequestAnalyst: () => void;
  onSwitchCivilian: () => void;
}

export default function ModeSwitch({ mode, onRequestAnalyst, onSwitchCivilian }: ModeSwitchProps) {
  const { t, locale, setLocale } = useTranslation();
  const isAnalyst = mode === 'analyst';

  return (
    <div className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-[var(--border-primary)] bg-black/70 px-2 py-1.5 backdrop-blur-md">
      <span
        className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-mono font-bold tracking-[0.12em] ${
          isAnalyst
            ? 'border-amber-400/50 bg-amber-500/10 text-amber-200'
            : 'border-green-400/40 bg-green-500/10 text-green-200'
        }`}
      >
        {isAnalyst ? <Shield size={11} aria-hidden="true" /> : <UserRound size={11} aria-hidden="true" />}
        {isAnalyst ? t('appMode.analystBadge') : t('appMode.civilianBadge')}
      </span>
      {!CIVILIAN_ONLY_DEPLOYMENT && (
        isAnalyst ? (
          <button
            type="button"
            onClick={onSwitchCivilian}
            className="rounded-lg border border-[var(--border-primary)] px-2 py-1 text-[10px] font-mono tracking-[0.08em] text-cyan-200 hover:border-cyan-400/60 hover:bg-cyan-500/10"
          >
            {t('appMode.toCivilian')}
          </button>
        ) : (
          <button
            type="button"
            onClick={onRequestAnalyst}
            className="flex items-center gap-1 rounded-lg border border-amber-400/35 px-2 py-1 text-[10px] font-mono tracking-[0.08em] text-amber-200 hover:border-amber-300/70 hover:bg-amber-500/10"
          >
            <Lock size={10} aria-hidden="true" />
            {t('appMode.toAnalyst')}
          </button>
        )
      )}
      <label className="flex items-center gap-1 border-l border-[var(--border-primary)] pl-1.5 text-[10px] text-[var(--text-muted)]">
        <Languages size={11} aria-hidden="true" />
        <span className="sr-only">{t('appMode.language')}</span>
        <select
          aria-label={t('appMode.language')}
          value={locale}
          onChange={(event) => setLocale(event.target.value as Locale)}
          className="max-w-[6.5rem] rounded-md border border-transparent bg-transparent px-1 py-0.5 text-[10px] text-[var(--text-primary)] outline-none hover:border-[var(--border-primary)]"
        >
          {LOCALES.map((entry) => (
            <option key={entry.code} value={entry.code} className="bg-black text-white">
              {entry.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
