'use client';

import { CURRENCIES } from '@/lib/constants';

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function currencySymbol(code?: string | null): string {
  return CURRENCIES.find((c) => c.code === (code || 'USD'))?.symbol ?? '$';
}

export function formatCurrency(value: number | null | undefined, currency = 'USD', opts: { compact?: boolean; decimals?: number } = {}): string {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  const symbol = currencySymbol(currency);
  const abs = Math.abs(n);
  if (opts.compact && abs >= 1000) {
    if (abs >= 1_000_000_000) return `${n < 0 ? '-' : ''}${symbol}${(abs / 1_000_000_000).toFixed(2)}B`;
    if (abs >= 1_000_000) return `${n < 0 ? '-' : ''}${symbol}${(abs / 1_000_000).toFixed(2)}M`;
    return `${n < 0 ? '-' : ''}${symbol}${(abs / 1000).toFixed(1)}K`;
  }
  const decimals = opts.decimals ?? 2;
  const formatted = abs.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return `${n < 0 ? '-' : ''}${symbol}${formatted}`;
}

export function formatNumber(value: number | null | undefined, decimals = 0): string {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return n.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export function formatPercent(value: number | null | undefined, decimals = 1): string {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return `${n.toFixed(decimals)}%`;
}

export function toDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const d = typeof value === 'string' ? new Date(value) : value;
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDate(value: string | Date | null | undefined, opts: { time?: boolean; short?: boolean; year?: boolean } = {}): string {
  const d = toDate(value);
  if (!d) return '—';
  const month = d.toLocaleString('en-US', { month: opts.short ? 'short' : 'short' });
  const day = d.getDate();
  const year = opts.year === false ? '' : `, ${d.getFullYear()}`;
  const base = `${month} ${day}${year}`;
  if (!opts.time) return base;
  return `${base}, ${d.toLocaleString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
}

export function formatDateTime(value: string | Date | null | undefined): string {
  return formatDate(value, { time: true });
}

export function dateInputValue(value: string | Date | null | undefined): string {
  const d = toDate(value);
  if (!d) return '';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function datetimeLocalValue(value: string | Date | null | undefined): string {
  const d = toDate(value);
  if (!d) return '';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}T${h}:${min}`;
}

export function relativeTime(value: string | Date | null | undefined): string {
  const d = toDate(value);
  if (!d) return '—';
  const diff = Date.now() - d.getTime();
  const abs = Math.abs(diff);
  const suffix = diff >= 0 ? 'ago' : 'from now';
  const min = Math.round(abs / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ${suffix}`;
  const hrs = Math.round(min / 60);
  if (hrs < 24) return `${hrs}h ${suffix}`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `${days}d ${suffix}`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months}mo ${suffix}`;
  return formatDate(d);
}

export function initials(first?: string | null, last?: string | null, fallback?: string | null): string {
  const a = (first || '').trim();
  const b = (last || '').trim();
  if (a || b) return `${a.charAt(0)}${b.charAt(0)}`.toUpperCase() || '?';
  const f = (fallback || '').trim();
  return f ? f.slice(0, 2).toUpperCase() : '?';
}

export function fullName(person?: { firstName?: string | null; lastName?: string | null } | null, fallback = 'Unassigned'): string {
  if (!person) return fallback;
  const name = `${person.firstName || ''} ${person.lastName || ''}`.trim();
  return name || fallback;
}

export function titleCase(value?: string | null): string {
  if (!value) return '';
  return value
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\bApi\b/g, 'API')
    .replace(/\bSmtp\b/g, 'SMTP')
    .replace(/\bCsv\b/g, 'CSV')
    .replace(/\bXlsx\b/g, 'XLSX')
    .replace(/\bPdf\b/g, 'PDF')
    .replace(/\b2Fa\b/g, '2FA');
}

/** Deterministic avatar/tag hue from a string. */
export function hueFromString(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) % 360;
  return h;
}

export function avatarStyle(seed: string): React.CSSProperties {
  const h = hueFromString(seed || '?');
  return { background: `linear-gradient(135deg, hsl(${h} 70% 52%), hsl(${(h + 40) % 360} 70% 42%))`, color: '#fff' };
}

export function truncate(value: string, max = 80): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1)}…`;
}

/** Simple named-entity rendering: turns URLs, emails and @mentions into links. */
export function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
