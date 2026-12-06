/**
 * Unified Approvals hub (src/app/approvals/page.tsx) — the queues it reads.
 *
 * No new API: every source is a module's own existing HR/admin list call, and
 * every Approve / Reject goes to that module's own existing endpoint with the
 * body its page already sends — so the module's rules, stages and
 * notifications apply unchanged. A source the caller cannot read (403) is
 * simply left out of the hub.
 *
 * `actions` absent = view only: the row (or the module pill) opens the
 * module's own page, because approving there needs inputs (minutes, arrears,
 * gate, ticked days...).
 */

export type HubCategory = 'recruitment' | 'employees' | 'workforce' | 'payroll' | 'visitor' | 'learning' | 'documents';

export const HUB_CATEGORIES: { key: HubCategory; label: string }[] = [
  { key: 'recruitment', label: 'Recruitment' },
  { key: 'employees', label: 'Employees' },
  { key: 'workforce', label: 'Workforce' },
  { key: 'payroll', label: 'Payroll' },
  { key: 'visitor', label: 'Visitor' },
  { key: 'learning', label: 'Learning' },
  { key: 'documents', label: 'Documents' },
];

export type HubFact = { label: string; value: string };

export type HubRow = {
  key: string;
  sourceId: string;
  id: number;
  employeeId: number | null;
  employeeName: string;
  employeeCode: string;
  summary: string;
  detail: string;
  submittedAt: string | null;
  /** Rupees, for sorting by value and the bulk total. */
  amount: number | null;
  /** What the Amount column shows: ₹, days, hours, a date range. */
  amountText: string;
  stage: string;
  facts: HubFact[];
};

type Call = { url: string; method?: 'POST' | 'PATCH' | 'PUT'; body?: unknown };

export type HubSource = {
  id: string;
  /** Module pill / badge label. */
  module: string;
  category: HubCategory;
  /** The module's own approval page (also the pending-counts key). */
  href: string;
  /** Existing list call. Absent = count-only pill (no rows in the hub). */
  list?: string;
  map?: (raw: Raw) => Omit<HubRow, 'key' | 'sourceId'> | null;
  actions?: {
    approve: (row: HubRow) => Call;
    reject: (row: HubRow, reason: string) => Call;
    /** Minimum reason length the module enforces (default 1). */
    minReason?: number;
  };
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = any;

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
export const formatInr = (n: number) => inr.format(n);

const num = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Date-only (UTC midnight) values → "06 Dec". */
const day = (v: unknown) => {
  if (!v) return '';
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });
};
const dayYear = (v: unknown) => {
  if (!v) return '';
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
};
const range = (a: unknown, b: unknown) => {
  const x = day(a);
  const y = day(b);
  return !y || x === y ? x : `${x} – ${y}`;
};
const plural = (n: number | null, one: string) => (n == null ? '' : `${n % 1 === 0 ? n : n.toFixed(1)} ${one}${n === 1 ? '' : 's'}`);

function emp(e: Raw): Pick<HubRow, 'employeeId' | 'employeeName' | 'employeeCode'> {
  if (!e) return { employeeId: null, employeeName: '—', employeeCode: '' };
  return {
    employeeId: e.id ?? null,
    employeeName: `${e.firstName ?? ''} ${e.lastName ?? ''}`.trim() || e.name || '—',
    employeeCode: e.oldEmployeeCode || e.employeeCode || '',
  };
}

const STAGE: Record<string, string> = {
  pending_manager: 'With manager',
  pending_hr: 'Pending HR',
  pending: 'Pending',
  PENDING: 'Pending',
};
const stage = (s: unknown) => STAGE[String(s)] ?? 'Pending';

const clean = (facts: (HubFact | false | null | undefined)[]) => facts.filter((f): f is HubFact => !!f && !!f.value);

/* ── two-stage workforce queues (admin/HR acts at pending_hr) ── */

const rejectionReason = (base: string) => ({
  approve: (r: HubRow): Call => ({ url: `${base}/${r.id}/approve`, body: {} }),
  reject: (r: HubRow, reason: string): Call => ({ url: `${base}/${r.id}/reject`, body: { rejectionReason: reason } }),
});

