'use client';

import * as React from 'react';
import Link from 'next/link';
import { BarChart3, ShieldCheck, Workflow, Zap } from 'lucide-react';

const HIGHLIGHTS = [
  { icon: <BarChart3 className="h-4 w-4" />, title: 'Live pipeline intelligence', text: 'Weighted forecasts, stage velocity and rep leaderboards that update as your team sells.' },
  { icon: <Workflow className="h-4 w-4" />, title: 'Automation that follows through', text: 'Score leads, assign owners and trigger follow-ups without lifting a finger.' },
  { icon: <ShieldCheck className="h-4 w-4" />, title: 'Enterprise-ready controls', text: 'Granular roles, audit trails, two-factor auth and full tenant isolation.' },
];

export function AuthShell({
  title,
  subtitle,
  children,
  footer,
  wide,
}: {
  title: string;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="flex min-h-screen bg-bg text-fg">
      {/* Brand panel */}
      <aside
        className="relative hidden w-[46%] max-w-[640px] shrink-0 flex-col justify-between overflow-hidden p-10 lg:flex xl:p-14"
        style={{
          background:
            'radial-gradient(900px 500px at 0% 0%, rgba(118,87,246,0.55), transparent 60%), radial-gradient(700px 500px at 100% 100%, rgba(34,211,238,0.28), transparent 60%), linear-gradient(160deg, #10172a 0%, #0a0f1d 100%)',
        }}
      >
        <div className="relative z-10">
          <Link href="/" className="inline-flex items-center gap-3" aria-label="Velocity CRM home">
            <span className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-gradient-to-br from-[#7657F6] to-[#22D3EE] text-white shadow-[0_12px_32px_-10px_#7657F6]">
              <Zap className="h-6 w-6" fill="currentColor" />
            </span>
            <span className="leading-tight">
              <span className="block font-display text-[19px] font-extrabold tracking-tight text-white">Velocity CRM</span>
              <span className="block text-[12px] font-medium text-[#94a3c0]">Customer Relationship Management & Sales</span>
            </span>
          </Link>
        </div>

        <div className="relative z-10 max-w-md">
          <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1 text-[12px] font-semibold text-[#a7f3d0]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#a7f3d0]" aria-hidden="true" /> Built for revenue teams
          </p>
          <h2 className="font-display text-[34px] font-extrabold leading-[1.12] tracking-tight text-white xl:text-[40px]">
            Every lead, deal and conversation — moving in one direction.
          </h2>
          <ul className="mt-8 space-y-4">
            {HIGHLIGHTS.map((h) => (
              <li key={h.title} className="flex items-start gap-3.5">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] border border-white/10 bg-white/[0.07] text-[#b9a7ff]">{h.icon}</span>
                <span>
                  <span className="block text-sm font-bold text-white">{h.title}</span>
                  <span className="block text-[13px] leading-relaxed text-[#9fb0d1]">{h.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative z-10 flex items-center gap-5 text-[12px] font-medium text-[#8494b5]">
          <span>© {new Date().getFullYear()} Velocity CRM</span>
          <span aria-hidden="true">·</span>
          <span>Midnight Pulse design system</span>
        </div>

        {/* Decorative grid */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage: 'linear-gradient(rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.6) 1px, transparent 1px)',
            backgroundSize: '44px 44px',
            maskImage: 'radial-gradient(ellipse at center, black 30%, transparent 75%)',
          }}
        />
      </aside>

      {/* Form panel */}
      <main id="main-content" className="flex min-w-0 flex-1 flex-col items-center justify-center px-4 py-8 sm:px-8">
        <div className={wide ? 'w-full max-w-2xl' : 'w-full max-w-[420px]'}>
          <div className="mb-7 flex items-center gap-3 lg:hidden">
            <span className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-gradient-to-br from-[#7657F6] to-[#22D3EE] text-white">
              <Zap className="h-5 w-5" fill="currentColor" />
            </span>
            <span className="font-display text-lg font-extrabold tracking-tight text-fg">Velocity CRM</span>
          </div>
          <h1 className="font-display text-[26px] font-extrabold leading-tight tracking-tight text-fg sm:text-[28px]">{title}</h1>
          {subtitle ? <p className="mt-2 text-[14px] leading-relaxed text-muted">{subtitle}</p> : null}
          <div className="mt-7">{children}</div>
          {footer ? <div className="mt-6 text-center text-[13.5px] text-muted">{footer}</div> : null}
        </div>
      </main>
    </div>
  );
}

export function AuthCard({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`vc-panel p-6 sm:p-7 ${className}`}>{children}</div>;
}

export function FormAlert({ tone = 'danger', children }: { tone?: 'danger' | 'success' | 'warning' | 'info'; children: React.ReactNode }) {
  const tones = {
    danger: 'border-danger/30 bg-danger-soft text-danger',
    success: 'border-success/30 bg-success-soft text-success',
    warning: 'border-warning/30 bg-warning-soft text-warning',
    info: 'border-info/30 bg-info-soft text-info',
  };
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={`rounded-[10px] border px-3.5 py-3 text-[13px] leading-relaxed ${tones[tone]}`}>
      {children}
    </div>
  );
}
