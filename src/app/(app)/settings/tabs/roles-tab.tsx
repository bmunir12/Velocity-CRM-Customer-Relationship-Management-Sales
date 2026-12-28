'use client';

import * as React from 'react';
import { toast } from 'sonner';
import {
  Check,
  Copy,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { Badge, Button, Card, Checkbox, ConfirmDialog, DropdownMenu, Field, Input, Modal, Skeleton } from '@/components/ui';
import { ErrorBlock } from '@/components/app/common';
import { FormError, FormGrid } from '@/components/app/form';
import { applyApiError } from '@/components/app/crm-forms';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { cn } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';
import type { SettingsTabProps } from '../settings-client';
import { Panel, humanizeKey } from './shared';

interface RoleRow {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  locked?: boolean;
  permissions: string[];
  memberCount: number;
  pendingInvitations?: number;
  createdAt?: string;
}

interface PermissionDef {
  id: string;
  module?: string;
  action?: string;
  description?: string;
}

interface PermissionModule {
  module: string;
  permissions: Array<{ id: string; action: string; description: string }>;
}

interface PermissionsResponse {
  permissions: PermissionDef[];
  modules: PermissionModule[];
}

const MODULE_LABELS: Record<string, string> = {
  dashboard: 'Dashboard',
  leads: 'Leads',
  contacts: 'Contacts',
  companies: 'Companies',
  deals: 'Deals',
  pipelines: 'Pipelines',
  activities: 'Activities',
  tasks: 'Tasks',
  calendar: 'Calendar',
  communications: 'Communications',
  products: 'Products',
  quotes: 'Quotes',
  reports: 'Reports',
  automation: 'Automation',
  scoring: 'Lead scoring',
  team: 'Sales team',
  users: 'Members & invitations',
  roles: 'Roles & permissions',
  settings: 'Workspace settings',
  custom_fields: 'Custom fields',
  audit: 'Audit log',
  notifications: 'Notifications',
  import_export: 'Import & export',
  data: 'Data & import/export',
};

function moduleLabel(module: string): string {
  return MODULE_LABELS[module] ?? humanizeKey(module);
}

const ROLE_FORM_ID = 'role-form';

function RoleFormModal({
  open,
  onClose,
  role,
  duplicateFrom,
  roles,
  modules,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  role: RoleRow | null;
  duplicateFrom: RoleRow | null;
  roles: RoleRow[];
  modules: PermissionModule[];
  onSaved: (saved: RoleRow) => void;
}) {
  const editing = Boolean(role?.id);
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [search, setSearch] = React.useState('');
  const [copyFrom, setCopyFrom] = React.useState('');
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    const source = role ?? duplicateFrom;
    setName(role ? role.name : duplicateFrom ? `${duplicateFrom.name} (copy)` : '');
    setDescription(role ? role.description ?? '' : duplicateFrom?.description ?? '');
    setSelected(new Set(source?.permissions ?? []));
    setSearch('');
    setCopyFrom('');
    setErrors({});
    setFormError(null);
  }, [open, role, duplicateFrom]);

  const allIds = React.useMemo(() => modules.flatMap((m) => m.permissions.map((p) => p.id)), [modules]);
  const total = allIds.length;

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setErrors((e) => (e.permissions ? { ...e, permissions: '' } : e));
  };

  const toggleModule = (mod: PermissionModule, on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const p of mod.permissions) {
        if (on) next.add(p.id);
        else next.delete(p.id);
      }
      return next;
    });
    setErrors((e) => (e.permissions ? { ...e, permissions: '' } : e));
  };

  const applyCopy = (id: string) => {
    setCopyFrom(id);
    if (!id) return;
    if (id === '__full__') {
      setSelected(new Set(allIds));
      return;
    }
    const r = roles.find((x) => x.id === id);
    if (r) setSelected(new Set(r.permissions.filter((p) => allIds.includes(p))));
  };

  const q = search.trim().toLowerCase();
  const visibleModules = React.useMemo(() => {
    if (!q) return modules;
    return modules
      .map((m) => ({
        ...m,
        permissions: m.permissions.filter((p) => `${m.module} ${moduleLabel(m.module)} ${p.action} ${p.id} ${p.description}`.toLowerCase().includes(q)),
      }))
      .filter((m) => m.permissions.length > 0);
  }, [modules, q]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setErrors({});
    if (!name.trim()) {
      setErrors({ name: 'Role name is required.' });
      setFormError('Give the role a name.');
      return;
    }
    if (selected.size === 0) {
      setErrors({ permissions: 'Select at least one permission.' });
      setFormError('Select at least one permission for this role.');
      return;
    }
    setSaving(true);
    const payload = { name: name.trim(), description: description.trim() || null, permissions: Array.from(selected) };
    try {
      const saved = editing && role ? await api<RoleRow>(`/roles/${role.id}`, { method: 'PATCH', body: payload }) : await api<RoleRow>('/roles', { method: 'POST', body: payload });
      toast.success(editing ? 'Role updated.' : 'Role created.');
      onSaved(saved);
      onClose();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save the role.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      size="xl"
      title={editing ? `Edit role · ${role?.name}` : duplicateFrom ? `New role (based on ${duplicateFrom.name})` : 'New custom role'}
      description="Pick exactly which permissions this role grants. Members with this role can only see and do what you select here."
      footer={
        <>
          <span className="mr-auto hidden text-[12px] font-semibold text-muted sm:inline">
            {selected.size} of {total} permission{total === 1 ? '' : 's'} selected
          </span>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form={ROLE_FORM_ID} loading={saving}>
            {editing ? 'Save changes' : 'Create role'}
          </Button>
        </>
      }
    >
      <form id={ROLE_FORM_ID} onSubmit={submit} noValidate className="space-y-4">
        <FormError message={formError} />
        <FormGrid>
          <Field label="Role name" htmlFor="role-name" required error={errors.name}>
            <Input id="role-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="e.g. Senior Account Executive" autoFocus />
          </Field>
          <Field label="Description" htmlFor="role-desc" error={errors.description} hint="Optional — explain what this role is for.">
            <Input id="role-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} placeholder="Owns the full deal cycle for enterprise accounts" />
          </Field>
        </FormGrid>

        <div className="rounded-[12px] border border-border bg-surface-2/50 p-3">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Start from an existing role" htmlFor="role-copy" hint="Copies its permissions into your selection below." className="min-w-[220px] flex-1">
              <select
                id="role-copy"
                value={copyFrom}
                onChange={(e) => applyCopy(e.target.value)}
                className="vc-input h-10 w-full text-[13px]"
              >
                <option value="">Don&apos;t copy — pick permissions manually</option>
                <option value="__full__">Full access — every permission</option>
                {roles
                  .filter((r) => r.id !== role?.id)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.permissions.length} permissions)
                    </option>
                  ))}
              </select>
            </Field>
            <div className="relative min-w-[200px] flex-1">
              <label htmlFor="role-perm-search" className="mb-1.5 block text-[12.5px] font-semibold text-fg-2">
                Find a permission
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                <Input id="role-perm-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="e.g. deals, export, delete…" className="pl-9" />
              </div>
            </div>
          </div>
        </div>

        {errors.permissions ? (
          <p role="alert" className="rounded-[10px] border border-danger/30 bg-danger-soft px-3 py-2 text-[12.5px] font-medium text-danger">
            {errors.permissions}
          </p>
        ) : null}

        <div className="vc-scroll max-h-[46vh] space-y-3 overflow-y-auto pr-1">
          {visibleModules.length === 0 ? (
            <p className="rounded-[12px] border border-dashed border-border px-3 py-8 text-center text-[13px] text-muted">No permissions match “{search}”.</p>
          ) : (
            visibleModules.map((mod) => {
              const ids = mod.permissions.map((p) => p.id);
              const onCount = ids.filter((id) => selected.has(id)).length;
              const allOn = onCount === ids.length;
              return (
                <div key={mod.module} className="overflow-hidden rounded-[12px] border border-border">
                  <div className="flex items-center justify-between gap-2 bg-surface-2/60 px-3 py-2">
                    <div className="flex items-center gap-2">
                      <Checkbox checked={allOn} onChange={(v) => toggleModule(mod, v)} ariaLabel={`${allOn ? 'Clear' : 'Select'} all ${moduleLabel(mod.module)} permissions`} />
                      <h4 className="text-[13px] font-bold text-fg">{moduleLabel(mod.module)}</h4>
                      <span className="rounded-full bg-surface-3 px-1.5 py-0.5 text-[12px] font-bold tabular-nums text-muted">
                        {onCount}/{ids.length}
                      </span>
                    </div>
                  </div>
                  <ul className="grid gap-0 sm:grid-cols-2">
                    {mod.permissions.map((p) => {
                      const on = selected.has(p.id);
                      return (
                        <li key={p.id} className="border-t border-border first:border-t-0 sm:[&:nth-child(2)]:border-t-0">
                          <button
                            type="button"
                            onClick={() => toggle(p.id)}
                            aria-pressed={on}
                            className={cn(
                              'flex w-full items-start gap-2.5 px-3 py-2 text-left transition-colors',
                              on ? 'bg-primary-soft/40 hover:bg-primary-soft/60' : 'hover:bg-surface-2/60',
                            )}
                          >
                            <span
                              className={cn(
                                'mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border',
                                on ? 'border-primary bg-primary text-white' : 'border-border-strong bg-surface',
                              )}
                              aria-hidden="true"
                            >
                              {on ? <Check className="h-3 w-3" /> : null}
                            </span>
                            <span className="min-w-0">
                              <span className="block text-[12.5px] font-semibold text-fg">{p.description || humanizeKey(p.action || p.id)}</span>
                              <span className="block truncate font-mono text-[12px] text-muted">{p.id}</span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })
          )}
        </div>
      </form>
    </Modal>
  );
}

export default function RolesTab({ onNavigate }: SettingsTabProps) {
  const { can } = useAuth();
  const canManage = can('roles.manage');
  const rolesRes = useApi<RoleRow[]>('/roles');
  const permsRes = useApi<PermissionsResponse>('/permissions');

  const roles = React.useMemo(() => rolesRes.data ?? [], [rolesRes.data]);
  const modules = React.useMemo(() => permsRes.data?.modules ?? [], [permsRes.data]);

  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [formOpen, setFormOpen] = React.useState(false);
  const [editingRole, setEditingRole] = React.useState<RoleRow | null>(null);
  const [duplicateFrom, setDuplicateFrom] = React.useState<RoleRow | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState<RoleRow | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const selected = React.useMemo(() => roles.find((r) => r.id === selectedId) ?? roles[0] ?? null, [roles, selectedId]);

  const openCreate = () => {
    setEditingRole(null);
    setDuplicateFrom(null);
    setFormOpen(true);
  };
  const openEdit = (r: RoleRow) => {
    setEditingRole(r);
    setDuplicateFrom(null);
    setFormOpen(true);
  };
  const openDuplicate = (r: RoleRow) => {
    setEditingRole(null);
    setDuplicateFrom(r);
    setFormOpen(true);
  };

  const removeRole = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await api(`/roles/${confirmDelete.id}`, { method: 'DELETE' });
      toast.success('Role deleted.');
      if (selectedId === confirmDelete.id) setSelectedId(null);
      setConfirmDelete(null);
      rolesRes.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const selectedHas = React.useMemo(() => new Set(selected?.permissions ?? []), [selected]);

  if (rolesRes.loading && !rolesRes.data) {
    return (
      <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <Skeleton className="h-[360px] w-full rounded-[16px]" />
        <Skeleton className="h-[480px] w-full rounded-[16px]" />
      </div>
    );
  }
  if (rolesRes.error && !rolesRes.data) {
    return (
      <Card>
        <ErrorBlock message={rolesRes.error} onRetry={rolesRes.refresh} />
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-border bg-surface-2/50 px-3.5 py-3">
        <p className="flex max-w-2xl items-start gap-2 text-[12.5px] leading-relaxed text-fg-2">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <span>
            Every member has exactly one role. <span className="font-semibold text-fg">System roles</span> ship with Velocity CRM and can be edited (except Owner and Super Administrator, which always keep full access).{' '}
            <span className="font-semibold text-fg">Custom roles</span> can be tailored or deleted freely.
          </span>
        </p>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon-sm" aria-label="Refresh roles" title="Refresh" onClick={() => { rolesRes.refresh(); permsRes.refresh(); }}>
            <RefreshCw className={cn('h-4 w-4', rolesRes.loading && 'animate-spin')} />
          </Button>
          {canManage ? (
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
              New role
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[292px_minmax(0,1fr)]">
        {/* Role list */}
        <div>
          <ul className="space-y-2">
            {roles.map((r) => {
              const active = selected?.id === r.id;
              const isLocked = r.locked || ['Organization Owner', 'Super Administrator'].includes(r.name);
              return (
                <li key={r.id}>
                  <div
                    className={cn(
                      'rounded-[14px] border bg-surface p-3 transition-colors',
                      active ? 'border-primary/50 ring-2 ring-primary/15' : 'border-border hover:border-border-strong',
                    )}
                  >
                    <button type="button" onClick={() => setSelectedId(r.id)} className="block w-full text-left" aria-pressed={active}>
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 truncate text-[13.5px] font-bold text-fg">{r.name}</p>
                        {isLocked ? (
                          <Lock className="h-3.5 w-3.5 shrink-0 text-muted" aria-label="Locked role" />
                        ) : r.isSystem ? (
                          <Badge tone="muted" className="shrink-0">System</Badge>
                        ) : (
                          <Badge tone="info" className="shrink-0">Custom</Badge>
                        )}
                      </div>
                      {r.description ? <p className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-muted">{r.description}</p> : null}
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted">
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3 w-3" /> {r.memberCount} member{r.memberCount === 1 ? '' : 's'}
                        </span>
                        <span>{isLocked ? 'Full access' : `${r.permissions.length} permission${r.permissions.length === 1 ? '' : 's'}`}</span>
                      </div>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 px-1 text-[12px] text-muted">
            Need different permissions for someone?{' '}
            <button type="button" onClick={() => onNavigate('members')} className="font-semibold text-primary hover:underline">
              Assign roles in Members
            </button>
            .
          </p>
        </div>

        {/* Role detail */}
        <div className="min-w-0">
          {selected ? (
            <Panel
              icon={<ShieldCheck className="h-4 w-4" />}
              title={
                <span className="flex flex-wrap items-center gap-2">
                  {selected.name}
                  {selected.isSystem ? <Badge tone="muted">System role</Badge> : <Badge tone="info">Custom role</Badge>}
                  {selected.locked || ['Organization Owner', 'Super Administrator'].includes(selected.name) ? (
                    <Badge tone="accent">
                      <Lock className="mr-1 h-3 w-3" /> Locked — full access
                    </Badge>
                  ) : null}
                </span>
              }
              description={selected.description || 'No description provided for this role.'}
              actions={
                <>
                  {canManage && !(selected.locked || ['Organization Owner', 'Super Administrator'].includes(selected.name)) ? (
                    <Button size="sm" variant="secondary" leftIcon={<Pencil className="h-3.5 w-3.5" />} onClick={() => openEdit(selected)}>
                      Edit permissions
                    </Button>
                  ) : null}
                  {canManage ? (
                    <DropdownMenu
                      align="right"
                      trigger={
                        <Button variant="ghost" size="icon-sm" aria-label={`More actions for ${selected.name}`}>
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      }
                      items={[
                        { label: 'Duplicate as new role', icon: <Copy className="h-4 w-4" />, onClick: () => openDuplicate(selected) },
                        ...(!selected.isSystem && canManage
                          ? [
                              {
                                label: selected.memberCount > 0 ? 'Delete role (in use)' : 'Delete role',
                                icon: <Trash2 className="h-4 w-4" />,
                                danger: true,
                                separatorBefore: true,
                                onClick: () => {
                                  if (selected.memberCount > 0) {
                                    toast.error(`This role is assigned to ${selected.memberCount} member${selected.memberCount === 1 ? '' : 's'}. Reassign them before deleting it.`);
                                    return;
                                  }
                                  setConfirmDelete(selected);
                                },
                              },
                            ]
                          : []),
                      ]}
                    />
                  ) : null}
                </>
              }
            >
              <div className="mb-4 grid grid-cols-3 gap-2">
                <div className="rounded-[10px] border border-border bg-surface-2/50 px-3 py-2.5">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-muted">Members</p>
                  <p className="text-[18px] font-extrabold tabular-nums text-fg">{selected.memberCount}</p>
                </div>
                <div className="rounded-[10px] border border-border bg-surface-2/50 px-3 py-2.5">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-muted">Pending invites</p>
                  <p className="text-[18px] font-extrabold tabular-nums text-fg">{selected.pendingInvitations ?? 0}</p>
                </div>
                <div className="rounded-[10px] border border-border bg-surface-2/50 px-3 py-2.5">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-muted">Permissions</p>
                  <p className="text-[18px] font-extrabold tabular-nums text-fg">
                    {selected.locked || ['Organization Owner', 'Super Administrator'].includes(selected.name) ? 'All' : selectedHas.size}
                  </p>
                </div>
              </div>

              {permsRes.loading && !permsRes.data ? (
                <div className="space-y-2">
                  <Skeleton className="h-[52px] w-full rounded-[10px]" />
                  <Skeleton className="h-[52px] w-full rounded-[10px]" />
                  <Skeleton className="h-[52px] w-full rounded-[10px]" />
                </div>
              ) : permsRes.error && !permsRes.data ? (
                <ErrorBlock message={permsRes.error} onRetry={permsRes.refresh} />
              ) : (
                <div className="vc-scroll max-h-[56vh] space-y-3 overflow-y-auto pr-1">
                  {modules.map((mod) => {
                    const granted = mod.permissions.filter((p) => selectedHas.has(p.id));
                    const full = selected.locked || ['Organization Owner', 'Super Administrator'].includes(selected.name);
                    return (
                      <div key={mod.module} className="rounded-[12px] border border-border">
                        <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-2/50 px-3 py-2">
                          <h4 className="text-[12.5px] font-bold text-fg">{moduleLabel(mod.module)}</h4>
                          <span
                            className={cn(
                              'rounded-full px-2 py-0.5 text-[12px] font-bold',
                              full || granted.length === mod.permissions.length
                                ? 'bg-success-soft text-success'
                                : granted.length > 0
                                  ? 'bg-primary-soft text-primary'
                                  : 'bg-surface-3 text-muted',
                            )}
                          >
                            {full ? 'Full access' : `${granted.length} / ${mod.permissions.length}`}
                          </span>
                        </div>
                        {full || granted.length === mod.permissions.length ? (
                          <p className="flex items-center gap-1.5 px-3 py-2.5 text-[12.5px] text-fg-2">
                            <Check className="h-3.5 w-3.5 text-success" /> All {moduleLabel(mod.module).toLowerCase()} permissions granted
                          </p>
                        ) : granted.length === 0 ? (
                          <p className="px-3 py-2.5 text-[12.5px] text-muted">No access</p>
                        ) : (
                          <ul className="flex flex-wrap gap-1.5 px-3 py-2.5">
                            {granted.map((p) => (
                              <li key={p.id} className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[12px] font-medium text-fg-2" title={p.description}>
                                <Check className="h-3 w-3 text-success" />
                                {p.description || humanizeKey(p.action || p.id)}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </Panel>
          ) : (
            <Card className="p-8 text-center text-[13px] text-muted">Select a role to see its permissions.</Card>
          )}
        </div>
      </div>

      <RoleFormModal
        open={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditingRole(null);
          setDuplicateFrom(null);
        }}
        role={editingRole}
        duplicateFrom={duplicateFrom}
        roles={roles}
        modules={modules}
        onSaved={(saved) => {
          rolesRes.refresh();
          if (saved?.id) setSelectedId(saved.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={removeRole}
        loading={deleting}
        title="Delete this custom role?"
        message={
          <>
            <span className="font-semibold text-fg">{confirmDelete?.name}</span> will be permanently removed. This only works while no members or pending invitations use it.
          </>
        }
        confirmLabel="Delete role"
      />
    </div>
  );
}
