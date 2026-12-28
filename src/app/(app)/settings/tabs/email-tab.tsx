'use client';

import * as React from 'react';
import Link from 'next/link';
import { FileText, Mail, PenLine, Send, Server, Signature } from 'lucide-react';
import { useAuth } from '@/components/app/auth-provider';
import { SignaturesPanel, SmtpSettingsPanel, TemplatesPanel } from '@/components/app/email-manage';

const SECTIONS = [
  { id: 'email-smtp', label: 'SMTP delivery', icon: Server },
  { id: 'email-templates', label: 'Templates', icon: FileText },
  { id: 'email-signatures', label: 'Signatures', icon: Signature },
];

export default function EmailTab() {
  const { can } = useAuth();
  const canManage = can('communications.manage');
  const canEdit = canManage || can('settings.update');

  const jump = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="space-y-5">
      {/* Intro + in-panel navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-border bg-surface-2/50 px-3.5 py-3">
        <p className="flex min-w-0 flex-1 basis-[280px] items-start gap-2 text-[12.5px] leading-relaxed text-fg-2">
          <Mail className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <span>
            Velocity CRM sends email through your own SMTP server — nothing is simulated. Configure delivery below, then create shared templates and your personal signatures. To send an email from a lead, contact, company or deal, use the{' '}
            <Link href="/communications?tab=send" className="font-semibold text-primary hover:underline">
              composer in Communications
            </Link>
            .
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          {SECTIONS.map((s) => {
            const Icon = s.icon;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => jump(s.id)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 text-[12px] font-semibold text-fg-2 transition-colors hover:border-primary/40 hover:text-primary"
              >
                <Icon className="h-3.5 w-3.5" />
                {s.label}
              </button>
            );
          })}
        </div>
      </div>

      <section id="email-smtp" aria-label="SMTP delivery settings" className="scroll-mt-24">
        <SmtpSettingsPanel canEdit={canEdit} />
      </section>

      <div className="flex items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-primary-soft text-primary">
          <PenLine className="h-4 w-4" />
        </span>
        <div>
          <h2 className="text-[16px] font-bold text-fg">Templates &amp; signatures</h2>
          <p className="text-[12.5px] text-muted">Shared templates for your whole team, plus personal signatures appended to emails you send.</p>
        </div>
        {can('communications.send') ? (
          <Link
            href="/communications?tab=send"
            className="ml-auto inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] border border-border bg-surface px-3 text-[12.5px] font-semibold text-fg-2 transition-colors hover:border-primary/40 hover:text-primary"
          >
            <Send className="h-3.5 w-3.5" /> Open composer
          </Link>
        ) : null}
      </div>

      <section id="email-templates" aria-label="Email templates" className="scroll-mt-24">
        <TemplatesPanel canManage={canManage} />
      </section>

      <section id="email-signatures" aria-label="Email signatures" className="scroll-mt-24 border-t border-border pt-6">
        <SignaturesPanel />
      </section>

      {!canEdit && !canManage ? (
        <p className="px-1 text-[12px] leading-relaxed text-muted">
          You can view email settings. Changing SMTP delivery requires <span className="font-semibold text-fg-2">communications.manage</span> or{' '}
          <span className="font-semibold text-fg-2">settings.update</span>; creating shared templates requires{' '}
          <span className="font-semibold text-fg-2">communications.manage</span>.
        </p>
      ) : null}
    </div>
  );
}
