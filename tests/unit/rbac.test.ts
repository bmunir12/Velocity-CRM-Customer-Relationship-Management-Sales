import { describe, it, expect } from 'vitest';
import { canManageRecord, canViewAllReports, hasAllPermissions, hasAnyPermission, hasPermission } from '@/lib/rbac';
import { ALL_PERMISSION_IDS, PERMISSIONS, ROLE_TEMPLATES, SYSTEM_ROLE_NAMES } from '@/lib/constants';

describe('permission checks', () => {
  it('works with both arrays and Sets', () => {
    expect(hasPermission(['leads.view', 'leads.create'], 'leads.view')).toBe(true);
    expect(hasPermission(['leads.view'], 'leads.delete')).toBe(false);
    expect(hasPermission(new Set(['deals.update']), 'deals.update')).toBe(true);
    expect(hasPermission(new Set(['deals.update']), 'leads.view')).toBe(false);
  });

  it('hasAllPermissions requires every permission', () => {
    expect(hasAllPermissions(['a', 'b', 'c'], ['a', 'b'])).toBe(true);
    expect(hasAllPermissions(['a'], ['a', 'b'])).toBe(false);
    expect(hasAllPermissions([], [])).toBe(true);
  });

  it('hasAnyPermission requires at least one permission', () => {
    expect(hasAnyPermission(['a'], ['b', 'a'])).toBe(true);
    expect(hasAnyPermission(['a'], ['b', 'c'])).toBe(false);
    expect(hasAnyPermission([], [])).toBe(false);
  });
});

describe('canManageRecord (record-level ownership)', () => {
  it('allows holders of <module>.manage_all to modify any record', () => {
    expect(canManageRecord(['leads.manage_all'], 'leads', 'someone-else', 'me')).toBe(true);
    expect(canManageRecord(['leads.manage_all'], 'leads', null, 'me')).toBe(true);
  });

  it('otherwise only allows the owner or an unassigned record', () => {
    expect(canManageRecord(['leads.update'], 'leads', 'me', 'me')).toBe(true);
    expect(canManageRecord(['leads.update'], 'leads', null, 'me')).toBe(true);
    expect(canManageRecord(['leads.update'], 'leads', undefined, 'me')).toBe(true);
    expect(canManageRecord(['leads.update'], 'leads', 'someone-else', 'me')).toBe(false);
  });

  it('does not confuse permissions between modules', () => {
    expect(canManageRecord(['deals.manage_all'], 'leads', 'someone-else', 'me')).toBe(false);
  });
});

describe('canViewAllReports', () => {
  it('is granted to managers (manage_all on leads or deals)', () => {
    expect(canViewAllReports(['leads.manage_all'])).toBe(true);
    expect(canViewAllReports(['deals.manage_all'])).toBe(true);
    expect(canViewAllReports(['leads.view', 'deals.view', 'leads.update'])).toBe(false);
  });
});

describe('role templates', () => {
  it('defines the eight default roles including a platform Super Administrator and Organization Owner', () => {
    expect(SYSTEM_ROLE_NAMES).toHaveLength(8);
    expect(SYSTEM_ROLE_NAMES).toEqual([
      'Super Administrator',
      'Organization Owner',
      'Administrator',
      'Sales Manager',
      'Sales Representative',
      'Marketing Manager',
      'Support Agent',
      'Viewer',
    ]);
    expect(new Set(SYSTEM_ROLE_NAMES).size).toBe(8);
  });

  it('gives the Organization Owner every permission in the catalog', () => {
    const owner = ROLE_TEMPLATES.find((r) => r.name === 'Organization Owner');
    expect(owner).toBeDefined();
    expect(new Set(owner!.permissions)).toEqual(new Set(ALL_PERMISSION_IDS));
  });

  it('keeps the Viewer read-only', () => {
    const viewer = ROLE_TEMPLATES.find((r) => r.name === 'Viewer');
    expect(viewer).toBeDefined();
    expect(viewer!.permissions.length).toBeGreaterThan(0);
    for (const p of viewer!.permissions) {
      expect(p).toMatch(/\.(view|view_all)$/);
    }
  });

  it('only references permissions that exist in the catalog', () => {
    const known = new Set(ALL_PERMISSION_IDS);
    for (const role of ROLE_TEMPLATES) {
      for (const p of role.permissions) expect(known.has(p), `${role.name} → ${p}`).toBe(true);
    }
    for (const p of PERMISSIONS) {
      expect(p.id).toBe(`${p.id.split('.')[0]}.${p.action}`);
      expect(p.module.length).toBeGreaterThan(0);
      expect(p.description.length).toBeGreaterThan(0);
    }
  });

  it('gives sales reps create/update rights on core CRM records but not admin permissions', () => {
    const rep = ROLE_TEMPLATES.find((r) => r.name === 'Sales Representative')!;
    expect(rep.permissions).toEqual(expect.arrayContaining(['leads.view', 'leads.create', 'leads.update', 'deals.view', 'deals.create', 'deals.update', 'contacts.view', 'tasks.view']));
    expect(rep.permissions).not.toContain('roles.manage');
    expect(rep.permissions).not.toContain('users.manage');
    expect(rep.permissions).not.toContain('audit.view');
    expect(rep.permissions).not.toContain('leads.manage_all');
  });
});
