'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Lock, X } from 'lucide-react';
import { useTranslation } from '@/i18n';
import { primeAdminSession } from '@/lib/adminSession';

interface AnalystModeModalProps {
  open: boolean;
  onClose: () => void;
  onUnlocked: () => void;
}

export default function AnalystModeModal({ open, onClose, onUnlocked }: AnalystModeModalProps) {
  const { t } = useTranslation();
  const [adminKey, setAdminKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setBusy(false);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 50);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!adminKey.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await primeAdminSession(adminKey.trim());
      setAdminKey('');
      onUnlocked();
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setError(message.includes('No admin key configured') ? t('appMode.notConfigured') : t('appMode.invalidKey'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9500] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="analyst-mode-title"
        className="sb-panel w-full max-w-md p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 text-amber-200">
            <Lock size={16} aria-hidden="true" />
            <h2 id="analyst-mode-title" className="text-[15px] font-semibold tracking-wide">
              {t('appMode.enterTitle')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('appMode.cancel')}
            className="rounded-md p-1 text-[var(--text-muted)] hover:bg-white/5 hover:text-white"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
        <p className="mt-3 text-[12px] leading-relaxed text-[var(--text-muted)]">{t('appMode.enterHint')}</p>
        <form onSubmit={submit} className="mt-4 flex flex-col gap-2">
          <label htmlFor="analyst-admin-key" className="text-[11px] font-mono tracking-wider text-cyan-200">
            {t('appMode.adminKey')}
          </label>
          <input
            ref={inputRef}
            id="analyst-admin-key"
            type="password"
            autoComplete="current-password"
            value={adminKey}
            onChange={(event) => setAdminKey(event.target.value)}
            className="rounded-lg border border-[var(--border-secondary)] bg-black/40 px-3 py-2 text-[13px] text-white outline-none focus:border-cyan-400/70"
          />
          {error && (
            <p role="alert" className="text-[11px] leading-relaxed text-red-300">
              {error}
            </p>
          )}
          <div className="mt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="rounded-lg border border-[var(--border-primary)] px-3 py-1.5 text-[11px] font-mono text-[var(--text-muted)] hover:border-cyan-500/40 hover:text-cyan-200 disabled:opacity-50"
            >
              {t('appMode.cancel')}
            </button>
            <button
              type="submit"
              disabled={busy || !adminKey.trim()}
              className="rounded-lg border border-amber-400/60 bg-amber-500/15 px-3 py-1.5 text-[11px] font-mono font-bold tracking-wider text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
            >
              {busy ? t('appMode.unlocking') : t('appMode.unlock')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
