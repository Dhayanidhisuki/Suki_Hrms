/**
 * ESS My Profile — read-only mirrors of the Employee Master tabs an employee
 * cannot edit (Job & Employment, Salary, Benefits, Assets, Projects, Training,
 * KPI / KRA) plus the HR-controlled personal flags. All data comes from
 * GET /api/ess/my-profile/more, loaded lazily the first time one of these
 * tabs is opened (useMoreProfile).
 */

'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Alert, SectionCard, Spinner, StatusBadge, type BadgeTone } from '@/components/ui';
import {
  DASH, fmtBool, fmtDate, fmtMoney, fmtPercent, fmtPerson, fmtText, labelFor, splitSalaryComponents,
} from '@/lib/essReadOnlyTabs';

type Person = { firstName: string; lastName: string; employeeCode: string; oldEmployeeCode: string | null } | null;

export interface MoreProfile {
  job: Record<string, unknown> & { reportingManager: Person; secondReportingManager: Person };
  personalHr: Record<string, unknown> | null;
  emergencyContacts: { id: number; contactName: string; relationship: string; homePhone: string | null; alternatePhone: string | null; email: string | null; address: string | null; remarks: string | null }[];
  /** False when the company hides salary details from ESS (salary is then null). */
  salaryVisible?: boolean;
  salary: {
    revisions: { id: number; financialYear: string | null; grossSalary: number; netSalary: number | null; effectiveFrom: string; effectiveTo: string | null; components: { name: string; code: string; type: string; amount: number }[] }[];
    ctc: { id: number; effectiveFrom: string; effectiveTo: string | null; basic: number; monthlyCtc: number; annualCtc: number }[];
    ctcComponents: { id: number; name: string; amount: number }[];
  } | null;
  benefits: { id: number; code: string; name: string; employeeType: string; amount: number }[];
  assets: { id: number; assetTypeName: string; serialNumber: string | null; make: string | null; model: string | null; ram: string | null; rom: string | null; os: string | null; ipAddress: string | null; assetValue: number | null; allocatedDate: string; expectedReturnDate: string | null; returnedDate: string | null; notes: string | null }[];
  projects: { id: number; projectCode: string; projectName: string; clientName: string | null; batchName: string | null; contributionPercent: number; effectiveFrom: string; effectiveTo: string | null; status: 'upcoming' | 'active' | 'ended'; remarks: string | null }[];
  training: { id: number; programName: string; scheduledDate: string | null; method: string | null; attendanceStatus: string | null; attendancePercent: number | null; result: string | null; status: string }[];
  kra: { id: number; status: string; submittedAt: string | null; acceptedAt: string | null; cycle: { code: string; name: string }; template: { code: string; name: string } | null; kras: { id: number; code: string; name: string; weightage: number; kpis: { id: number; code: string; name: string; target: number; unit: string; weightage: number }[] }[] }[];
}

/** Loads /more once, the first time `enabled` turns true. */
export function useMoreProfile(enabled: boolean) {
  const [data, setData] = useState<MoreProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requested, setRequested] = useState(false);

  useEffect(() => {
    if (!enabled || requested) return;
    // Lazy first load — flips its own loading flags, which is the point.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRequested(true);
    setLoading(true);
    fetch('/api/ess/my-profile/more')
      .then(async (res) => {
        if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'Failed to load these details');
        setData((await res.json()) as MoreProfile);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load these details'))
      .finally(() => setLoading(false));
  }, [enabled, requested]);

  return { data, loading, error };
}

/** Spinner / error / content wrapper shared by every lazy tab. */
export function MoreGate({ state, children }: { state: ReturnType<typeof useMoreProfile>; children: (d: MoreProfile) => ReactNode }) {
  if (state.error) return <Alert tone="danger">{state.error}</Alert>;
  if (state.loading || !state.data) {
    return <div className="flex justify-center py-10"><Spinner /></div>;
  }
  return <>{children(state.data)}</>;
}

function DefList({ items }: { items: [string, string][] }) {
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
      {items.map(([label, value]) => (
        <div key={label}>
          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{label}</div>
          <div className="text-sm font-medium break-words" style={{ color: 'var(--text-primary)' }}>{value || DASH}</div>
        </div>
      ))}
    </div>
  );
}

function Empty({ text = 'Nothing recorded yet.' }: { text?: string }) {
  return <p className="px-1 py-4 text-center text-sm" style={{ color: 'var(--text-muted)' }}>{text}</p>;
}

