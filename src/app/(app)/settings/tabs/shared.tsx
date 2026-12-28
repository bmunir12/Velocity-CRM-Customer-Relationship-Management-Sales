'use client';

import * as React from 'react';
import { Ban } from 'lucide-react';
import { Card, Input } from '@/components/ui';
import { cn } from '@/lib/client/format';

/** A titled settings panel with optional actions and description. */
export function Panel({
  title,
  description,
  icon,
  actions,
  children,
  className,
  tone = 'default',
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  tone?: 'default' | 'danger';
}) {
  return (
    <Card className={cn('overflow-visible', tone === 'danger' && 'border-danger/30', className)}>
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex min-w-0 items-start gap-2.5">
          {icon ? (
            <span
              className={cn(
                'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px]',
                tone === 'danger' ? 'bg-danger-soft text-danger' : 'bg-primary-soft text-primary',
              )}
            >
              {icon}
            </span>
          ) : null}
          <div className="min-w-0">
            <h3 className={cn('text-[14px] font-bold text-fg', tone === 'danger' && 'text-danger')}>{title}</h3>
            {description ? <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">{description}</p> : null}
          </div>
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      <div className="p-4">{children}</div>
    </Card>
  );
}

/** Copy text to the clipboard. Falls back to a hidden textarea when the async clipboard API is unavailable. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy approach */
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', 'true');
    el.style.position = 'fixed';
    el.style.top = '-1000px';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

/** Small monospace block used to show secrets and recovery codes. */
export function CodeBlock({ children, className, label }: { children: React.ReactNode; className?: string; label?: string }) {
  return (
    <pre
      aria-label={label}
      className={cn(
        'vc-scroll whitespace-pre-wrap break-all rounded-[12px] border border-border bg-surface-2 px-3.5 py-3 font-mono text-[12.5px] leading-relaxed text-fg',
        className,
      )}
    >
      {children}
    </pre>
  );
}

/** Humanise an API module key such as `custom_fields` into `Custom fields`. */
export function humanizeKey(key: string): string {
  const s = key.replace(/[_.-]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Colours offered for tags, lookups and statuses. Drawn mostly from the Midnight Pulse palette. */
export const COLOR_PRESETS = [
  '#7657F6',
  '#5145CD',
  '#22D3EE',
  '#0EA5E9',
  '#2563EB',
  '#10B981',
  '#A7F3D0',
  '#F59E0B',
  '#F97316',
  '#EF4444',
  '#EC4899',
  '#8B5CF6',
  '#64748B',
  '#10172A',
];

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

/**
 * Swatch grid plus a native colour input and hex field. `allowNone` adds a "No colour" option
 * for lists (lookups) where a colour is optional.
 */
export function ColorPicker({
  value,
  onChange,
  allowNone = false,
  label = 'Color',
  presets = COLOR_PRESETS,
}: {
  value: string;
  onChange: (value: string) => void;
  allowNone?: boolean;
  label?: string;
  presets?: string[];
}) {
  const valid = HEX_RE.test(value);
  const safe = valid ? value : '#7657F6';
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`${label} presets`}>
        {presets.map((c) => {
          const active = valid && value.toLowerCase() === c.toLowerCase();
          return (
            <button
              key={c}
              type="button"
              onClick={() => onChange(c)}
              aria-label={`Use colour ${c}`}
              aria-pressed={active}
              title={c}
              className={cn(
                'h-7 w-7 rounded-full border-2 transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]',
                active ? 'border-fg ring-2 ring-primary/30' : 'border-surface shadow-[0_0_0_1px_var(--border)]',
              )}
              style={{ backgroundColor: c }}
            />
          );
        })}
        {allowNone ? (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="No colour"
            aria-pressed={!valid}
            title="No colour"
            className={cn(
              'inline-flex h-7 items-center gap-1 rounded-full border px-2 text-[12px] font-semibold transition-colors',
              !valid ? 'border-fg bg-surface-2 text-fg' : 'border-border text-muted hover:text-fg',
            )}
          >
            <Ban className="h-3 w-3" /> None
          </button>
        ) : null}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <input
          type="color"
          value={safe}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          aria-label="Pick a custom colour"
          className="h-10 w-12 cursor-pointer rounded-[9px] border border-border bg-surface p-0.5"
        />
        <Input
          value={value}
          onChange={(e) => onChange(e.target.value.trim())}
          placeholder={allowNone ? 'No colour' : '#7657F6'}
          maxLength={7}
          aria-label="Hex colour code"
          className="max-w-[128px] font-mono text-[13px] uppercase"
        />
        {valid ? <span className="h-8 w-8 rounded-[9px] border border-border" style={{ backgroundColor: value }} aria-hidden="true" /> : null}
        {!valid && value ? <span className="text-[12px] font-medium text-danger">Use a 6-digit hex code such as #7657F6</span> : null}
        {valid ? (
          <button type="button" onClick={() => onChange('')} className="text-[12px] font-semibold text-muted hover:text-fg">
            Clear
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** A compact status/usage stat for settings panels. */
export function UsageStat({ label, value, icon }: { label: string; value: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-[12px] border border-border bg-surface-2/50 px-3 py-2.5">
      {icon ? <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-surface text-primary">{icon}</span> : null}
      <div className="min-w-0">
        <p className="text-[12px] font-medium text-muted">{label}</p>
        <p className="truncate text-[16px] font-extrabold leading-tight tabular-nums text-fg">{value}</p>
      </div>
    </div>
  );
}
