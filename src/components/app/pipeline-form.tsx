'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';
import { Button, Checkbox, ConfirmDialog, Field, Input, Modal, Select, Textarea } from '@/components/ui';
import { FormError, FormGrid } from '@/components/app/form';
import { api, ApiClientError, errorMessage } from '@/lib/client/api';
import { DEFAULT_PIPELINE_STAGES, STAGE_COLORS } from '@/lib/constants';

export interface PipelineStageDraft {
  key: string;
  id?: string;
  name: string;
  color: string;
  probability: number;
  isWon: boolean;
  isLost: boolean;
}

export interface PipelineEditRecord {
  id: string;
  name: string;
  description: string | null;
  isDefault: boolean;
  stages: Array<{ id: string; name: string; color: string; probability: number; isWon: boolean; isLost: boolean }>;
}

const PALETTE = Object.values(STAGE_COLORS);

function newKey() {
  return `s-${Math.random().toString(36).slice(2, 9)}`;
}

function defaultStages(): PipelineStageDraft[] {
  return DEFAULT_PIPELINE_STAGES.map((s) => ({ ...s, key: newKey(), id: undefined }));
}

export function PipelineFormModal({
  open,
  onClose,
  pipeline,
  onSaved,
  onDeleted,
}: {
  open: boolean;
  onClose: () => void;
  pipeline?: PipelineEditRecord | null;
  onSaved: (pipeline: { id: string; name: string }) => void;
  onDeleted?: (id: string) => void;
}) {
  const editing = Boolean(pipeline?.id);
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [isDefault, setIsDefault] = React.useState(false);
  const [stages, setStages] = React.useState<PipelineStageDraft[]>([]);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    if (pipeline?.id) {
      setName(pipeline.name);
      setDescription(pipeline.description ?? '');
      setIsDefault(Boolean(pipeline.isDefault));
      setStages(pipeline.stages.map((s) => ({ key: s.id, id: s.id, name: s.name, color: s.color, probability: s.probability, isWon: s.isWon, isLost: s.isLost })));
    } else {
      setName('');
      setDescription('');
      setIsDefault(false);
      setStages(defaultStages());
    }
  }, [open, pipeline]);

  const updateStage = (idx: number, patch: Partial<PipelineStageDraft>) => {
    setStages((list) => list.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
    setErrors((e) => {
      if (!e.stages) return e;
      const next = { ...e };
      delete next.stages;
      return next;
    });
  };

  const setOutcome = (idx: number, outcome: string) => {
    const patch: Partial<PipelineStageDraft> = { isWon: outcome === 'won', isLost: outcome === 'lost' };
    if (outcome === 'won') patch.probability = 100;
    if (outcome === 'lost') patch.probability = 0;
    updateStage(idx, patch);
  };

  const moveStage = (idx: number, dir: -1 | 1) => {
    setStages((list) => {
      const target = idx + dir;
      if (target < 0 || target >= list.length) return list;
      const next = [...list];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const removeStage = (idx: number) => setStages((list) => list.filter((_, i) => i !== idx));

  const addStage = () =>
    setStages((list) => [
      ...list,
      { key: newKey(), name: '', color: PALETTE[list.length % PALETTE.length], probability: 50, isWon: false, isLost: false },
    ]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setErrors({});
    const payload = {
      name,
      description: description.trim() || null,
      isDefault,
      stages: stages.map((s) => ({
        ...(s.id ? { id: s.id } : {}),
        name: s.name,
        color: s.color,
        probability: Number(s.probability) || 0,
        isWon: s.isWon,
        isLost: s.isLost,
      })),
    };
    try {
      const saved = editing
        ? await api<PipelineEditRecord>(`/pipelines/${pipeline!.id}`, { method: 'PATCH', body: payload })
        : await api<PipelineEditRecord>('/pipelines', { method: 'POST', body: payload });
      toast.success(editing ? 'Pipeline updated.' : 'Pipeline created.');
      onSaved({ id: saved.id, name: saved.name });
      onClose();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrors(err.errors ?? {});
        setFormError(err.message);
      } else {
        setFormError(errorMessage(err) || 'Unable to save pipeline.');
      }
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!pipeline?.id) return;
    setDeleting(true);
    try {
      await api(`/pipelines/${pipeline.id}`, { method: 'DELETE' });
      toast.success('Pipeline deleted.');
      setConfirmDelete(false);
      onDeleted?.(pipeline.id);
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="xl"
        title={editing ? `Edit pipeline · ${pipeline?.name}` : 'New pipeline'}
        description="Stages drive your Kanban board, deal probabilities and weighted forecasts. Drag deals between stages on the board to update them."
        footer={
          <>
            {editing ? (
              <Button
                variant="ghost"
                className="mr-auto !text-danger hover:!bg-danger-soft"
                leftIcon={<Trash2 className="h-4 w-4" />}
                onClick={() => setConfirmDelete(true)}
                disabled={saving || deleting}
              >
                Delete pipeline
              </Button>
            ) : null}
            <Button variant="secondary" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form="pipeline-form" loading={saving}>
              {editing ? 'Save changes' : 'Create pipeline'}
            </Button>
          </>
        }
      >
        <form id="pipeline-form" onSubmit={submit} noValidate>
          <FormError message={formError} />
          <div className="space-y-5">
            <FormGrid>
              <Field label="Pipeline name" htmlFor="pipeline-name" required error={errors.name}>
                <Input id="pipeline-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} placeholder="e.g. Enterprise Sales" />
              </Field>
              <div className="flex items-end pb-1.5">
                <Checkbox checked={isDefault} onChange={setIsDefault} label="Default pipeline for new deals" />
              </div>
              <Field label="Description" htmlFor="pipeline-description" error={errors.description} className="sm:col-span-2">
                <Textarea id="pipeline-description" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} placeholder="Who and what this pipeline is for…" />
              </Field>
            </FormGrid>

            <div>
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                <div>
                  <h3 className="text-[12px] font-bold uppercase tracking-wide text-muted">Stages ({stages.length})</h3>
                  <p className="mt-0.5 text-[12px] text-muted">Order matters — deals advance from top to bottom. Mark one stage as Won and one as Lost.</p>
                </div>
                <Button variant="secondary" size="xs" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={addStage} type="button" disabled={stages.length >= 20}>
                  Add stage
                </Button>
              </div>
              {errors.stages ? (
                <p role="alert" className="mb-2 rounded-[10px] border border-danger/30 bg-danger-soft px-3 py-2 text-[12.5px] font-medium text-danger">
                  {errors.stages}
                </p>
              ) : null}
              <div className="space-y-2">
                {stages.map((s, idx) => {
                  const outcome = s.isWon ? 'won' : s.isLost ? 'lost' : 'open';
                  return (
                    <div key={s.key} className="grid grid-cols-2 gap-2 rounded-[12px] border border-border bg-surface-2/60 p-2.5 sm:grid-cols-[34px_minmax(0,2fr)_96px_minmax(0,1.2fr)_74px_auto] sm:items-end">
                      <div className="flex flex-col items-center gap-1">
                        <label htmlFor={`stage-color-${s.key}`} className="sr-only">
                          Stage color
                        </label>
                        <input
                          id={`stage-color-${s.key}`}
                          type="color"
                          value={s.color}
                          onChange={(e) => updateStage(idx, { color: e.target.value.toUpperCase() })}
                          className="h-11 w-[34px] cursor-pointer rounded-[9px] border border-border-strong bg-surface p-1"
                          aria-label={`Color for stage ${idx + 1}`}
                        />
                      </div>
                      <Field label="Stage name" htmlFor={`stage-name-${s.key}`}>
                        <Input id={`stage-name-${s.key}`} value={s.name} onChange={(e) => updateStage(idx, { name: e.target.value })} maxLength={60} placeholder="e.g. Qualified" />
                      </Field>
                      <Field label="Probability %" htmlFor={`stage-prob-${s.key}`}>
                        <Input
                          id={`stage-prob-${s.key}`}
                          type="number"
                          min={0}
                          max={100}
                          value={s.probability}
                          disabled={s.isWon || s.isLost}
                          onChange={(e) => updateStage(idx, { probability: Number(e.target.value) })}
                        />
                      </Field>
                      <Field label="Outcome" htmlFor={`stage-outcome-${s.key}`}>
                        <Select id={`stage-outcome-${s.key}`} value={outcome} onChange={(e) => setOutcome(idx, e.target.value)}>
                          <option value="open">Open</option>
                          <option value="won">Won (closed-won)</option>
                          <option value="lost">Lost (closed-lost)</option>
                        </Select>
                      </Field>
                      <div className="flex items-center gap-1 pb-0.5">
                        <Button type="button" variant="ghost" size="icon-sm" onClick={() => moveStage(idx, -1)} disabled={idx === 0} aria-label={`Move ${s.name || 'stage'} up`}>
                          <ChevronUp className="h-4 w-4" />
                        </Button>
                        <Button type="button" variant="ghost" size="icon-sm" onClick={() => moveStage(idx, 1)} disabled={idx === stages.length - 1} aria-label={`Move ${s.name || 'stage'} down`}>
                          <ChevronDown className="h-4 w-4" />
                        </Button>
                      </div>
                      <div className="flex items-center justify-end pb-0.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => removeStage(idx)}
                          disabled={stages.length <= 2}
                          aria-label={`Remove ${s.name || 'stage'}`}
                          className="hover:!bg-danger-soft hover:!text-danger"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
              {stages.length < 2 ? <p className="mt-2 text-[12.5px] text-muted">A pipeline needs at least two stages.</p> : null}
            </div>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={remove}
        loading={deleting}
        title="Delete this pipeline?"
        message={
          <>
            <span className="font-semibold text-fg">{pipeline?.name}</span> will be deleted permanently. Pipelines that still have deals, or exactly one pipeline in the workspace, cannot be deleted.
          </>
        }
        confirmLabel="Delete pipeline"
      />
    </>
  );
}