function SimpleTable({ head, rows, emptyText }: { head: string[]; rows: ReactNode[][]; emptyText?: string }) {
  if (rows.length === 0) return <Empty text={emptyText} />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
            {head.map((h) => (
              <th key={h} className="px-3 py-2.5 text-left text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, i) => (
            <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : 'transparent' }}>
              {cells.map((c, j) => (
                <td key={j} className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─── Job & Employment ────────────────────────────────────────────────────────

export function JobEmploymentTab({ job }: { job: MoreProfile['job'] }) {
  const j = job as Record<string, unknown>;
  const t = (k: string) => fmtText(j[k]);
  return (
    <div className="space-y-4">
      <SectionCard title="Basic Details">
        <DefList
          items={[
            ['Title', t('title')],
            ['Office Email ID', t('officeEmail')],
            ['Company', t('company')],
            ['Unit / Branch / Site', t('unit')],
            ['Department', t('department')],
            ['Sub Department', t('subDepartment')],
            ['Designation', t('designation')],
            ['Employee Type', t('employeeType')],
            ['Category', t('category')],
            ['Subcategory', t('subCategory')],
            ['Grade', t('grade')],
            ['Level', t('level')],
            ['Additional Role', t('additionalRole')],
            ['Reporting Manager', fmtPerson(job.reportingManager)],
            ['Second Reporting Manager', fmtPerson(job.secondReportingManager)],
            ['Employee Status', labelFor('status', j.status)],
            ['Date of Joining', fmtDate(j.joinDate)],
            ['Probation Period (months)', t('probationPeriodMonths')],
            ['Probation End Date', fmtDate(j.probationEndDate)],
            ['Confirmation Date', fmtDate(j.confirmationDate)],
            ['Shift Assignment', labelFor('shiftAssignment', j.shiftAssignmentType)],
            ['Shift', t('shift')],
            ['Shift Rotation Plan', t('shiftRotationPlan')],
          ]}
        />
      </SectionCard>
      <SectionCard title="Job Profile">
        <DefList
          items={[
            ['Wage Type', labelFor('wageType', j.wageType)],
            ['Payment Mode', labelFor('paymentMode', j.paymentMode)],
            ['Official Email', t('officialEmail')],
            ['Petrol Allowance', fmtBool(j.petrolAllowance)],
            ['PF Applicable', fmtBool(j.pfApplicable)],
            ['ESI Applicable', fmtBool(j.esiApplicable)],
            ['Professional Tax Applicable', fmtBool(j.professionalTaxApplicable)],
            ['Bonus Applicable', fmtBool(j.bonusApplicable)],
            ['Insurance Applicable', fmtBool(j.insuranceApplicable)],
            ['Insurance Slab', j.insuranceApplicable ? fmtMoney(j.insuranceAmount) : '—'],
            ['LTA/UTA Eligible', fmtBool(j.ltaEligible)],
            ['PF Restriction Amount', fmtMoney(j.pfRestrictionAmount)],
            ['Overtime Allowed', fmtBool(j.overtimeAllowed)],
            ['Overtime Factor', t('overtimeFactor')],
            ['Overtime Rate / Hour', fmtMoney(j.overtimeRatePerHour)],
            ['Loss of Minutes Deduction Applicable', fmtBool(j.lossOfMinutesDeductionApplicable)],
            ['Allowed Loss of Minutes', t('allowedLossOfMinutes')],
            ['Number of Leaves Allowed', t('numberOfLeavesAllowed')],
            ['Permission Request Allowed', fmtBool(j.permissionRequestAllowed)],
            ['Permission Hours', t('permissionHours')],
            ['Company Contact 1', t('companyContact1')],
            ['Company Contact 2', t('companyContact2')],
            ['IP Address 1', t('ipAddress1')],
            ['IP Address 2', t('ipAddress2')],
          ]}
        />
      </SectionCard>
    </div>
  );
}

// ─── Personal tab — HR-controlled flags (display only) ───────────────────────

export function PersonalHrFlags({ state }: { state: ReturnType<typeof useMoreProfile> }) {
  return (
    <SectionCard title="Set by HR" description="These are maintained by HR and cannot be changed here.">
      <MoreGate state={state}>
        {(d) => {
          const p = d.personalHr;
          if (!p) return <Empty />;
          return (
            <DefList
              items={[
                ['Issued Mobile Number', fmtText(p.issuedMobileNumber)],
                ['Mobile Deduction Applicable', fmtBool(p.mobileDeductionApplicable)],
                ['Canteen Allowance Applicable', fmtBool(p.canteenAllowanceApplicable)],
                ['Loan Instalment Month', fmtText(p.loanInstalmentMonth)],
                ['NDA Document', fmtBool(p.ndaDocument)],
                ['Fitness Certificate', fmtBool(p.fitnessCertificate)],
              ]}
            />
          );
        }}
      </MoreGate>
    </SectionCard>
  );
}

// ─── Emergency tab — columns the self-service form does not carry ────────────

export function EmergencyExtras({ state }: { state: ReturnType<typeof useMoreProfile> }) {
  return (
    <MoreGate state={state}>
      {(d) => {
        const rows = d.emergencyContacts.filter((c) => c.homePhone || c.alternatePhone || c.email || c.address || c.remarks);
        if (rows.length === 0) return null;
        return (
          <SectionCard title="More Contact Details" description="Recorded by HR for your emergency contacts.">
            <SimpleTable
              head={['Name', 'Home Phone Number', 'Alternate Phone Number', 'Email', 'Address', 'Remarks']}
              rows={rows.map((c) => [`${c.contactName} (${c.relationship})`, fmtText(c.homePhone), fmtText(c.alternatePhone), fmtText(c.email), fmtText(c.address), fmtText(c.remarks)])}
            />
          </SectionCard>
        );
      }}
    </MoreGate>
  );
}

// ─── Salary ──────────────────────────────────────────────────────────────────

export function SalaryTab({ salary }: { salary: NonNullable<MoreProfile['salary']> }) {
  const current = salary.revisions.find((r) => !r.effectiveTo) ?? null;
  const split = current ? splitSalaryComponents(current.components) : null;
  return (
    <div className="space-y-4">
      <SectionCard title="Current Salary" description="Your salary as recorded by HR.">
        {!current || !split ? (
          <Empty />
        ) : (
          <div className="space-y-4">
            <DefList
              items={[
                ['Effective From', fmtDate(current.effectiveFrom)],
                ['Financial Year', fmtText(current.financialYear)],
                ['Gross Salary', fmtMoney(current.grossSalary)],
                ['Net Salary', fmtMoney(current.netSalary)],
              ]}
            />
            <SimpleTable
              head={['Component', 'Type', 'Amount (per month)']}
              rows={[...split.earnings, ...split.deductions, ...split.other].map((c) => [c.name, c.type === 'deduction' ? 'Deduction' : c.type === 'earning' ? 'Earning' : fmtText(c.type), fmtMoney(c.amount)])}
              emptyText="No components recorded."
            />
          </div>
        )}
      </SectionCard>

      <SectionCard title="CTC Details" count={salary.ctc.length}>
        <SimpleTable
          head={['Effective From', 'Effective To', 'Monthly CTC', 'Annual CTC', 'Basic']}
          rows={salary.ctc.map((c) => [
            fmtDate(c.effectiveFrom),
            c.effectiveTo ? fmtDate(c.effectiveTo) : <StatusBadge key="cur" tone="success" size="xs">Current</StatusBadge>,
            fmtMoney(c.monthlyCtc),
            fmtMoney(c.annualCtc),
            fmtMoney(c.basic),
          ])}
        />
        {salary.ctcComponents.length > 0 && (
          <div className="mt-4">
            <div className="mb-1 text-xs font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>CTC-only components (current)</div>
            <SimpleTable head={['Component', 'Amount (per month)']} rows={salary.ctcComponents.map((c) => [c.name, fmtMoney(c.amount)])} />
          </div>
        )}
      </SectionCard>

      <SectionCard title="Salary Revision History" count={salary.revisions.length}>
        <SimpleTable
          head={['Effective From', 'Effective To', 'Financial Year', 'Gross Salary', 'Net Salary']}
          rows={salary.revisions.map((r) => [
            fmtDate(r.effectiveFrom),
            r.effectiveTo ? fmtDate(r.effectiveTo) : <StatusBadge key="cur" tone="success" size="xs">Current</StatusBadge>,
            fmtText(r.financialYear),
            fmtMoney(r.grossSalary),
            fmtMoney(r.netSalary),
          ])}
        />
      </SectionCard>
    </div>
  );
}

// ─── Benefits / Assets / Projects / Training ─────────────────────────────────

export function BenefitsTab({ benefits }: { benefits: MoreProfile['benefits'] }) {
  return (
    <SectionCard title="Benefits" count={benefits.length}>
      <SimpleTable
        head={['Code', 'Benefit', 'Employee Type', 'Amount']}
        rows={benefits.map((b) => [b.code, b.name, b.employeeType, fmtMoney(b.amount)])}
        emptyText="No benefits enrolled yet."
      />
    </SectionCard>
  );
}

export function AssetsTab({ assets }: { assets: MoreProfile['assets'] }) {
  return (
    <SectionCard title="Assets" count={assets.length}>
      <SimpleTable
        head={['Asset Type', 'Serial Number', 'Make / Model', 'RAM / ROM', 'OS', 'IP Address', 'Asset Value', 'Issue Date', 'Expected Return Date', 'Status', 'Comments']}
        rows={assets.map((a) => [
          a.assetTypeName,
          fmtText(a.serialNumber),
          fmtText([a.make, a.model].filter(Boolean).join(' ')),
          fmtText([a.ram, a.rom].filter(Boolean).join(' / ')),
          fmtText(a.os),
          fmtText(a.ipAddress),
          fmtMoney(a.assetValue),
          fmtDate(a.allocatedDate),
          fmtDate(a.expectedReturnDate),
          a.returnedDate ? `Returned ${fmtDate(a.returnedDate)}` : <StatusBadge key="act" tone="success" size="xs">Active</StatusBadge>,
          fmtText(a.notes),
        ])}
        emptyText="No assets allocated yet."
      />
    </SectionCard>
  );
}

const PROJECT_TONE: Record<MoreProfile['projects'][number]['status'], BadgeTone> = { upcoming: 'info', active: 'success', ended: 'neutral' };
const PROJECT_LABEL: Record<MoreProfile['projects'][number]['status'], string> = { upcoming: 'Upcoming', active: 'Active', ended: 'Ended' };

export function ProjectsTab({ projects }: { projects: MoreProfile['projects'] }) {
  return (
    <SectionCard title="Projects" count={projects.length}>
      <SimpleTable
        head={['Project', 'Client', 'Batch', 'Contribution', 'From', 'To', 'Status', 'Remarks']}
        rows={projects.map((p) => [
          `${p.projectCode} — ${p.projectName}`,
          fmtText(p.clientName),
          fmtText(p.batchName),
          fmtPercent(p.contributionPercent),
          fmtDate(p.effectiveFrom),
          fmtDate(p.effectiveTo),
          <StatusBadge key="st" tone={PROJECT_TONE[p.status]} dot size="xs">{PROJECT_LABEL[p.status]}</StatusBadge>,
          fmtText(p.remarks),
        ])}
        emptyText="Not assigned to any project yet."
      />
    </SectionCard>
  );
}

export function TrainingTab({ training }: { training: MoreProfile['training'] }) {
  return (
    <SectionCard title="Training History" count={training.length}>
      <SimpleTable
        head={['Program', 'Date', 'Method', 'Attendance', 'Attendance %', 'Result', 'Status']}
        rows={training.map((t) => [
          t.programName,
          fmtDate(t.scheduledDate),
          fmtText(t.method),
          fmtText(t.attendanceStatus),
          t.attendancePercent != null ? `${t.attendancePercent}%` : DASH,
          fmtText(t.result),
          fmtText(t.status),
        ])}
        emptyText="No training history recorded yet."
      />
    </SectionCard>
  );
}

// ─── KPI / KRA ───────────────────────────────────────────────────────────────

const GOAL_TONE: Record<string, BadgeTone> = { PENDING_ACCEPTANCE: 'warning', ACCEPTED: 'success', RETURNED: 'danger', COMPLETED: 'success' };
const GOAL_LABEL: Record<string, string> = { PENDING_ACCEPTANCE: 'Pending acceptance', ACCEPTED: 'Accepted', RETURNED: 'Returned by employee', COMPLETED: 'Completed' };

export function KraTab({ sets }: { sets: MoreProfile['kra'] }) {
  if (sets.length === 0) {
    return <SectionCard title="KPI / KRA"><Empty text="No KRA/KPI goals assigned for any performance cycle yet." /></SectionCard>;
  }
  return (
    <div className="space-y-4">
      {sets.map((s) => (
        <SectionCard
          key={s.id}
          title={`${s.cycle.code} — ${s.cycle.name}`}
          description={`${s.template ? `${s.template.code} · ` : ''}${s.kras.length} KRA${s.kras.length === 1 ? '' : 's'}${s.acceptedAt ? ` · accepted ${fmtDate(s.acceptedAt)}` : s.submittedAt ? ` · assigned ${fmtDate(s.submittedAt)}` : ''}`}
          actions={<StatusBadge tone={GOAL_TONE[s.status] ?? 'neutral'} dot>{GOAL_LABEL[s.status] ?? s.status.replace(/_/g, ' ')}</StatusBadge>}
        >
          <div className="space-y-3">
            {s.kras.map((k) => (
              <div key={k.id}>
                <div className="mb-1 flex justify-between text-sm">
                  <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{k.code} — {k.name}</span>
                  <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>{fmtPercent(k.weightage)}</span>
                </div>
                <ul className="space-y-0.5 text-sm">
                  {k.kpis.map((p) => (
                    <li key={p.id} className="flex justify-between gap-2" style={{ color: 'var(--text-primary)' }}>
                      <span>{p.code} — {p.name}</span>
                      <span className="shrink-0 tabular-nums" style={{ color: 'var(--text-secondary)' }}>{p.target} {p.unit} · {fmtPercent(p.weightage)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </SectionCard>
      ))}
    </div>
  );
}