export const HUB_SOURCES: HubSource[] = [
  {
    id: 'leave',
    module: 'Leave',
    category: 'workforce',
    href: '/approvals/workforce/leave',
    list: '/api/workforce/leave/applications?queue=hr',
    map: (r) => {
      const days = num(r.numberOfDays);
      return {
        id: r.id,
        ...emp(r.employee),
        summary: `${r.leaveMaster?.name ?? 'Leave'}${r.isHalfDay ? ' (half day)' : ''}`,
        detail: r.reason ?? '',
        submittedAt: r.appliedAt ?? r.createdAt ?? null,
        amount: null,
        amountText: plural(days, 'day'),
        stage: stage(r.status),
        facts: clean([
          { label: 'Leave type', value: r.leaveMaster?.name ?? '' },
          { label: 'Dates', value: range(r.fromDate, r.toDate) },
          { label: 'Days', value: plural(days, 'day') },
          { label: 'Reason', value: r.reason ?? '' },
        ]),
      };
    },
    actions: rejectionReason('/api/workforce/leave/applications'),
  },
  {
    id: 'permission',
    module: 'Permission',
    category: 'workforce',
    href: '/approvals/workforce/permission',
    list: '/api/workforce/permission?scope=hr',
    map: (r) => {
      const hours = num(r.hours);
      const hhmm = (v: unknown) => { const t = String(v ?? ''); return t.length > 8 ? t.slice(11, 16) : t.slice(0, 5); };
      const time = r.fromTime && r.toTime ? `${hhmm(r.fromTime)} – ${hhmm(r.toTime)}` : '';
      return {
        id: r.id,
        ...emp(r.employee),
        summary: `Permission${time ? ` ${time}` : ''}`,
        detail: r.reason ?? '',
        submittedAt: r.appliedAt ?? r.createdAt ?? null,
        amount: null,
        amountText: plural(hours, 'hr'),
        stage: stage(r.status),
        facts: clean([
          { label: 'Date', value: dayYear(r.date) },
          { label: 'Time', value: time },
          { label: 'Hours', value: plural(hours, 'hr') },
          { label: 'Reason', value: r.reason ?? '' },
        ]),
      };
    },
    actions: rejectionReason('/api/workforce/permission'),
  },
  {
    id: 'mispunch',
    module: 'Mis-punch',
    category: 'workforce',
    href: '/approvals/workforce/mispunch',
    list: '/api/workforce/mispunch?scope=hr',
    map: (r) => ({
      id: r.id,
      ...emp(r.employee),
      summary: `Mis-punch correction${r.correctionType ? ` (${String(r.correctionType).replace(/_/g, ' ')})` : ''}`,
      detail: r.reason ?? '',
      submittedAt: r.appliedAt ?? r.createdAt ?? null,
      amount: null,
      amountText: day(r.date),
      stage: stage(r.status),
      facts: clean([
        { label: 'Date', value: dayYear(r.date) },
        { label: 'Correction', value: r.correctionType ? String(r.correctionType).replace(/_/g, ' ') : '' },
        { label: 'Reason', value: r.reason ?? '' },
      ]),
    }),
    actions: rejectionReason('/api/workforce/mispunch'),
  },
  {
    id: 'on-duty',
    module: 'On-Duty',
    category: 'workforce',
    href: '/approvals/workforce/on-duty',
    list: '/api/workforce/on-duty?scope=hr',
    map: (r) => {
      const live = r.durationType === 'live' && r.odOutAt;
      const hm = (v: unknown) => (v ? String(v).slice(11, 16) : '—');
      return {
        id: r.id,
        ...emp(r.employee),
        summary: `On-Duty: ${r.location ?? ''}`,
        detail: r.purpose ?? '',
        submittedAt: r.appliedAt ?? r.createdAt ?? null,
        amount: null,
        amountText: live ? `OD ${hm(r.odOutAt)} – ${hm(r.odInAt)}` : range(r.fromDate, r.toDate),
        stage: stage(r.status),
        facts: clean([
          { label: 'Place', value: r.location ?? '' },
          { label: live ? 'Date' : 'Dates', value: live ? dayYear(r.fromDate) : range(r.fromDate, r.toDate) },
          live && { label: 'OD out / in', value: `${hm(r.odOutAt)} – ${hm(r.odInAt)}` },
          { label: 'Purpose', value: r.purpose ?? '' },
        ]),
      };
    },
    actions: {
      approve: (r) => ({ url: `/api/workforce/on-duty/${r.id}/approve` }),
      reject: (r, reason) => ({ url: `/api/workforce/on-duty/${r.id}/reject`, body: { rejectionReason: reason } }),
    },
  },
  {
    id: 'wfh',
    module: 'Work From Home',
    category: 'workforce',
    href: '/approvals/workforce/wfh',
    list: '/api/workforce/wfh?scope=hr',
    map: (r) => ({
      id: r.id,
      ...emp(r.employee),
      summary: 'Work from home',
      detail: r.reason ?? '',
      submittedAt: r.appliedAt ?? r.createdAt ?? null,
      amount: null,
      amountText: range(r.fromDate, r.toDate),
      stage: stage(r.status),
      facts: clean([
        { label: 'Dates', value: range(r.fromDate, r.toDate) },
        { label: 'Reason', value: r.reason ?? '' },
      ]),
    }),
    actions: {
      approve: (r) => ({ url: `/api/workforce/wfh/${r.id}/approve` }),
      reject: (r, reason) => ({ url: `/api/workforce/wfh/${r.id}/reject`, body: { rejectionReason: reason } }),
    },
  },
  {
    id: 'comp-off-cash',
    module: 'Comp-off Cash',
    category: 'workforce',
    href: '/approvals/workforce/comp-off-cash',
    list: '/api/workforce/comp-off-cash?scope=hr',
    map: (r) => {
      const amount = num(r.amount);
      const days = num(r.days);
      return {
        id: r.id,
        ...emp(r.employee),
        summary: `Comp-off encash: ${plural(days, 'day')}`,
        detail: r.reason ?? '',
        submittedAt: r.createdAt ?? null,
        amount,
        amountText: amount != null ? formatInr(amount) : plural(days, 'day'),
        stage: stage(r.status),
        facts: clean([
          { label: 'Worked on', value: dayYear(r.workedDate) },
          { label: 'Days', value: plural(days, 'day') },
          { label: 'Amount', value: amount != null ? formatInr(amount) : '' },
          { label: 'Reason', value: r.reason ?? '' },
        ]),
      };
    },
    actions: {
      approve: (r) => ({ url: `/api/workforce/comp-off-cash/${r.id}/approve` }),
      reject: (r, reason) => ({ url: `/api/workforce/comp-off-cash/${r.id}/reject`, body: { reason } }),
    },
  },
  {
    id: 'benefit',
    module: 'Benefit Requests',
    category: 'workforce',
    href: '/approvals/workforce/benefit-requests',
    list: '/api/workforce/benefit-requests?status=PENDING',
    map: (r) => {
      if (r.status && r.status !== 'PENDING') return null;
      const amount = num(r.amount);
      return {
        id: r.id,
        employeeId: r.employeeId ?? r.employee?.id ?? null,
        employeeName: r.employeeName ?? `${r.employee?.firstName ?? ''} ${r.employee?.lastName ?? ''}`.trim(),
        employeeCode: r.employeeCode ?? r.employee?.oldEmployeeCode ?? r.employee?.employeeCode ?? '',
        summary: r.name ?? r.code ?? 'Benefit',
        detail: r.reason ?? '',
        submittedAt: r.requestedAt ?? null,
        amount,
        amountText: amount != null ? formatInr(amount) : '',
        stage: 'Pending HR',
        facts: clean([
          { label: 'Benefit', value: r.name ?? r.code ?? '' },
          { label: 'Amount', value: amount != null ? formatInr(amount) : '' },
          { label: 'Reason', value: r.reason ?? '' },
        ]),
      };
    },
    actions: {
      approve: (r) => ({ url: `/api/workforce/benefit-requests/${r.id}/decision`, body: { action: 'APPROVED' } }),
      reject: (r, reason) => ({ url: `/api/workforce/benefit-requests/${r.id}/decision`, body: { action: 'REJECTED', remarks: reason } }),
    },
  },
  { id: 'overtime', module: 'Overtime', category: 'workforce', href: '/approvals/workforce/overtime' },
  { id: 'lom', module: 'LOM', category: 'workforce', href: '/approvals/workforce/lom' },
  { id: 'leave-conflicts', module: 'Leave Conflicts', category: 'workforce', href: '/approvals/workforce/leave-conflicts' },

  /* ── payroll ── */
  {
    id: 'loans',
    module: 'Loans & Advances',
    category: 'payroll',
    href: '/approvals/payroll/loans',
    list: '/api/payroll/loans',
    map: (r) => {
      if (r.status !== 'pending') return null;
      const principal = num(r.principal);
      const emi = num(r.installmentAmount);
      return {
        id: r.id,
        ...emp(r.employee),
        summary: `${r.loanType?.name ?? 'Loan'}${r.tenureMonths ? ` · ${r.tenureMonths} EMIs` : ''}`,
        detail: r.remarks ?? '',
        submittedAt: r.createdAt ?? null,
        amount: principal,
        amountText: principal != null ? formatInr(principal) : '',
        stage: 'Pending',
        facts: clean([
          { label: 'Loan type', value: r.loanType?.name ?? '' },
          { label: 'Principal', value: principal != null ? formatInr(principal) : '' },
          { label: 'EMI', value: emi != null ? `${formatInr(emi)} × ${r.tenureMonths ?? '?'}` : '' },
          { label: 'Interest', value: r.interestRate != null ? `${r.interestRate}%` : '' },
          { label: 'Remarks', value: r.remarks ?? '' },
        ]),
      };
    },
    actions: rejectionReason('/api/payroll/loans'),
  },
  { id: 'salary-processing', module: 'Salary Processing', category: 'payroll', href: '/approvals/payroll/salary-processing' },
  { id: 'salary-revision', module: 'Salary Revision', category: 'payroll', href: '/approvals/payroll/salary-revision' },
  { id: 'petrol-claims', module: 'Petrol Claims', category: 'payroll', href: '/approvals/payroll/petrol-claims' },
  { id: 'performance-incentive', module: 'Performance Incentive', category: 'payroll', href: '/approvals/payroll/performance-incentive' },
  { id: 'other-incentives', module: 'Other Incentives', category: 'payroll', href: '/approvals/payroll/other-incentives' },
  { id: 'full-and-final', module: 'Full & Final', category: 'payroll', href: '/approvals/payroll/full-and-final' },

  /* ── employees (platform workflow inbox: only requests at the caller's level) ── */
  ...(
    [
      ['EMP_PROMOTION', 'promotion', 'Promotion'],
      ['EMP_TRANSFER', 'transfer', 'Transfer'],
      ['EMP_DESIGNATION_CHANGE', 'designation-change', 'Designation Change'],
    ] as const
  ).map(
    ([code, slug, label]): HubSource => ({
      id: slug,
      module: label,
      category: 'employees',
      href: `/approvals/employees/${slug}`,
      list: `/api/platform/workflow/inbox?requestTypeCode=${code}&limit=200`,
      map: (r) => ({
        id: r.id,
        employeeId: r.subjectEmpId ?? null,
        employeeName: '',
        employeeCode: '',
        summary: r.title ?? label,
        detail: r.requestNo ?? '',
        submittedAt: r.submittedAt ?? null,
        amount: null,
        amountText: r.payload?.effectiveFrom ? `From ${day(r.payload.effectiveFrom)}` : '',
        stage: r.currentLevel ? `Level ${r.currentLevel}` : 'Pending',
        facts: clean([
          { label: 'Request no.', value: r.requestNo ?? '' },
          { label: 'Effective from', value: dayYear(r.payload?.effectiveFrom) },
          { label: 'Due by', value: dayYear(r.dueAt) },
        ]),
      }),
      actions: {
        approve: (r) => ({ url: `/api/platform/workflow/requests/${r.id}/approve` }),
        reject: (r, reason) => ({ url: `/api/platform/workflow/requests/${r.id}/reject`, body: { reason } }),
        minReason: 10,
      },
    })
  ),

  /* ── recruitment ── */
  ...(
    [
      ['Requisition', 'hiring', 'Hiring Requisition'],
      ['InterviewOverride', 'interview-override', 'Interview Override'],
      ['Selection', 'final-selection', 'Final Selection'],
    ] as const
  ).map(
    ([type, slug, label]): HubSource => ({
      id: slug,
      module: label,
      category: 'recruitment',
      href: `/approvals/recruitment/${slug}`,
      list: `/api/recruitment/approvals?type=${type}`,
      map: (r) => ({
        id: r.approvalId,
        employeeId: null,
        employeeName: r.requestedBy ?? '—',
        employeeCode: [r.department, r.designation].filter(Boolean).join(' · '),
        summary: r.title ?? label,
        detail: r.summary ?? '',
        submittedAt: r.requestedAt ?? null,
        amount: null,
        amountText: r.of ? `Level ${r.level} of ${r.of}` : '',
        stage: 'Pending',
        facts: clean([
          { label: 'Department', value: r.department ?? '' },
          { label: 'Designation', value: r.designation ?? '' },
          { label: 'Summary', value: r.summary ?? '' },
          { label: 'Due by', value: dayYear(r.dueAt) },
        ]),
      }),
      actions: {
        approve: (r) => ({ url: `/api/recruitment/approvals/${r.id}/decide`, body: { decision: 'Approved', remarks: null } }),
        reject: (r, reason) => ({ url: `/api/recruitment/approvals/${r.id}/decide`, body: { decision: 'Rejected', remarks: reason } }),
      },
    })
  ),
  {
    id: 'headcount',
    module: 'Headcount Extension',
    category: 'recruitment',
    href: '/approvals/recruitment/headcount',
    list: '/api/recruitment/headcount-extensions?status=all',
    map: (r) => {
      if (r.status !== 'pending_manager' && r.status !== 'pending_hr') return null;
      return {
        id: r.id,
        employeeId: null,
        employeeName: r.requestedBy ?? '—',
        employeeCode: [r.subDepartment?.department?.name, r.subDepartment?.name].filter(Boolean).join(' · '),
        summary: `Headcount +${r.extendBy ?? '?'}${r.subDepartment?.name ? ` · ${r.subDepartment.name}` : ''}`,
        detail: r.reason ?? '',
        submittedAt: r.createdAt ?? null,
        amount: null,
        amountText: r.extendBy != null ? `+${r.extendBy}` : '',
        stage: stage(r.status),
        facts: clean([
          { label: 'Sub-department', value: r.subDepartment?.name ?? '' },
          { label: 'Sanctioned now', value: r.subDepartment?.sanctionedHeadcount != null ? String(r.subDepartment.sanctionedHeadcount) : '' },
          { label: 'Extend by', value: r.extendBy != null ? `+${r.extendBy}` : '' },
          { label: 'Reason', value: r.reason ?? '' },
        ]),
      };
    },
    actions: {
      approve: (r) => ({ url: `/api/recruitment/headcount-extensions/${r.id}/decide`, body: { action: 'approve', remarks: null } }),
      reject: (r, reason) => ({ url: `/api/recruitment/headcount-extensions/${r.id}/decide`, body: { action: 'reject', remarks: reason } }),
    },
  },
  { id: 'joining', module: 'Joining', category: 'recruitment', href: '/approvals/recruitment/joining' },
  { id: 'offer', module: 'Offers', category: 'recruitment', href: '/approvals/recruitment/offer' },

  /* ── count-only queues ── */
  { id: 'visitor-pass', module: 'Visitor Pass', category: 'visitor', href: '/approvals/visitor/pass' },
  { id: 'nominations', module: 'Training Nominations', category: 'learning', href: '/approvals/learning/nominations' },
  { id: 'documents', module: 'Document Verification', category: 'documents', href: '/approvals/documents/verification' },
];

/** Runs one source's existing list call and maps it. 403 / errors → no rows. */
export async function loadSource(src: HubSource): Promise<HubRow[]> {
  if (!src.list || !src.map) return [];
  try {
    const res = await fetch(src.list);
    if (!res.ok) return [];
    const json = await res.json();
    const list: Raw[] = Array.isArray(json) ? json : (json.data ?? json.items ?? []);
    const out: HubRow[] = [];
    for (const raw of list) {
      const m = src.map(raw);
      if (m && m.id != null) out.push({ ...m, key: `${src.id}:${m.id}`, sourceId: src.id });
    }
    return out;
  } catch {
    return [];
  }
}

/** Calls the module's own approve / reject endpoint. Throws the module's error text. */
export async function runCall(call: Call): Promise<void> {
  const res = await fetch(call.url, {
    method: call.method ?? 'POST',
    headers: call.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: call.body !== undefined ? JSON.stringify(call.body) : undefined,
  });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new Error(j.error ?? j.message ?? `Failed (${res.status})`);
  }
}

export const sourceById = new Map(HUB_SOURCES.map((s) => [s.id, s]));
