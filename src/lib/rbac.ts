/**
 * Pure RBAC helpers (no I/O) — usable on client and server, unit-testable.
 */

export type PermissionSet = Set<string> | string[];

export function hasPermission(permissions: PermissionSet, permission: string): boolean {
  if (permissions instanceof Set) return permissions.has(permission);
  return permissions.includes(permission);
}

export function hasAllPermissions(permissions: PermissionSet, required: string[]): boolean {
  return required.every((p) => hasPermission(permissions, p));
}

export function hasAnyPermission(permissions: PermissionSet, required: string[]): boolean {
  return required.some((p) => hasPermission(permissions, p));
}

/**
 * Record-level rule: users with `<module>.manage_all` can modify any record in
 * their organization; everyone else can only modify records they own or that
 * are unassigned.
 */
export function canManageRecord(permissions: PermissionSet, module: string, recordOwnerId: string | null | undefined, userId: string): boolean {
  if (hasPermission(permissions, `${module}.manage_all`)) return true;
  if (!recordOwnerId) return true;
  return recordOwnerId === userId;
}

/** Whether the user can see the "All records" style team views (managers/admins). */
export function canViewAllReports(permissions: PermissionSet): boolean {
  return hasPermission(permissions, 'leads.manage_all') || hasPermission(permissions, 'deals.manage_all');
}
