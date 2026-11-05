import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { canDecide } from './approval-chain';
import { CAN, resolveRecruitmentRole } from './access-rules';
import type { RecruitmentApproval } from '@prisma/client';

const namedStep = { approverType: 'Employee', approverId: 371 } as RecruitmentApproval;
const poolStep = { approverType: 'Role', approverId: null } as RecruitmentApproval;
const hr = { userId: 10, employeeId: 20, isSuperAdmin: false };
const admin = { ...hr, isRecruitmentAdmin: true };

describe('Admin needs no approval in Recruitment', () => {
  it('only Admin skips approvals', () => {
    expect(CAN.admin.skipApprovals).toBe(true);
    expect(CAN.hr.skipApprovals).toBe(false);
    expect(CAN.viewer.skipApprovals).toBe(false);
    expect(CAN.interviewer.skipApprovals).toBe(false);
  });

  it('Company Admin counts as Admin, HR Admin does not', () => {
    expect(resolveRecruitmentRole({ isSuperAdmin: false, roleCode: 'company-admin', canEdit: true, interviewerOnly: false })).toBe('admin');
    expect(resolveRecruitmentRole({ isSuperAdmin: false, roleCode: 'hr-admin', canEdit: true, interviewerOnly: false })).toBe('hr');
  });

  it('Admin can decide a step naming someone else, and their own request', () => {
    expect(canDecide(namedStep, admin, null)).toBe(true);
    expect(canDecide(poolStep, admin, admin.userId)).toBe(true);
  });

  it('HR still cannot approve their own request or a step naming someone else', () => {
    expect(canDecide(poolStep, hr, hr.userId)).toBe(false);
    expect(canDecide(namedStep, hr, 99)).toBe(false);
    expect(canDecide(poolStep, hr, 99)).toBe(true);
  });
});
