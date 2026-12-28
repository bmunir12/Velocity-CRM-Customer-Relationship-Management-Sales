'use client';

import * as React from 'react';
import { toast } from 'sonner';
import {
  Calculator,
  Flame,
  Info,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Thermometer,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { Badge, Button, Card, ConfirmDialog, DropdownMenu, Field, Input, Modal, Select, Skeleton, Switch } from '@/components/ui';
import { ErrorBlock } from '@/components/app/common';
import { FormError, FormGrid } from '@/components/app/form';
import { applyApiError } from '@/components/app/crm-forms';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { cn } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';
import type { SettingsTabProps } from '../settings-client';
import { Panel } from './shared';

interface RuleRow {
  id: string;
  name: string;
  field: string;
  operator: string;
  value: string | null;
  points: number;
  isActive: boolean;
  createdAt?: string;
}

interface ScoringField {
  value: string;
  label: string;
  numeric?: boolean;
}

interface ScoringResponse {
  rules: RuleRow[];
  fields: ScoringField[];
  thresholds: { warm: number; hot: number };
}

const OPERATORS: Array<{ value: string; label: string; phrase: string; needsValue: boolean }> = [
  { value: 'equals', label: 'equals', phrase: 'is', needsValue: true },
  { value: 'not_equals', label: 'does not equal', phrase: 'is not', needsValue: true },
  { value: 'contains', label: 'contains', phrase: 'contains', needsValue: true },
  { value: 'greater_than', label: 'is greater than', phrase: 'is greater than', needsValue: true },
  { value: 'less_than', label: 'is less than', phrase: 'is less than', needsValue: true },
  { value: 'is_empty', label: 'is empty', phrase: 'is empty', needsValue: false },
  { value: 'not_empty', label: 'is not empty', phrase: 'is not empty', needsValue: false },
];

function operatorInfo(op: string) {
  return OPERATORS.find((o) => o.value === op) ?? { value: op, label: op, phrase: op, needsValue: true };
}

const FORM_ID = 'scoring-rule-form';

export default function ScoringTab({ onNavigate }: SettingsTabProps) {
  const { can } = useAuth();
  const canManage = can('scoring.manage');
  const res = useApi<ScoringResponse>('/scoring-rules');
  const rules = React.useMemo(() => res.data?.rules ?? [], [res.data]);
  const fields = React.useMemo(() => res.data?.fields ?? [], [res.data]);
  const thresholds = res.data?.thresholds ?? { warm: 30, hot: 60 };

  const fieldLabels = React.useMemo(() => {
    const map: Record<string, string> = {};
    for (const f of fields) map[f.value] = f.label;
    return map;
  }, [fields]);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<RuleRow | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState<RuleRow | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [toggling, setToggling] = React.useState<string | null>(null);
  const [recomputing, setRecomputing] = React.useState(false);
  const [confirmRecompute, setConfirmRecompute] = React.useState(false);

  // Form state
  const [name, setName] = React.useState('');
  const [field, setField] = React.useState('source');
  const [operator, setOperator] = React.useState('equals');
  const [value, setValue] = React.useState('');
  const [points, setPoints] = React.useState('10');
  const [isActive, setIsActive] = React.useState(true);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const selectedField = fields.find((f) => f.value === field);
  const opInfo = operatorInfo(operator);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setField(fields[0]?.value ?? 'source');
    setOperator('equals');
    setValue('');
    setPoints('10');
    setIsActive(true);
    setErrors({});
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (r: RuleRow) => {
    setEditing(r);
    setName(r.name);
    setField(r.field);
    setOperator(r.operator);
    setValue(r.value ?? '');
    setPoints(String(r.points));
    setIsActive(r.isActive);
    setErrors({});
    setFormError(null);
    setFormOpen(true);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = 'Give the rule a name.';
    const numeric = selectedField?.numeric;
    if (opInfo.needsValue) {
      if (!value.trim()) next.value = 'Enter a value to compare against.';
      else if (numeric && !Number.isFinite(Number(value.trim()))) next.value = 'This field is numeric — enter a number.';
    }
    const pts = Number(points);
    if (points.trim() === '' || !Number.isFinite(pts) || !Number.isInteger(pts)) next.points = 'Enter a whole number of points.';
    else if (pts < -500 || pts > 500) next.points = 'Points must be between -500 and 500.';
    if (Object.keys(next).length > 0) {
      setErrors(next);
      setFormError('Please fix the highlighted fields.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        field,
        operator,
        value: opInfo.needsValue ? value.trim() : null,
        points: pts,
        isActive,
      };
      if (editing) await api(`/scoring-rules/${editing.id}`, { method: 'PATCH', body: payload });
      else await api('/scoring-rules', { method: 'POST', body: payload });
      toast.success(editing ? 'Scoring rule updated.' : 'Scoring rule created. Run “Recompute scores” to apply it to existing leads.');
      setFormOpen(false);
      res.refresh();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save the scoring rule.');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (r: RuleRow, next: boolean) => {
    setToggling(r.id);
    try {
      await api(`/scoring-rules/${r.id}`, { method: 'PATCH', body: { isActive: next } });
      toast.success(next ? `“${r.name}” is active again.` : `“${r.name}” paused.`);
      res.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setToggling(null);
    }
  };

  const removeRule = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await api(`/scoring-rules/${confirmDelete.id}`, { method: 'DELETE' });
      toast.success('Scoring rule deleted.');
      setConfirmDelete(null);
      res.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const recompute = async () => {
    setRecomputing(true);
    try {
      const out = await api<{ recomputed: number }>('/scoring-rules/recompute', { method: 'POST' });
      toast.success(`Recalculated scores for ${out.recomputed} lead${out.recomputed === 1 ? '' : 's'}.`);
      setConfirmRecompute(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRecomputing(false);
    }
  };

  if (res.loading && !res.data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-[124px] w-full rounded-[16px]" />
        <Skeleton className="h-[280px] w-full rounded-[16px]" />
        <Skeleton className="h-[220px] w-full rounded-[16px]" />
      </div>
    );
  }
  if (res.error && !res.data) {
    return (
      <Card>
        <ErrorBlock message={res.error} onRetry={res.refresh} />
      </Card>
    );
  }

  const activeRules = rules.filter((r) => r.isActive);
  const positivePoints = activeRules.filter((r) => r.points > 0).reduce((s, r) => s + r.points, 0);
  const negativePoints = activeRules.filter((r) => r.points < 0).reduce((s, r) => s + r.points, 0);

  return (
    <div className="space-y-4">
      {/* Thresholds */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3.5">
          <div className="flex items-start gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-primary-soft text-primary">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-[14px] font-bold text-fg">Score thresholds</h3>
              <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">
                A lead&apos;s score is the sum of points from every active rule it matches. Scores at or above a threshold get the matching rating.
              </p>
            </div>
          </div>
          {can('settings.view') ? (
            <Button variant="secondary" size="sm" leftIcon={<Pencil className="h-3.5 w-3.5" />} onClick={() => onNavigate('organization')}>
              Edit thresholds
            </Button>
          ) : null}
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-3">
          <div className="rounded-[12px] border border-warning/35 bg-warning-soft/60 px-3.5 py-3">
            <p className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-warning">
              <Thermometer className="h-3.5 w-3.5" /> Warm lead
            </p>
            <p className="mt-1 text-[24px] font-extrabold leading-none tabular-nums text-fg">
              {thresholds.warm}+ <span className="text-[12px] font-semibold text-muted">points</span>
            </p>
            <p className="mt-1.5 text-[12px] leading-snug text-muted">Shown with a warm badge so reps know to follow up soon.</p>
          </div>
          <div className="rounded-[12px] border border-danger/30 bg-danger-soft/60 px-3.5 py-3">
            <p className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-danger">
              <Flame className="h-3.5 w-3.5" /> Hot lead
            </p>
            <p className="mt-1 text-[24px] font-extrabold leading-none tabular-nums text-fg">
              {thresholds.hot}+ <span className="text-[12px] font-semibold text-muted">points</span>
            </p>
            <p className="mt-1.5 text-[12px] leading-snug text-muted">Prioritise these leads — they show the strongest buying signals.</p>
          </div>
          <div className="rounded-[12px] border border-border bg-surface-2/50 px-3.5 py-3">
            <p className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">
              <Calculator className="h-3.5 w-3.5" /> Active rule potential
            </p>
            <p className="mt-1 flex items-baseline gap-1.5 text-[24px] font-extrabold leading-none tabular-nums text-fg">
              <span className="text-success">+{positivePoints}</span>
              <span className="text-[16px] text-muted">/</span>
              <span className="text-danger">{negativePoints}</span>
            </p>
            <p className="mt-1.5 text-[12px] leading-snug text-muted">
              {activeRules.length} active rule{activeRules.length === 1 ? '' : 's'} out of {rules.length} — maximum positive and negative points.
            </p>
          </div>
        </div>
      </Card>

      {/* Rules */}
      <Panel
        icon={<Sparkles className="h-4 w-4" />}
        title={`Scoring rules (${rules.length})`}
        description="Rules evaluate a lead's fields and engagement history. Matching active rules add or subtract points."
        actions={
          <>
            <Button variant="ghost" size="icon-sm" aria-label="Refresh scoring rules" title="Refresh" onClick={res.refresh} disabled={res.loading}>
              <RefreshCw className={cn('h-4 w-4', res.loading && 'animate-spin')} />
            </Button>
            {canManage ? (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Calculator className="h-3.5 w-3.5" />}
                  onClick={() => setConfirmRecompute(true)}
                  disabled={recomputing}
                >
                  Recompute scores
                </Button>
                <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                  New rule
                </Button>
              </>
            ) : null}
          </>
        }
      >
        {rules.length === 0 ? (
          <div className="rounded-[12px] border border-dashed border-border px-4 py-9 text-center">
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-[13px] bg-primary-soft text-primary">
              <Sparkles className="h-5 w-5" />
            </span>
            <h4 className="mt-3 text-[14.5px] font-bold text-fg">No scoring rules yet</h4>
            <p className="mx-auto mt-1 max-w-md text-[13px] leading-relaxed text-muted">
              Create rules to score leads automatically — for example add 25 points when the source is a referral, or subtract 10 when there is no email address.
            </p>
            {canManage ? (
              <Button className="mt-4" size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                Create your first rule
              </Button>
            ) : null}
          </div>
        ) : (
          <ul className="space-y-2">
            {rules.map((r) => {
              const op = operatorInfo(r.operator);
              const positive = r.points > 0;
              return (
                <li
                  key={r.id}
                  className={cn(
                    'flex flex-wrap items-center gap-3 rounded-[12px] border px-3.5 py-3 transition-opacity',
                    r.isActive ? 'border-border bg-surface' : 'border-border bg-surface-2/40 opacity-70',
                  )}
                >
                  <span
                    className={cn(
                      'flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px]',
                      positive ? 'bg-success-soft text-success' : r.points < 0 ? 'bg-danger-soft text-danger' : 'bg-surface-3 text-fg-2',
                    )}
                  >
                    {positive ? <TrendingUp className="h-[18px] w-[18px]" /> : <TrendingDown className="h-[18px] w-[18px]" />}
                  </span>
                  <div className="min-w-0 flex-1 basis-[240px]">
                    <p className="flex flex-wrap items-center gap-1.5 text-[13.5px] font-bold text-fg">
                      {r.name}
                      {!r.isActive ? <Badge tone="muted">Paused</Badge> : null}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1 text-[12px] text-muted">
                      When <span className="font-semibold text-fg-2">{fieldLabels[r.field] ?? r.field}</span>
                      <span>{op.phrase}</span>
                      {op.needsValue && r.value ? (
                        <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[12px] font-semibold text-fg-2">{r.value}</code>
                      ) : null}
                    </p>
                  </div>
                  <span
                    className={cn(
                      'inline-flex min-w-[64px] items-center justify-center rounded-full px-2.5 py-1 text-[13px] font-extrabold tabular-nums',
                      positive ? 'bg-success-soft text-success' : r.points < 0 ? 'bg-danger-soft text-danger' : 'bg-surface-3 text-fg-2',
                    )}
                  >
                    {r.points > 0 ? '+' : ''}
                    {r.points} pts
                  </span>
                  {canManage ? (
                    <div className="flex items-center gap-1.5">
                      <Switch
                        checked={r.isActive}
                        onChange={(v) => void toggleActive(r, v)}
                        disabled={toggling === r.id}
                        ariaLabel={`${r.isActive ? 'Pause' : 'Activate'} rule ${r.name}`}
                      />
                      <Button variant="secondary" size="icon-sm" aria-label={`Edit rule ${r.name}`} title="Edit rule" onClick={() => openEdit(r)}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <DropdownMenu
                        align="right"
                        trigger={
                          <Button variant="ghost" size="icon-sm" aria-label={`More actions for ${r.name}`}>
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        }
                        items={[{ label: 'Delete rule', icon: <Trash2 className="h-4 w-4" />, danger: true, onClick: () => setConfirmDelete(r) }]}
                      />
                    </div>
                  ) : r.isActive ? (
                    <Badge tone="success">Active</Badge>
                  ) : (
                    <Badge tone="muted">Paused</Badge>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <div className="flex items-start gap-2.5 rounded-[12px] border border-border bg-surface-2/50 px-3.5 py-3 text-[12.5px] leading-relaxed text-muted">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-info" />
        <p>
          <span className="font-semibold text-fg-2">When are scores calculated?</span> Lead scores refresh automatically whenever a lead is created or updated, its activities change, or an automation touches it. After adding, editing, pausing or deleting rules, choose{' '}
          <span className="font-semibold text-fg-2">Recompute scores</span> to re-evaluate every existing lead immediately.{' '}
          {!canManage ? (
            <>
              You have read-only access — the <span className="font-semibold text-fg-2">scoring.manage</span> permission is required to change rules or recompute scores.
            </>
          ) : null}
        </p>
      </div>

      {/* Rule modal */}
      <Modal
        open={formOpen}
        onClose={() => {
          if (!saving) setFormOpen(false);
        }}
        size="lg"
        title={editing ? `Edit “${editing.name}”` : 'New scoring rule'}
        description="If all conditions match a lead, the points are added to (or subtracted from) its score."
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form={FORM_ID} loading={saving}>
              {editing ? 'Save changes' : 'Create rule'}
            </Button>
          </>
        }
      >
        <form id={FORM_ID} onSubmit={submit} noValidate className="space-y-4">
          <FormError message={formError} />
          <Field label="Rule name" htmlFor="sr-name" required error={errors.name} hint="A short description you'll recognise in the list.">
            <Input id="sr-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="e.g. Decision-maker job title" autoFocus />
          </Field>

          <div className="rounded-[12px] border border-border bg-surface-2/40 p-3">
            <p className="mb-2.5 text-[12px] font-bold uppercase tracking-wide text-muted">Condition</p>
            <FormGrid cols={3}>
              <Field label="Lead field" htmlFor="sr-field" required error={errors.field}>
                <Select
                  id="sr-field"
                  value={field}
                  onChange={(e) => {
                    setField(e.target.value);
                    setErrors((x) => (x.value ? { ...x, value: '' } : x));
                  }}
                >
                  {fields.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                      {f.numeric ? ' (number)' : ''}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Operator" htmlFor="sr-operator" required error={errors.operator}>
                <Select
                  id="sr-operator"
                  value={operator}
                  onChange={(e) => {
                    setOperator(e.target.value);
                    setErrors((x) => (x.value ? { ...x, value: '' } : x));
                  }}
                >
                  {OPERATORS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Value"
                htmlFor="sr-value"
                required={opInfo.needsValue}
                error={opInfo.needsValue ? errors.value : undefined}
                hint={!opInfo.needsValue ? 'Not needed for this operator.' : selectedField?.numeric ? 'Numeric comparison.' : 'Case-insensitive text comparison.'}
              >
                <Input
                  id="sr-value"
                  value={opInfo.needsValue ? value : ''}
                  onChange={(e) => {
                    setValue(e.target.value);
                    setErrors((x) => (x.value ? { ...x, value: '' } : x));
                  }}
                  disabled={!opInfo.needsValue}
                  type={opInfo.needsValue && selectedField?.numeric ? 'number' : 'text'}
                  maxLength={120}
                  placeholder={!opInfo.needsValue ? '—' : selectedField?.numeric ? 'e.g. 50000' : 'e.g. Referral'}
                />
              </Field>
            </FormGrid>
            <p className="mt-2.5 flex flex-wrap items-center gap-1 text-[12px] text-muted">
              <Info className="h-3.5 w-3.5" />
              Preview: when <span className="font-semibold text-fg-2">{selectedField?.label ?? field}</span> {opInfo.phrase}
              {opInfo.needsValue ? (
                <>
                  {' '}
                  <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[12px] font-semibold text-fg-2">{value.trim() || '…'}</code>
                </>
              ) : null}
            </p>
          </div>

          <FormGrid>
            <Field label="Points" htmlFor="sr-points" required error={errors.points} hint="Positive adds points, negative subtracts. Range −500 to 500.">
              <Input
                id="sr-points"
                type="number"
                min={-500}
                max={500}
                step={1}
                value={points}
                onChange={(e) => {
                  setPoints(e.target.value);
                  setErrors((x) => (x.points ? { ...x, points: '' } : x));
                }}
              />
            </Field>
            <div className="flex items-center justify-between gap-3 self-start rounded-[10px] border border-border bg-surface-2/50 px-3 py-2.5 sm:mt-[26px]">
              <span>
                <span className="block text-[13px] font-semibold text-fg">Rule active</span>
                <span className="block text-[12px] leading-snug text-muted">Paused rules are ignored when scoring.</span>
              </span>
              <Switch checked={isActive} onChange={setIsActive} ariaLabel="Rule active" />
            </div>
          </FormGrid>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={removeRule}
        loading={deleting}
        title={`Delete “${confirmDelete?.name ?? 'rule'}”?`}
        message={
          <>
            This rule will stop contributing points to lead scores. Existing scores are kept until you choose{' '}
            <span className="font-semibold text-fg">Recompute scores</span>.
          </>
        }
        confirmLabel="Delete rule"
      />

      <ConfirmDialog
        open={confirmRecompute}
        onClose={() => setConfirmRecompute(false)}
        onConfirm={recompute}
        loading={recomputing}
        tone="primary"
        title="Recompute every lead's score?"
        message={
          <>
            All leads in this workspace will be re-scored using the {activeRules.length} active rule{activeRules.length === 1 ? '' : 's'} and the current thresholds (Warm {thresholds.warm}+, Hot {thresholds.hot}+). Existing scores are replaced.
          </>
        }
        confirmLabel="Recompute scores"
      />
    </div>
  );
}
