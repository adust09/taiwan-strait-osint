'use client';

import React, { useMemo, useState } from 'react';
import { ExternalLink, Phone } from 'lucide-react';
import { useTranslation } from '@/i18n';
import { pickLocalized, safeExternalUrl, type PrepOverview } from '@/lib/preparednessClient';

interface ContactsTabProps {
  overview: PrepOverview;
}

function telHref(phone: string): string {
  const cleaned = phone.replace(/[^\d+]/g, '');
  return `tel:${cleaned}`;
}

export default function ContactsTab({ overview }: ContactsTabProps) {
  const { t, locale } = useTranslation();
  const audiences = overview.content.audiences || [];
  const defaultAudience = useMemo(() => {
    if (locale === 'ja') return 'jp_in_jp';
    if (locale.startsWith('zh')) return 'tw_in_tw';
    return 'tw_in_tw';
  }, [locale]);
  const [audience, setAudience] = useState(defaultAudience);
  const activeAudience = audiences.some((entry) => entry.id === audience) ? audience : audiences[0]?.id || 'tw_in_tw';

  const numbers = overview.content.emergency_numbers.filter((entry) => entry.audiences.includes(activeAudience));
  const contacts = overview.content.contacts.filter((entry) => entry.audiences.includes(activeAudience));
  const links = overview.content.official_links.filter((entry) => entry.audiences.includes(activeAudience));

  return (
    <div className="flex flex-col gap-3 text-[12px]">
      <section className="flex flex-col gap-1.5">
        <div className="text-[10px] font-mono tracking-[0.16em] text-[var(--text-muted)]">
          {t('preparedness.contacts.audience').toUpperCase()}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {audiences.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => setAudience(entry.id)}
              className={`rounded-lg border px-2 py-1.5 text-left text-[10.5px] leading-snug ${
                activeAudience === entry.id
                  ? 'border-cyan-400/70 bg-cyan-500/15 text-cyan-100'
                  : 'border-[var(--border-primary)] bg-black/20 text-[var(--text-muted)] hover:border-cyan-500/40'
              }`}
            >
              {pickLocalized(entry.label, locale)}
            </button>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-1.5 border-t border-[var(--border-primary)] pt-3">
        <div className="text-[10px] font-mono tracking-[0.16em] text-[var(--text-muted)]">
          {t('preparedness.contacts.emergencyNumbers').toUpperCase()}
        </div>
        {numbers.map((entry) => (
          <div key={entry.id} className="rounded-lg border border-amber-500/25 bg-amber-950/10 px-2.5 py-2">
            <div className="flex items-start justify-between gap-2">
              <span className="text-[11px] font-semibold leading-snug text-[var(--text-primary)]">
                {pickLocalized(entry.label, locale)}
              </span>
              <a
                href={telHref(entry.number)}
                className="flex shrink-0 items-center gap-1 rounded-md border border-amber-400/40 px-2 py-0.5 font-mono text-[12px] font-bold text-amber-200 hover:bg-amber-400/10"
              >
                <Phone size={11} aria-hidden="true" />
                {entry.number}
              </a>
            </div>
            {entry.note && (
              <p className="mt-1 text-[10px] leading-relaxed text-[var(--text-muted)]">
                {pickLocalized(entry.note, locale)}
              </p>
            )}
          </div>
        ))}
        <p className="text-[9.5px] leading-relaxed text-[var(--text-muted)]">
          {t('preparedness.contacts.hoursNote')}
        </p>
      </section>

      <section className="flex flex-col gap-1.5 border-t border-[var(--border-primary)] pt-3">
        <div className="text-[10px] font-mono tracking-[0.16em] text-[var(--text-muted)]">
          {t('preparedness.contacts.keyContacts').toUpperCase()}
        </div>
        {contacts.map((contact) => {
          const name = pickLocalized(contact.name, locale);
          const phones = [contact.phone, contact.emergency_phone, contact.alt_phone].filter(Boolean) as string[];
          const contactUrl = safeExternalUrl(contact.url);
          return (
            <div key={contact.id} className="rounded-lg border border-[var(--border-primary)] bg-black/20 px-2.5 py-2">
              <div className="text-[11px] font-semibold leading-snug text-[var(--text-primary)]">{name}</div>
              {phones.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {phones.map((phone) => (
                    <a
                      key={phone}
                      href={telHref(phone.split('/')[0].trim())}
                      className="inline-flex items-center gap-1 rounded-md border border-cyan-500/30 px-2 py-0.5 font-mono text-[10.5px] text-cyan-200 hover:bg-cyan-500/10"
                    >
                      <Phone size={10} aria-hidden="true" />
                      {phone}
                    </a>
                  ))}
                </div>
              )}
              {contact.emergency_note && (
                <p className="mt-1.5 text-[10px] leading-relaxed text-[var(--text-muted)]">
                  {pickLocalized(contact.emergency_note, locale)}
                </p>
              )}
              {contact.address && (
                <p className="mt-1 text-[10px] leading-relaxed text-[var(--text-muted)]">
                  {pickLocalized(contact.address, locale)}
                </p>
              )}
              {contactUrl && (
                <a
                  href={contactUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1.5 inline-flex items-center gap-1 text-[10px] text-cyan-300 hover:text-cyan-100"
                >
                  {t('preparedness.contacts.source')}
                  <ExternalLink size={10} aria-hidden="true" />
                </a>
              )}
            </div>
          );
        })}
      </section>

      <section className="flex flex-col gap-1.5 border-t border-[var(--border-primary)] pt-3">
        <div className="text-[10px] font-mono tracking-[0.16em] text-[var(--text-muted)]">
          {t('preparedness.contacts.officialLinks').toUpperCase()}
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
              className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1 text-[10.5px] text-cyan-200 hover:bg-black/20 hover:text-cyan-100"
            >
              <span>{pickLocalized(link.label, locale)}</span>
              <ExternalLink size={10} className="shrink-0" aria-hidden="true" />
            </a>
          );
        })}
      </section>
    </div>
  );
}
