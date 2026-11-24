/**
 * Month Close — the rules, pure (safe in client components).
 *
 * A company lists its own desks in Masters > Payroll Settings > Month Close.
 * Each part of a salary month (the whole company, or one unit) sits at one
 * desk; that desk hands it forward or returns it, always by hand. A desk's
 * `kind` says which real work it stands for, which decides
 *   - what Month Close checks before the hand-over (gate), and
 *   - whose buttons that work is (DESKS_FOR_ACTION).
 * Salary calculation itself is not changed by any of this.
 */

export const DESK_KINDS = ['SUBMIT', 'LOCK', 'SALARY', 'APPROVE', 'PAY', 'PUBLISH', 'MANUAL'] as const;
export type DeskKind = (typeof DESK_KINDS)[number];

export const DESK_KIND_LABEL: Record<DeskKind, string> = {
  SUBMIT: 'Finalise attendance',
  LOCK: 'Verify, freeze and push attendance',
  SALARY: 'Calculate salary',
  APPROVE: 'Approve salary',
  PAY: 'Process and mark paid',
  PUBLISH: 'Publish payslips',
  MANUAL: 'Other (nothing to check)',
};

export interface Desk {
  id: number;
  stageOrder: number;
  name: string;
  kind: string;
  buttonLabel: string;
  roleId: number | null;
  userId: number | null;
  dueDay: number | null;
  isActive: boolean;
}

/** Suggested desks for a company setting this up for the first time. */
export const DEFAULT_DESKS: Array<Pick<Desk, 'name' | 'buttonLabel'> & { kind: DeskKind }> = [
  { name: 'Time office', kind: 'SUBMIT', buttonLabel: 'Submit attendance' },
  { name: 'HR check', kind: 'LOCK', buttonLabel: 'Accept and lock' },
  { name: 'Salary', kind: 'SALARY', buttonLabel: 'Send for approval' },
  { name: 'Approval', kind: 'APPROVE', buttonLabel: 'Approve' },
  { name: 'Payment', kind: 'PAY', buttonLabel: 'Payment done' },
  { name: 'Publish', kind: 'PUBLISH', buttonLabel: 'Close month' },
];

export type GuardedAction =
  | 'finalize' | 'verify' | 'freeze' | 'push' | 'reopen-attendance'
  | 'calculate' | 'approve' | 'reopen-run' | 'batch' | 'pay-status' | 'circulate';

/** The desks whose work each button is. */
export const DESKS_FOR_ACTION: Record<GuardedAction, DeskKind[]> = {
  finalize: ['SUBMIT'],
  verify: ['LOCK'],
  freeze: ['LOCK'],
  push: ['LOCK'],
  'reopen-attendance': ['LOCK'],
  calculate: ['SALARY'],
  approve: ['APPROVE'],
  'reopen-run': ['APPROVE'],
  batch: ['SALARY', 'PAY'],
  'pay-status': ['PAY'],
  circulate: ['PUBLISH'],
};

export interface Person {
  userId: number;
  roleId: number | null;
}

/** A desk with neither a person nor a role is open to whoever has the page's permission. */
export function worksAt(desk: Pick<Desk, 'roleId' | 'userId'>, me: Person): boolean {
  if (desk.userId != null) return desk.userId === me.userId;
  if (desk.roleId != null) return desk.roleId === me.roleId;
  return true;
}

export function activeDesks<T extends Desk>(desks: T[]): T[] {
  return desks.filter((d) => d.isActive).sort((a, b) => a.stageOrder - b.stageOrder || a.id - b.id);
}

/** The desks that own an action and whether `me` works at one; null = nobody is set, so nothing is restricted. */
export function deskCheck(desks: Desk[], action: GuardedAction, me: Person): { allowed: boolean; names: string[] } | null {
  const owners = activeDesks(desks).filter((d) => (DESKS_FOR_ACTION[action] as string[]).includes(d.kind));
  if (!owners.length) return null;
  return { allowed: owners.some((d) => worksAt(d, me)), names: owners.map((d) => d.name) };
}

export interface PartPosition {
  deskId: number | null;
  stageOrder: number;
  closed: boolean;
}

/**
 * The desk a part is at. A desk removed or switched off since is skipped: the
 * part is at the next active one in order.
 */
export function currentDesk<T extends Desk>(desks: T[], part: PartPosition | null): T | null {
  const list = activeDesks(desks);
  if (!list.length || part?.closed) return null;
  if (!part) return list[0];
  return list.find((d) => d.id === part.deskId) ?? list.find((d) => d.stageOrder >= part.stageOrder) ?? list[list.length - 1];
}

export function nextDesk<T extends Desk>(desks: T[], desk: T): T | null {
  const list = activeDesks(desks);
  return list[list.findIndex((d) => d.id === desk.id) + 1] ?? null;
}

