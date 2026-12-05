/**
 * rbac.ts (2026-12-05): a role's permissions are read once and cached, and
 * every check is answered from that — with the same matching the old
 * per-check queries did. Database is a stand-in.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  rolePermission: { findMany: vi.fn() },
}));
vi.mock('@/lib/prisma', () => ({ prisma: db }));

import {
  grantsAllow,
  hasAnyPermission,
  hasAnyPermissionInModule,
  hasPermission,
  invalidatePermissionCache,
  permissionModulesForRole,
  type GrantedPermission,
} from '@/lib/rbac';

const row = (code: string, module: string, action: string, submodule: string | null = null, page: string | null = null) => ({
  permission: { code, module, submodule, page, action },
});

beforeEach(() => {
  invalidatePermissionCache();
  db.rolePermission.findMany.mockReset();
});

describe('grantsAllow — same rules as the old query', () => {
  const g = (module: string, action: string, submodule: string | null, page: string | null): GrantedPermission => ({
    code: 'x',
    moduleName: module,
    module,
    submodule,
    page,
    action,
  });

  it('null or * submodule/page matches anything', () => {
    expect(grantsAllow([g('payroll', 'view', null, null)], { module: 'payroll', submodule: 'run', page: 'list', action: 'view' })).toBe(true);
    expect(grantsAllow([g('payroll', 'view', '*', '*')], { module: 'payroll', submodule: 'run', action: 'view' })).toBe(true);
  });

  it('a named submodule matches only that submodule, and not a request with none', () => {
    const grants = [g('masters', 'edit', 'leave', null)];
    expect(grantsAllow(grants, { module: 'masters', submodule: 'leave', action: 'edit' })).toBe(true);
    expect(grantsAllow(grants, { module: 'masters', submodule: 'payroll', action: 'edit' })).toBe(false);
    expect(grantsAllow(grants, { module: 'masters', action: 'edit' })).toBe(false);
  });

  it('module and action must both match', () => {
    const grants = [g('workforce', 'view', null, null)];
    expect(grantsAllow(grants, { module: 'workforce', action: 'edit' })).toBe(false);
    expect(grantsAllow(grants, { module: 'payroll', action: 'view' })).toBe(false);
  });
});

describe('role cache', () => {
  it('reads the role once for many checks', async () => {
    db.rolePermission.findMany.mockResolvedValue([row('payroll.view', 'Payroll', 'view'), row('masters.leave.edit', 'masters', 'edit', 'leave')]);
    expect(await hasPermission(7, { module: 'payroll', action: 'view' })).toBe(true); // case-insensitive, as SQL Server compares
    expect(await hasPermission(7, { module: 'masters', submodule: 'leave', action: 'edit' })).toBe(true);
    expect(await hasPermission(7, { module: 'admin', action: 'view' })).toBe(false);
    expect(await hasAnyPermissionInModule(7, 'masters')).toBe(true);
    expect(await hasAnyPermission(7)).toBe(true);
    expect(await permissionModulesForRole(7)).toEqual(['Payroll', 'masters']); // as stored
    expect(db.rolePermission.findMany).toHaveBeenCalledTimes(1);
  });

  it('checks running together share one read', async () => {
    db.rolePermission.findMany.mockResolvedValue([row('a.view', 'a', 'view')]);
    await Promise.all([hasPermission(3, { module: 'a', action: 'view' }), hasAnyPermission(3), permissionModulesForRole(3)]);
    expect(db.rolePermission.findMany).toHaveBeenCalledTimes(1);
  });

  it('a role with no active permissions is cached as none', async () => {
    db.rolePermission.findMany.mockResolvedValue([]);
    expect(await hasAnyPermission(9)).toBe(false);
    expect(await permissionModulesForRole(9)).toEqual([]);
    expect(db.rolePermission.findMany).toHaveBeenCalledTimes(1);
  });

  it('editing a role clears it — the next check reads again', async () => {
    db.rolePermission.findMany.mockResolvedValueOnce([row('payroll.view', 'payroll', 'view')]).mockResolvedValueOnce([]);
    expect(await hasPermission(5, { module: 'payroll', action: 'view' })).toBe(true);
    invalidatePermissionCache(5);
    expect(await hasPermission(5, { module: 'payroll', action: 'view' })).toBe(false);
    expect(db.rolePermission.findMany).toHaveBeenCalledTimes(2);
  });

  it('a read that was running when the role changed is not kept', async () => {
    let release!: (v: unknown[]) => void;
    db.rolePermission.findMany.mockImplementationOnce(() => new Promise((r) => (release = r))).mockResolvedValueOnce([]);
    const first = hasPermission(4, { module: 'payroll', action: 'view' });
    invalidatePermissionCache(4);
    release([row('payroll.view', 'payroll', 'view')]);
    await first;
    expect(await hasPermission(4, { module: 'payroll', action: 'view' })).toBe(false);
    expect(db.rolePermission.findMany).toHaveBeenCalledTimes(2);
  });

  it('only reads active grants of an active role', async () => {
    db.rolePermission.findMany.mockResolvedValue([]);
    await hasAnyPermission(11);
    expect(db.rolePermission.findMany.mock.calls[0][0].where).toEqual({
      roleId: 11,
      role: { isActive: true, deletedAt: null },
      permission: { isActive: true, deletedAt: null },
    });
  });
});
