import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  COLLAPSE_OVER, auditValue, buildAuditRow, entityRefOf, finaliseRows, isAuditedWrite, writtenKeys, type AuditRowData,
} from '@/lib/audit/autoAuditCore';
import { entityLabel, entityTypesFor, moduleOf } from '@/lib/audit/modules';

const ctx = { requestId: 'req-1', userId: 7, companyId: 3, ipAddress: '10.0.0.5' };

describe('what is audited', () => {
  it('records writes, never reads, and skips the trails / derived tables', () => {
    expect(isAuditedWrite('LeaveApplication', 'update')).toBe(true);
    expect(isAuditedWrite('PayrollRun', 'create')).toBe(true);
    expect(isAuditedWrite('Employee', 'deleteMany')).toBe(true);
    expect(isAuditedWrite('Employee', 'findMany')).toBe(false);
    expect(isAuditedWrite('Employee', 'count')).toBe(false);
    for (const m of ['AuditLog', 'DailyAttendanceHistory', 'LocationPing', 'MonthlyAttendanceSummary', 'PasswordResetToken', 'ChatMessage', 'EmployeeFaceTemplate']) {
      expect(isAuditedWrite(m, 'create')).toBe(false);
    }
    expect(isAuditedWrite(undefined, 'create')).toBe(false);
  });
});

describe('values stored', () => {
  it('hides secrets, masks encrypted fields, summarises files and long text', () => {
    expect(auditValue('User', 'passwordHash', '$2b$12$abc')).toBe('[hidden]');
    expect(auditValue('PasswordResetToken', 'tokenHash', 'x')).toBe('[hidden]');
    expect(auditValue('EmployeeBankDetail', 'accountNumber', '123456789012')).toBe('••••9012');
    expect(auditValue('Candidate', 'aadhaar', '1234 5678 9012')).toBe('••••9012');
    expect(auditValue('Employee', 'profilePhoto', Buffer.from('abcd'))).toBe('[file 4 bytes]');
    expect(String(auditValue('Employee', 'remarks', 'x'.repeat(400))).length).toBeLessThan(310);
    expect(auditValue('Employee', 'dateOfBirth', new Date('2000-01-02T00:00:00Z'))).toBe('2000-01-02T00:00:00.000Z');
    expect(auditValue('Employee', 'jobInfos', [{ id: 1 }])).toBeUndefined();
  });
  it('takes only directly-set keys from data (not relation ops or bookkeeping)', () => {
    expect(writtenKeys({ status: 'approved', updatedAt: new Date(), employee: { connect: { id: 1 } }, balance: { increment: 1 }, note: null }))
      .toEqual(['status', 'balance', 'note']);
  });
  it('labels the record by its code / number / name', () => {
    expect(entityRefOf({ employeeCode: 'DEMO003', firstName: 'Karthik' })).toBe('DEMO003');
    expect(entityRefOf({ applicationNo: 'APP-2026-0002' })).toBe('APP-2026-0002');
    expect(entityRefOf({ firstName: 'Asha', lastName: 'Rao' })).toBe('Asha Rao');
    expect(entityRefOf({ id: 4 })).toBeNull();
  });
});

describe('buildAuditRow', () => {
  it('an update records the new values of the fields it set, with the actor', () => {
    const row = buildAuditRow('LeaveApplication', 'update', { where: { id: 9 }, data: { status: 'approved', approvedAt: new Date('2026-11-08T05:00:00Z') } },
      { id: 9, companyId: 3, status: 'approved', approvedAt: new Date('2026-11-08T05:00:00Z'), reason: 'x' }, ctx)!;
    expect(row).toMatchObject({ entityType: 'LeaveApplication', entityId: 9, action: 'UPDATE', actorUserId: 7, companyId: 3, ipAddress: '10.0.0.5', correlationId: 'req-1', changedFields: 'status,approvedAt' });
    expect(JSON.parse(row.afterJson!)).toEqual({ status: 'approved', approvedAt: '2026-11-08T05:00:00.000Z' });
    expect(row.beforeJson).toBeNull();
  });
  it('a soft delete is a DELETE, a cleared deletedAt a RESTORE', () => {
    expect(buildAuditRow('Department', 'update', { data: { deletedAt: new Date() } }, { id: 2, name: 'Sales' }, ctx)!.action).toBe('DELETE');
    expect(buildAuditRow('Department', 'update', { data: { deletedAt: null } }, { id: 2, name: 'Sales' }, ctx)!.action).toBe('RESTORE');
  });
  it('a delete keeps the record as it was; a create its values without bookkeeping', () => {
    const del = buildAuditRow('Holiday', 'delete', {}, { id: 5, name: 'Diwali', updatedAt: new Date() }, ctx)!;
    expect(JSON.parse(del.beforeJson!)).toMatchObject({ id: 5, name: 'Diwali' });
    const cre = buildAuditRow('User', 'create', { data: {} }, { id: 11, email: 'a@b.c', passwordHash: 'h', updatedAt: new Date() }, ctx)!;
    expect(JSON.parse(cre.afterJson!)).toEqual({ id: 11, email: 'a@b.c', passwordHash: '[hidden]' });
    expect(cre.entityRef).toBe('a@b.c');
  });
  it('an update that only touches bookkeeping is not recorded', () => {
    expect(buildAuditRow('Employee', 'update', { data: { updatedAt: new Date() } }, { id: 1 }, ctx)).toBeNull();
  });
  it('bulk writes become one row with the count', () => {
    const row = buildAuditRow('DailyAttendance', 'updateMany', { where: {}, data: { otApprovalStatus: 'approved' } }, { count: 12 }, ctx)!;
    expect(row).toMatchObject({ action: 'UPDATE_MANY', entityRef: '12 records', changedFields: 'otApprovalStatus' });
    expect(buildAuditRow('DailyAttendance', 'deleteMany', {}, { count: 0 }, ctx)).toBeNull();
  });
});

