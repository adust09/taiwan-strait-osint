'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { useTranslation } from '@/i18n';
import {
  fetchPreparednessAlerts,
  pickLocalized,
  safeExternalUrl,
  type PrepAlertsResponse,
  type PrepOverview,
} from '@/lib/preparednessClient';

interface AlertsTabProps {
  overview: PrepOverview;
}

function formatTime(value: string, locale: string): string {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString(locale, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function AlertsTab({ overview }: AlertsTabProps) {
  const { t, locale } = useTranslation();
  const [data, setData] = useState<PrepAlertsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (refresh: boolean) => {
    setLoading(true);
    try {
      const payload = await fetchPreparednessAlerts(refresh);
      setData(payload);
    } catch {
      setData({ fetched_at: new Date().toISOString(), alerts: [], counts: { ncdr: 0, jma: 0 }, errors: ['unavailable'] });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  const alerts = data?.alerts || [];
  const links = overview.content.official_links || [];

  return (
    <div className="flex flex-col gap-3 text-[12px]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[10px] font-mono tracking-[0.16em] text-[var(--text-muted)]">
          <ShieldAlert size={13} className="text-amber-300" aria-hidden="true" />
          {t('preparedness.alerts.title').toUpperCase()}
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={loading}
          className="flex items-center gap-1 rounded-md border border-[var(--border-primary)] px-2 py-1 text-[10px] font-mono text-cyan-300 hover:border-cyan-400/60 disabled:opacity-50"
        >
          {loading ? <Loader2 size={11} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={11} aria-hidden="true" />}
          {t('preparedness.alerts.refresh')}
        </button>
      </div>

      {loading && !data && (
        <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
          <Loader2 size={13} className="animate-spin" aria-hidden="true" />
          {t('preparedness.alerts.loading')}
        </div>
      )}

      {data && (
        <div className="text-[10px] text-[var(--text-muted)]">
          {t('preparedness.alerts.fetched').replace('{time}', formatTime(data.fetched_at, locale))}
        </div>
      )}

      {data && data.errors.length > 0 && (
        <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[10.5px] text-amber-200/90">
          {t('preparedness.alerts.error')}
        </p>
      )}

      {data && alerts.length === 0 && (
        <p className="rounded-lg border border-[var(--border-primary)] bg-black/20 px-2.5 py-2 text-[11px] text-[var(--text-muted)]">
          {t('preparedness.alerts.empty')}
        </p>
      )}

      {alerts.length > 0 && (
        <div className="flex flex-col gap-2">
          {alerts.map((alert) => {
            const isJp = alert.country === 'JP';
            const alertUrl = safeExternalUrl(alert.url);
            return (
              <article
                key={`${alert.source}-${alert.id}`}
                className={`rounded-lg border px-2.5 py-2 ${
                  isJp
                    ? 'border-sky-500/30 bg-sky-950/20'
                    : 'border-amber-500/30 bg-amber-950/15'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[9px] font-mono tracking-[0.1em] ${
                      isJp
                        ? 'border-sky-400/40 text-sky-300'
                        : 'border-amber-400/40 text-amber-300'
                    }`}
                  >
                    {alert.publisher || alert.source} · {alert.category}
                  </span>
                  {alert.updated && (
                    <time className="shrink-0 font-mono text-[9.5px] text-[var(--text-muted)]" dateTime={alert.updated}>
                      {formatTime(alert.updated, locale)}
                    </time>
                  )}
                </div>
                <h4 className="mt-1.5 text-[12px] font-semibold leading-snug text-[var(--text-primary)]">
                  {alert.title}
                </h4>
                {alert.summary && (
                  <p className="mt-1 whitespace-pre-line text-[10.5px] leading-relaxed text-[var(--text-muted)]">
                    {alert.summary}
                  </p>
                )}
                {alertUrl && (
                  <a
                    href={alertUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1.5 inline-flex items-center gap-1 text-[10px] text-cyan-300 hover:text-cyan-100"
                  >
                    {t('preparedness.alerts.open')}
                    <ExternalLink size={10} aria-hidden="true" />
                  </a>
                )}
              </article>
            );
          })}
        </div>
      )}

      <section className="flex flex-col gap-1.5 border-t border-[var(--border-primary)] pt-3">
        <div className="text-[10px] font-mono tracking-[0.16em] text-[var(--text-muted)]">
          {t('preparedness.alerts.officialLinks').toUpperCase()}
        </div>
        {links.map((link) => {
          const linkUrl = safeExternalUrl(link.url);
          if (!linkUrl) return null;
          return (
          <a
            key={link.id}
            href={linkUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="group rounded-lg border border-transparent px-2 py-1.5 hover:border-[var(--border-primary)] hover:bg-black/20"
          >
            <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-cyan-200 group-hover:text-cyan-100">
              <span>{pickLocalized(link.label, locale)}</span>
              <ExternalLink size={10} className="shrink-0" aria-hidden="true" />
            </div>
            {link.description && (
              <p className="mt-0.5 text-[10px] leading-snug text-[var(--text-muted)]">
                {pickLocalized(link.description, locale)}
              </p>
            )}
          </a>
          );
        })}
      </section>
    </div>
  );
}
