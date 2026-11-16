import { readFile } from 'fs/promises';
import path from 'path';
import { prisma } from '@/lib/prisma';
import { amountInWordsInr } from '@/lib/fnf/amount-in-words';
import { calendarDaysInMonth } from '@/lib/fnf/rules';
import { formatServicePeriod, parseFreezeJson } from '@/lib/fnf/presentation';
import { fnfInclude } from '@/lib/fnf/include';
import { loadCompanyProfile } from '@/lib/company-profile';
import { PUBLISHED_RUN_STATUSES } from '@/lib/payslipReport';
import { getDocBrand } from '@/lib/doc-templates/branding';

/** The company's document logo as a data: URL for the on-screen statement, '' when it has none. */
async function brandLogoDataUrl(companyId: number): Promise<string> {
  const brand = await getDocBrand(companyId).catch(() => null);
  if (!brand?.logo) return '';
  return `data:image/${brand.logo.type === 'jpg' ? 'jpeg' : 'png'};base64,${Buffer.from(brand.logo.bytes).toString('base64')}`;
}

export const KUN_LOGO_PUBLIC = '/branding/kun-logo.png';

export type KunAmtRow = {
  label: string;
  actual: number | null;
  earned: number | null;
  remark?: string;
};

export type KunFnfStatement = {
  /** Set by the loader — picks the company's uploaded statement template. */
  companyId?: number;
  companyName: string;
  companyAddress: string;
  logoSrc: string;
  title: string;
  employeeName: string;
  employeeCode: string;
  designation: string;
  department: string;
  fnfDate: string;
  resignationDate: string;
  joinDate: string;
  leavingDate: string;
  salaryMonth: string;
  totalDays: number;
  paidDays: number;
  earnings: KunAmtRow[];
  earningTotalActual: number;
  earningTotalEarned: number;
  deductions: KunAmtRow[];
  deductionTotalActual: number;
  deductionTotalEarned: number;
  netSalaryActual: number;
  netSalaryEarned: number;
  salaryStatus: string;
  leaveDays: number;
  leaveAmount: number;
  gratuityPeriod: string;
  gratuityAmount: number;
  gratuityRemark: string;
  incentiveActual: number | null;
  incentiveEarned: number;
  incentiveRemark: string;
  bonusPeriod: string;
  bonusAmount: number;
  otherTotal: number;
  netPayable: number;
  netStatus: string;
  amountInWords: string;
  /** Sign-off block: who did each settlement step, "Name (dd-mm-yyyy)"; blank when the step hasn't happened. */
  preparedBy?: string;
  verifiedBy?: string;
  /** Manager / HOD approval. */
  approval1?: string;
  /** HR approval. */
  approval2?: string;
};

/** "Name (dd-mm-yyyy)" for each settlement step's user — the linked employee's name, else the login email. */
async function signOffs(s: {
  calculatedByUserId: number | null; calculatedAt: Date | null;
  submittedByUserId: number | null; submittedAt: Date | null;
  financeVerifiedByUserId: number | null; financeVerifiedAt: Date | null;
  managerApprovedByUserId: number | null; managerApprovedAt: Date | null;
  approvedByUserId: number | null; approvedAt: Date | null;
}): Promise<Pick<KunFnfStatement, 'preparedBy' | 'verifiedBy' | 'approval1' | 'approval2'>> {
  const ids = [s.calculatedByUserId, s.submittedByUserId, s.financeVerifiedByUserId, s.managerApprovedByUserId, s.approvedByUserId].filter((v): v is number => v != null);
  const users = ids.length
    ? await prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } })
    : [];
  const name = new Map(users.map((u) => [u.id, u.employee ? `${u.employee.firstName} ${u.employee.lastName ?? ''}`.trim() : u.email]));
  const who = (id: number | null, at: Date | null) => {
    const n = id != null ? name.get(id) : undefined;
    if (!n) return '';
    if (!at) return n;
    const d = at.toISOString().slice(0, 10).split('-').reverse().join('-');
    return `${n} (${d})`;
  };
  return {
    preparedBy: s.calculatedByUserId != null ? who(s.calculatedByUserId, s.calculatedAt) : who(s.submittedByUserId, s.submittedAt),
    verifiedBy: who(s.financeVerifiedByUserId, s.financeVerifiedAt),
    approval1: who(s.managerApprovedByUserId, s.managerApprovedAt),
    approval2: who(s.approvedByUserId, s.approvedAt),
  };
}