describe('finaliseRows', () => {
  const mk = (i: number, over: Partial<AuditRowData> = {}): AuditRowData => ({
    companyId: 3, entityType: 'PayrollLine', entityId: i, entityRef: null, action: 'UPDATE', actorUserId: 7, actorEmpId: null,
    actorSource: 'user', onBehalfOfEmpId: null, beforeJson: null, afterJson: '{}', changedFields: 'netSalary', remark: null,
    correlationId: 'req-1', ipAddress: null, ...over,
  });
  it('collapses a big batch into one summary row', () => {
    const out = finaliseRows(Array.from({ length: COLLAPSE_OVER + 5 }, (_, i) => mk(i + 1)));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ action: 'UPDATE_MANY', entityRef: `${COLLAPSE_OVER + 5} records`, entityId: null });
    expect(JSON.parse(out[0]!.afterJson!).ids).toHaveLength(COLLAPSE_OVER + 5);
  });
  it('keeps small batches and drops rows already audited by hand', () => {
    const out = finaliseRows([mk(1), mk(2), mk(3, { entityType: 'Employee' })], new Set(['Employee#3']));
    expect(out.map((r) => r.entityId)).toEqual([1, 2]);
  });
});

describe('audit modules', () => {
  it('maps models to the module a person filters by', () => {
    expect(moduleOf('Auth')).toBe('auth');
    expect(moduleOf('Candidate')).toBe('recruitment');
    expect(moduleOf('OfferLetter')).toBe('recruitment');
    expect(moduleOf('EmployeeSalaryComponent')).toBe('payroll');
    expect(moduleOf('PayrollRun')).toBe('payroll');
    expect(moduleOf('LeaveApplication')).toBe('attendance');
    expect(moduleOf('DailyAttendance')).toBe('attendance');
    expect(moduleOf('CompOffRequest')).toBe('attendance');
    expect(moduleOf('Employee')).toBe('employees');
    expect(moduleOf('JobInfo')).toBe('employees');
    expect(moduleOf('TrainingSchedule')).toBe('learning');
    expect(moduleOf('VisitorGatePass')).toBe('visitor');
    expect(moduleOf('Role')).toBe('admin');
    expect(moduleOf('WorkflowRequest')).toBe('approvals');
    expect(moduleOf('Department')).toBe('masters');
    expect(moduleOf('LeaveMaster')).toBe('masters');
  });
  it('lists the entity types of a module', () => {
    expect(entityTypesFor('attendance', ['LeaveApplication', 'Department', 'OTRequest'])).toEqual(['LeaveApplication', 'OTRequest']);
    expect(entityLabel('LeaveApplication')).toBe('Leave Application');
    expect(entityLabel('OTRequest')).toBe('OT Request');
  });
});

describe('request id', () => {
  it('the proxy strips a client-sent x-request-id and sets its own', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../src/proxy.ts'), 'utf8');
    const identity = src.slice(src.indexOf('const IDENTITY_HEADERS'), src.indexOf('];', src.indexOf('const IDENTITY_HEADERS')));
    expect(identity).toContain("'x-request-id'");
    expect(src).toMatch(/requestHeaders\.set\('x-request-id', crypto\.randomUUID\(\)\)/);
  });
});
