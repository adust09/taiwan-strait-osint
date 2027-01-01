'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Check, ExternalLink, ListChecks } from 'lucide-react';
import { useTranslation } from '@/i18n';
import { pickLocalized, safeExternalUrl, type PrepOverview } from '@/lib/preparednessClient';

interface PrepareTabProps {
  overview: PrepOverview;
}

const CHECK_STORAGE_KEY = 'sb_preparedness_checks_v1';

export default function PrepareTab({ overview }: PrepareTabProps) {
  const { t, locale } = useTranslation();
  const [checked, setChecked] = useState<Record<string, boolean>>({});

  useEffect(() => {
    try {
      const raw = localStorage.getItem(CHECK_STORAGE_KEY);
      if (raw) setChecked(JSON.parse(raw) as Record<string, boolean>);
    } catch {
      /* ignore */
    }
  }, []);

  const toggle = (key: string) => {
    setChecked((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(CHECK_STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const checklists = overview.content.checklists || [];
  const links = useMemo(
    () => (overview.content.official_links || []).filter((link) =>
      ['tw_boca', 'jp_gsi', 'jnto_safety', 'mofa_zairyu', 'tw_1991', 'koryu', 'roc_jp'].includes(link.id),
    ),
    [overview.content.official_links],
  );

  return (
    <div className="flex flex-col gap-3 text-[12px]">
      <p className="rounded-lg border border-cyan-500/25 bg-cyan-950/15 px-2.5 py-2 text-[10.5px] leading-relaxed text-cyan-100/85">
        {t('preparedness.prepare.offlineNote')}
      </p>

      {checklists.map((section) => (
        <section key={section.id} className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2 text-[10px] font-mono tracking-[0.16em] text-[var(--text-muted)]">
            <ListChecks size={12} aria-hidden="true" />
            {pickLocalized(section.title, locale).toUpperCase()}
          </div>
          <ul className="flex flex-col gap-1.5">
            {section.items.map((item, index) => {
              const key = `${section.id}-${index}`;
              const isChecked = Boolean(checked[key]);
              return (
                <li key={key}>
                  <button
                    type="button"
                    onClick={() => toggle(key)}
                    aria-pressed={isChecked}
                    className={`flex w-full items-start gap-2 rounded-lg border px-2.5 py-2 text-left text-[11px] leading-relaxed ${
                      isChecked
                        ? 'border-green-500/40 bg-green-950/15 text-[var(--text-muted)]'
                        : 'border-[var(--border-primary)] bg-black/20 text-[var(--text-primary)] hover:border-cyan-400/40'
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        isChecked ? 'border-green-400/60 bg-green-500/20 text-green-300' : 'border-[var(--border-secondary)]'
                      }`}
                    >
                      {isChecked && <Check size={11} aria-hidden="true" />}
                    </span>
                    <span>{pickLocalized(item.text, locale)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <section className="flex flex-col gap-1.5 border-t border-[var(--border-primary)] pt-3">
        <div className="text-[10px] font-mono tracking-[0.16em] text-[var(--text-muted)]">
          {t('preparedness.prepare.links').toUpperCase()}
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
            <div className="flex items-center justify-between gap-2 text-[11px] text-cyan-200 group-hover:text-cyan-100">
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