const EARNING_ORDER = [
  'Basic Salary',
  'HRA',
  'LTA',
  'Medical Allowances',
  'Education allowances',
  'Add. HRA',
];

export function earningTemplateLabel(code: string, name: string): string {
  const k = `${code} ${name}`.toUpperCase();
  if (/ADD(ITIONAL)?[.\s_-]*HRA|\bAHRA\b/.test(k)) return 'Add. HRA';
  if (/\bBASIC\b/.test(k)) return 'Basic Salary';
  if (/\bHRA\b/.test(k)) return 'HRA';
  if (/\bLTA\b|LEAVE\s*TRAVEL/.test(k)) return 'LTA';
  if (/MEDICAL/.test(k) && !/INSUR/.test(k)) return 'Medical Allowances';
  if (/EDU/.test(k)) return 'Education allowances';
  return name.trim() || code;
}

export function fyBounds(d: Date): { start: number; end: number } {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const start = m >= 4 ? y : y - 1;
  return { start, end: start + 1 };
}

export function formatKunDate(d: Date | string | null | undefined): string {
  if (!d) return '';
  const dt = typeof d === 'string' ? new Date(d) : d;
  if (Number.isNaN(dt.getTime())) return '';
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}-${mm}-${dt.getUTCFullYear()}`;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatKunMonth(year: number, month: number): string {
  return `${MONTH_SHORT[month - 1] ?? month}-${year}`;
}

function sum(rows: KunAmtRow[], key: 'actual' | 'earned'): number {
  return rows.reduce((s, r) => s + Number(r[key] ?? 0), 0);
}

export function logoFilePath(): string {
  return path.join(process.cwd(), 'public/branding/kun-logo.png');
}

export async function readKunLogoBytes(): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await readFile(logoFilePath()));
  } catch {
    return null;
  }
}

export async function loadKunFnfStatement(settlementId: number): Promise<KunFnfStatement | null> {
  const s = await prisma.fnFSettlement.findUnique({
    where: { id: settlementId },
    include: fnfInclude,
  });
  if (!s) return null;

  const freezeRaw = s.snapshotJson ? (JSON.parse(s.snapshotJson) as Record<string, unknown>) : {};
  const freeze = parseFreezeJson(s.snapshotJson);
  const job = s.employee.jobInfos[0];
  const lwd = s.lastWorkingDay;
  const fy = fyBounds(lwd);
  const last = freeze?.lastPayroll;
  // The raw snapshot and the parsed freeze describe components slightly
  // differently — only one of them carries `type`. Declaring it optional here
  // says what the reader below already assumes: a component with no type is an
  // earning. Without this the `.type` read was a type error and, on the arm
  // that lacks it, silently undefined.
  const freezeComponents: Array<{ code: string; name: string; amount: number; type?: string }> = (
    (freezeRaw.salaryAsOfLwd as { components?: { code: string; name: string; amount: number; type?: string }[] } | undefined)
      ?.components ?? freeze?.salaryAsOfLwd.components ?? []
  );
  const salaryYear = last?.year ?? lwd.getUTCFullYear();
  const salaryMonth = last?.month ?? lwd.getUTCMonth() + 1;
  const totalDays = calendarDaysInMonth(salaryYear, salaryMonth);

  const payrollLine = last
    ? await prisma.payrollLine.findFirst({
        where: {
          employeeId: s.employeeId,
          // Only an approved / locked run's figures — never a draft calculation.
          payrollRun: { companyId: s.companyId, year: last.year, month: last.month, status: { in: PUBLISHED_RUN_STATUSES } },
        },
        include: { components: { include: { salaryComponent: true } } },
      })
    : null;

  const monthly = new Map<string, { label: string; actual: number }>();
  for (const c of freezeComponents) {
    if (String(c.type ?? 'earning').toLowerCase() === 'deduction') continue;
    const label = earningTemplateLabel(c.code, c.name);
    monthly.set(label, { label, actual: (monthly.get(label)?.actual ?? 0) + Number(c.amount) });
  }

  const earnedByLabel = new Map<string, number>();
  for (const c of payrollLine?.components ?? []) {
    const sc = c.salaryComponent;
    if (sc.type !== 'earning') continue;
    const label = earningTemplateLabel(sc.code, sc.name);
    earnedByLabel.set(label, (earnedByLabel.get(label) ?? 0) + Number(c.amount));
  }

  const salaryPaid = Number(s.unpaidSalary ?? 0) === 0 && Boolean(last);
  const paidDays = payrollLine ? Number(payrollLine.payableDays) : salaryPaid ? totalDays : Number(s.payableDays ?? 0);

  const earningLabels = [
    ...EARNING_ORDER.filter((l) => monthly.has(l) || earnedByLabel.has(l)),
    ...[...monthly.keys()].filter((l) => !EARNING_ORDER.includes(l)),
  ];
  const earnings: KunAmtRow[] = earningLabels.map((label) => ({
    label,
    actual: monthly.get(label)?.actual ?? null,
    earned: earnedByLabel.has(label)
      ? earnedByLabel.get(label)!
      : salaryPaid
        ? monthly.get(label)?.actual ?? null
        : monthly.get(label) && totalDays > 0
          ? Number(((monthly.get(label)!.actual / totalDays) * paidDays).toFixed(2))
          : null,
  }));

  // Deductions from the payroll line, built the way the payslip builds them, so
  // they add up to that month's net pay: PF, ESI, PT and TDS are their own
  // fields; everything else (health insurance, LWF, LIC, LOM, canteen, other
  // components) sits inside otherDeductionsTotal and is itemised from it.
  const canteen = (payrollLine?.components ?? [])
    .filter((c) => /CANTEEN/.test(`${c.salaryComponent.code} ${c.salaryComponent.name}`.toUpperCase()))
    .reduce((sumV, c) => sumV + Number(c.amount), 0);
  const noticeDeduction = Number(s.noticePay) < 0 ? Math.abs(Number(s.noticePay)) : 0;
  const epf = Number(payrollLine?.pfEmployee ?? 0);
  const esi = Number(payrollLine?.esiEmployee ?? 0);
  const pt = Number(payrollLine?.professionalTax ?? 0);
  const tds = Number(payrollLine?.tds ?? 0);
  const medicalIns = Number(payrollLine?.healthInsurance ?? 0);
  const lwf = Number(payrollLine?.lwfAmount ?? 0);
  const lic = Number(payrollLine?.licAmount ?? 0);
  const lom = Number(payrollLine?.lomAmount ?? 0);
  const othersDed = Math.max(0, Number(payrollLine?.otherDeductionsTotal ?? 0) - medicalIns - lwf - lic - lom - canteen);

  const dash0 = (n: number): number | null => (n ? Math.round(n * 100) / 100 : null);
  const row = (label: string, n: number, actual = true): KunAmtRow => ({ label, actual: actual ? dash0(n) : null, earned: dash0(n) });
  const deductions: KunAmtRow[] = [
    row('EPF', epf),
    ...(esi ? [row('ESI', esi)] : []),
    row('Professional Tax', pt),
    ...(tds ? [row('TDS', tds)] : []),
    row('Medical Insurance', medicalIns, false),
    ...(lwf ? [row('Labour Welfare Fund', lwf)] : []),
    ...(lic ? [row('LIC', lic)] : []),
    ...(lom ? [row('LOM (Loss of Minutes)', lom, false)] : []),
    row('Canteen Deduction', canteen),
    row('Notice pay', noticeDeduction),
    row('Others', othersDed),
  ];

  const earningTotalActual = sum(earnings, 'actual');
  const earningTotalEarned = sum(earnings, 'earned');
  const deductionTotalActual = sum(deductions, 'actual');
  const deductionTotalEarned = sum(deductions, 'earned');
  const netSalaryEarned = payrollLine
    ? Number(payrollLine.netSalary)
    : earningTotalEarned - deductionTotalEarned;
  const netSalaryActual = earningTotalActual - deductionTotalActual;

  const leaveDays = Number(s.leaveEncashmentDays ?? 0);
  const leaveAmount = Number(s.leaveEncashment ?? 0);
  const gratuityAmount = Number(s.gratuity ?? freezeRaw.gratuity ?? 0);
  const gratuityPaidOutside = Boolean(freezeRaw.gratuityPaidOutside);
  const incentivePaidOutside = freezeRaw.incentivePaidOutside !== false;
  const incentiveEarned =
    Number(s.incentiveAmount) || Number(payrollLine?.performanceIncentive ?? freezeRaw.incentive ?? 0);
  const bonusAmount = Number(s.bonusProportion ?? freezeRaw.bonus ?? 0);
  const otherTotal = leaveAmount + gratuityAmount + incentiveEarned + bonusAmount;
  const netPayable = Number(s.netPayable ?? 0);

  // Company identity comes from the Company record. This used to regex-sniff
  // `description` for "chennai|plot|estate" to guess at an address, fall back
  // to a hard-coded KUN constant, and override the company name outright for
  // anything matching /KUN/ — so a second company printed KUN's letterhead.
  const profile = await loadCompanyProfile(s.companyId);

  return {
    companyName: profile?.name ?? s.company.name,
    companyAddress: profile?.address ?? '',
    // The company's own logo (Document Branding, else mail / company logo) inline,
    // so the on-screen statement shows it without another request; '' = none.
    logoSrc: await brandLogoDataUrl(s.companyId),
    companyId: s.companyId,
    title: `Full & Final Settlement_${fy.start}-${fy.end}`,
    employeeName: `${s.employee.firstName} ${s.employee.lastName}`.trim().toUpperCase(),
    employeeCode: s.employee.oldEmployeeCode?.trim() || s.employee.employeeCode,
    designation: job?.designation?.name ?? '',
    department: job?.department?.name ?? '',
    fnfDate: formatKunDate(s.settlementDate ?? s.updatedAt),
    resignationDate: formatKunDate(s.exitInterview.resignationDate ?? s.exitInterview.exitDate),
    joinDate: formatKunDate(job?.joinDate),
    leavingDate: formatKunDate(lwd),
    salaryMonth: formatKunMonth(salaryYear, salaryMonth),
    totalDays,
    paidDays,
    earnings,
    earningTotalActual,
    earningTotalEarned,
    deductions,
    deductionTotalActual,
    deductionTotalEarned,
    netSalaryActual: salaryPaid ? 0 : netSalaryActual,
    netSalaryEarned,
    salaryStatus: salaryPaid ? 'SALARY PAID' : '',
    leaveDays,
    leaveAmount,
    gratuityPeriod: formatServicePeriod(job?.joinDate, lwd),
    gratuityAmount,
    gratuityRemark: gratuityPaidOutside ? 'PAID SEPARATELY' : gratuityAmount > 0 ? 'ELIGIBLE' : '',
    incentiveActual: dash0(Number(payrollLine?.performanceIncentive ?? 0)),
    incentiveEarned,
    incentiveRemark: incentivePaidOutside && incentiveEarned > 0 ? 'PMS PAID' : '',
    bonusPeriod: `FY: ${fy.start} - ${fy.end}`,
    bonusAmount,
    otherTotal,
    netPayable,
    netStatus: netPayable === 0 ? '' : s.paymentDate || /^(paid|settled|closed)$/i.test(s.status) ? 'PAID' : 'YET TO BE PAID',
    amountInWords: amountInWordsInr(netPayable),
    ...(await signOffs(s)),
  };
}
