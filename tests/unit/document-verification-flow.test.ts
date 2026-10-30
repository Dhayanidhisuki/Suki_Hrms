import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  doc: vi.fn(),
  user: vi.fn(),
  role: vi.fn(),
  flowSetting: vi.fn(),
  loadChain: vi.fn(),
  canActOnStage: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    platformDocument: { findFirst: mocks.doc },
    user: { findUnique: mocks.user },
    role: { findMany: mocks.role },
    approvalFlowSetting: { findFirst: mocks.flowSetting },
  },
}));
vi.mock('@/lib/approvalChainEngine', () => ({ loadChain: mocks.loadChain, canActOnStage: mocks.canActOnStage }));

import { documentApprovalBlocked, requireChainApprover, verifierRecipients } from '@/lib/platform/document/verificationFlow';

const req = {} as never;
const employeeDoc = { ownerEntityType: 'EMPLOYEE', ownerEntityId: 77 };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.doc.mockResolvedValue(employeeDoc);
  mocks.user.mockResolvedValue({ role: { code: 'EMP' } });
});

describe('requireChainApprover', () => {
  it('lets anyone with the verify permission act when the flow has no approvers set', async () => {
    mocks.loadChain.mockResolvedValue([]);
    expect(await requireChainApprover(req, 1, 5, 10)).toBeNull();
  });

  it('refuses someone who is not an approver on the flow', async () => {
    mocks.loadChain.mockResolvedValue([{ stageOrder: 1, approverType: 'ROLE', approverRoleId: 9, approverUserId: null }]);
    mocks.canActOnStage.mockResolvedValue(false);
    const denied = await requireChainApprover(req, 1, 5, 10);
    expect(denied?.status).toBe(403);
  });

  it('lets an approver of any stage act', async () => {
    mocks.loadChain.mockResolvedValue([
      { stageOrder: 1, approverType: 'REPORTING_MANAGER', approverRoleId: null, approverUserId: null },
      { stageOrder: 2, approverType: 'SPECIFIC_USER', approverRoleId: null, approverUserId: 5 },
    ]);
    mocks.canActOnStage.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    expect(await requireChainApprover(req, 1, 5, 10)).toBeNull();
  });

  it('always lets the HR managers act, even if they are not named on the flow', async () => {
    mocks.loadChain.mockResolvedValue([{ stageOrder: 1, approverType: 'ROLE', approverRoleId: 9, approverUserId: null }]);
    mocks.user.mockResolvedValue({ role: { code: 'hr-admin' } });
    mocks.canActOnStage.mockResolvedValue(false);
    expect(await requireChainApprover(req, 1, 5, 10)).toBeNull();
  });

  it('does not apply to documents that do not belong to an employee', async () => {
    mocks.doc.mockResolvedValue({ ownerEntityType: 'CANDIDATE', ownerEntityId: 3 });
    mocks.loadChain.mockResolvedValue([{ stageOrder: 1, approverType: 'ROLE', approverRoleId: 9, approverUserId: null }]);
    expect(await requireChainApprover(req, 1, 5, 10)).toBeNull();
    expect(mocks.canActOnStage).not.toHaveBeenCalled();
  });
});

describe('verifierRecipients', () => {
  it('notifies nobody extra when the flow has no approvers', async () => {
    mocks.loadChain.mockResolvedValue([]);
    expect(await verifierRecipients(1)).toEqual([]);
  });

  it('notifies the HR managers for an HR stage and the named role for a role stage', async () => {
    mocks.loadChain.mockResolvedValue([
      { stageOrder: 1, approverType: 'HR', approverRoleId: null, approverUserId: null },
      { stageOrder: 2, approverType: 'ROLE', approverRoleId: 9, approverUserId: null },
    ]);
    mocks.role.mockResolvedValue([{ code: 'finance-head' }]);
    const out = await verifierRecipients(1);
    expect(out).toEqual(expect.arrayContaining(['ROLE:hr-admin', 'ROLE:company-admin', 'ROLE:finance-head']));
  });
});

describe('documentApprovalBlocked', () => {
  it('is off (approval applies) when the flow has no setting — the default, Connected', async () => {
    mocks.flowSetting.mockResolvedValue(null);
    expect(await documentApprovalBlocked(1)).toBe(false);
  });
  it('is off when the flow is Connected (LIVE)', async () => {
    mocks.flowSetting.mockResolvedValue({ status: 'LIVE' });
    expect(await documentApprovalBlocked(1)).toBe(false);
  });
  it('is on when the flow is Blocked (HOLD): employee uploads are accepted without approval', async () => {
    mocks.flowSetting.mockResolvedValue({ status: 'HOLD' });
    expect(await documentApprovalBlocked(1)).toBe(true);
  });
});