export function previousDesk<T extends Desk>(desks: T[], desk: T): T | null {
  const list = activeDesks(desks);
  const i = list.findIndex((d) => d.id === desk.id);
  return i > 0 ? list[i - 1] : null;
}

/** What Month Close knows about a part, counted from attendance and payroll. */
export interface PartStats {
  employees: number;
  /** Attendance not finalised yet. */
  notFinalised: number;
  notVerified: number;
  notFrozen: number;
  /** Not pushed to Salary Processing. */
  notPushed: number;
  missingPunches: number;
  runStatus: string | null;
  /** Payroll lines by stage (payStage.ts). */
  pending: number;
  inProgress: number;
  onHold: number;
  credited: number;
  notCirculated: number;
}

const people = (n: number) => `${n} employee${n === 1 ? '' : 's'}`;

/** What is still open at a desk, in words. Empty = ready to hand over. */
export function openItems(kind: string, s: PartStats): string[] {
  const out: string[] = [];
  const approved = s.runStatus === 'APPROVED' || s.runStatus === 'LOCKED' || s.runStatus === 'POSTED';
  switch (kind) {
    case 'SUBMIT':
      if (s.missingPunches) out.push(`${s.missingPunches} missing punch${s.missingPunches === 1 ? '' : 'es'}`);
      if (s.notFinalised) out.push(`${people(s.notFinalised)} not finalised`);
      break;
    case 'LOCK':
      if (s.notFinalised) out.push(`${people(s.notFinalised)} not finalised`);
      if (s.notVerified) out.push(`${people(s.notVerified)} not verified`);
      if (s.notFrozen) out.push(`${people(s.notFrozen)} not frozen`);
      if (s.notPushed) out.push(`${people(s.notPushed)} not pushed to Salary Processing`);
      break;
    case 'SALARY':
      if (!s.runStatus || s.runStatus === 'DRAFT') out.push('Salary is not calculated');
      if (s.onHold) out.push(`${people(s.onHold)} on hold`);
      break;
    case 'APPROVE':
      if (!approved) out.push('Salary is not approved');
      break;
    case 'PAY':
      if (s.pending) out.push(`${people(s.pending)} not processed into a batch`);
      if (s.inProgress) out.push(`${people(s.inProgress)} not credited`);
      if (s.onHold) out.push(`${people(s.onHold)} on hold`);
      break;
    case 'PUBLISH':
      if (s.notCirculated) out.push(`${people(s.notCirculated)} without a published payslip`);
      break;
  }
  return out;
}

/** One line of a desk's checklist. total null = a plain count of what is left. */
export interface ChecklistItem {
  label: string;
  left: number;
  total: number | null;
}

/** The counts shown for the desk a part is at. */
export function checklist(kind: string, s: PartStats): ChecklistItem[] {
  const n = s.employees;
  const lines = s.pending + s.inProgress + s.onHold + s.credited;
  const payable = s.pending + s.inProgress + s.credited;
  const approved = s.runStatus === 'APPROVED' || s.runStatus === 'LOCKED' || s.runStatus === 'POSTED';
  switch (kind) {
    case 'SUBMIT':
      return [
        { label: 'Missing punches', left: s.missingPunches, total: null },
        { label: 'Finalised', left: s.notFinalised, total: n },
      ];
    case 'LOCK':
      return [
        { label: 'Finalised', left: s.notFinalised, total: n },
        { label: 'Verified', left: s.notVerified, total: n },
        { label: 'Frozen', left: s.notFrozen, total: n },
        { label: 'Pushed', left: s.notPushed, total: n },
      ];
    case 'SALARY':
      return [
        { label: 'Salary calculated', left: s.runStatus && s.runStatus !== 'DRAFT' ? n - lines : n, total: n },
        { label: 'On hold', left: s.onHold, total: null },
      ];
    case 'APPROVE':
      return [
        { label: 'Approved', left: approved ? 0 : payable, total: payable },
        { label: 'On hold', left: s.onHold, total: null },
      ];
    case 'PAY':
      return [
        { label: 'In a batch', left: s.pending, total: payable },
        { label: 'Credited', left: s.pending + s.inProgress, total: payable },
        { label: 'On hold', left: s.onHold, total: null },
      ];
    case 'PUBLISH':
      return [{ label: 'Payslips published', left: s.notCirculated, total: s.credited }];
    default:
      return [];
  }
}

/**
 * The date a desk is due for a salary month: that day of the month the cycle
 * ends in when it is on or after the cycle's last day, else of the next month
 * (Submit by the 27th, Pay by the 1st). Short months end on their last day.
 */
export function dueDate(dueDay: number | null, year: number, month: number, cycleEnd: Date): Date | null {
  if (!dueDay) return null;
  const on = (y: number, m: number) => {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return new Date(Date.UTC(y, m - 1, Math.min(dueDay, last)));
  };
  const same = on(year, month);
  if (same >= cycleEnd) return same;
  return month === 12 ? on(year + 1, 1) : on(year, month + 1);
}
