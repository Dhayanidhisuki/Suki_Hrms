/**
 * Template values for an employee letter that come from the employee master
 * rather than the letter screen: address / mobile (Contact Details), Aadhaar
 * (KYC), years of service, and the salary breakdown of the current Salary
 * Details revision — the `person.*` / `salary.*` placeholder sources.
 *
 * The salary figures follow the employee page's CTC tab: Actual Gross +
 * CTC-only components + employer PF/ESI (PF wage from the components attached
 * on Masters > PF Rates, capped by the ceiling / PF restriction), and the
 * annual CTC adds the projected bonus.
 */

import { prisma } from '@/lib/prisma';
import { tryDecryptField } from '@/lib/crypto';

const round2 = (n: number) => Math.round(n * 100) / 100;

// Same snap as the employee page: a ÷12 monthly figure × 12 comes back to the rupee.
function annualOf(monthly: number) {
  const yearly = monthly * 12;
  const rupees = Math.round(yearly);
  return Math.abs(yearly - rupees) <= 0.12 ? rupees : round2(yearly);
}

const money = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

type RevisionComponent = { salaryComponentId: number; amount: unknown; salaryComponent: { code: string; name: string; type: string } };

type PfContext = {
  pfApplicable: boolean;
  esiApplicable: boolean;
  pfRestrictionAmount: number | null;
  pfRate: { employerContributionRate: number; wageCeilingMonthly: number } | null;
  pfRules: Map<number, { calculationType: string; value: number }>;
  esiRate: { employerContributionRate: number } | null;
};

/** Employer PF + ESI for one revision — computeDeductionsShared() on the employee page. */
function employerCost(components: RevisionComponent[], ctx: PfContext) {
  const earnings = components.filter((c) => c.salaryComponent.type === 'earning');
  const actual = earnings.reduce((s, c) => s + Number(c.amount), 0);
  const pfComponentSum = earnings.reduce((s, c) => {
    const rule = ctx.pfRules.get(c.salaryComponentId);
    if (!rule) return s;
    return s + (rule.calculationType === 'inr' ? rule.value : Number(c.amount) * (rule.value / 100));
  }, 0);
  const caps = [ctx.pfRate?.wageCeilingMonthly ?? 0, ctx.pfRestrictionAmount ?? 0].filter((v) => v > 0);
  const pfWage = Math.min(ctx.pfRules.size > 0 ? pfComponentSum : actual, caps.length ? Math.min(...caps) : Number.POSITIVE_INFINITY);
  const pfEmployer = ctx.pfApplicable && ctx.pfRate && pfWage > 0 ? Math.round(pfWage * (ctx.pfRate.employerContributionRate / 100)) : 0;
  const esiEmployer = ctx.esiApplicable && ctx.esiRate && actual > 0 ? round2(actual * (ctx.esiRate.employerContributionRate / 100)) : 0;
  return { actual: round2(actual), pfEmployer, esiEmployer };
}

/**
 * Which named salary row an earning belongs to, by its code or its name; null
 * when none fits (the letter then gives it a row of its own).
 */
export function salaryRowKey(code: string, name: string): 'basic' | 'hra' | 'conveyance' | 'special' | 'other' | null {
  const c = code.toUpperCase();
  if (c === 'BASIC' || /^basic/i.test(name)) return 'basic';
  if (c === 'HRA' || /\bhra\b|house rent/i.test(name)) return 'hra';
  if (c.includes('CONV') || /\bconv/i.test(name)) return 'conveyance';
  if (/^(SPL|SPECIAL)(?![A-Z])/.test(c) || /\bsp(l|ecial)\b/i.test(name)) return 'special';
  if (/other/i.test(name)) return 'other';
  return null;
}

/** Address parts → "No. 17/184, Main Road, Thiruvallur, Tamil Nadu - 602001" (blank parts and stray commas dropped). */
export const oneLineAddress = (parts: (string | null | undefined)[]) =>
  parts
    .flatMap((p) => (p ?? '').split(/[\r\n]+/))
    .map((p) => p.trim().replace(/^,+|,+$/g, '').trim())
    .filter(Boolean)
    .join(', ');

export const formatAadhaar = (v: string | null | undefined) => {
  const digits = v?.replace(/\D/g, '') ?? '';
  return digits.length === 12 ? digits.replace(/(\d{4})(?=\d)/g, '$1 ') : (v ?? '');
};

/** "Health Insurance (Employer) - Cover 3,00,000" → "3,00,000" */
const coverOf = (name: string) => name.match(/cover(?:age)?\s*[-:]?\s*(?:rs\.?\s*)?([\d,]+)/i)?.[1] ?? '';

function wholeYearsBetween(from: Date, to: Date) {
  let years = to.getUTCFullYear() - from.getUTCFullYear();
  if (to.getUTCMonth() < from.getUTCMonth() || (to.getUTCMonth() === from.getUTCMonth() && to.getUTCDate() < from.getUTCDate())) years -= 1;
  return Math.max(0, years);
}

/** Values keyed by placeholder source code; missing data stays out (prints blank). */
/** 30 → "30 days", 90 → "3 months (90 days)"; null → ''. */
export function noticePeriodText(days: number | null | undefined): string {
  if (days == null || days <= 0) return '';
  if (days % 30 === 0) {
    const m = days / 30;
    return `${m} month${m === 1 ? '' : 's'} (${days} days)`;
  }
  return `${days} days`;
}

/** 14 November 2026, read in UTC (dates are stored at midnight UTC). */
export const longDateIn = (d: Date) => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' });

export async function employeeLetterSources(
  employeeId: number,
  opts: { joinDate?: Date; asOf?: Date } = {}
): Promise<Record<string, string>> {
  const [emp, revisions, ctc, pfRate, esiRate] = await Promise.all([
    prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        companyId: true,
        fatherName: true,
        officeEmail: true,
        personalDetails: { select: { gender: true, personalEmail: true } },
        contactDetails: true,
        kyc: { select: { aadhaarNumberEnc: true, panNumberEnc: true } },
        jobInfos: {
          where: { effectiveTo: null },
          take: 1,
          select: {
            pfApplicable: true, esiApplicable: true, bonusApplicable: true, pfRestrictionAmount: true,
            probationPeriodMonths: true, confirmationDate: true, noticePeriodDays: true, officialEmail: true, locationId: true,
            grade: { select: { name: true } }, subDepartment: { select: { name: true } }, unit: { select: { name: true } },
            employeeType: { select: { name: true } },
          },
        },
      },
    }),
    prisma.employeeSalaryRevision.findMany({
      // The revision in force on the letter date — a future-dated revision is not yet the current salary.
      where: { employeeId, effectiveFrom: { lte: opts.asOf ?? new Date() } },
      include: { components: { include: { salaryComponent: { select: { code: true, name: true, type: true } } } } },
      orderBy: { effectiveFrom: 'desc' },
      take: 2,
    }),
    prisma.employeeCtc.findFirst({
      where: { employeeId, effectiveTo: null },
      include: { components: { include: { salaryComponent: { select: { code: true, name: true } } } } },
    }),
    // Same picks as the Salary Details API / payroll.
    prisma.pfRate.findFirst({ where: { isActive: true, effectiveTo: null }, orderBy: { effectiveFrom: 'desc' } }),
    prisma.esiRate.findFirst({ where: { isActive: true, effectiveTo: null } }),
  ]);
  if (!emp) return {};
  const out: Record<string, string> = {};

  const c = emp.contactDetails;
  if (c) {
    // The present address, unless it is marked the same as the permanent one or left empty.
    const usePresent = !c.sameAsPermanent && Boolean(c.presentAddressLine1 || c.presentCity);
    const addr = usePresent
      ? { line1: c.presentAddressLine1, line2: c.presentAddressLine2, city: c.presentCity, state: c.presentState, pin: c.presentPincode }
      : { line1: c.permanentAddressLine1, line2: c.permanentAddressLine2, city: c.permanentCity, state: c.permanentState, pin: c.permanentPincode };
    out['person.addressLine1'] = addr.line1 ?? '';
    out['person.addressLine2'] = addr.line2 ?? '';
    out['person.city'] = addr.city ?? '';
    out['person.state'] = addr.state ?? '';
    out['person.postalCode'] = addr.pin ?? '';
    // No country column — every address in the master is Indian.
    out['person.country'] = addr.line1 || addr.city || addr.state ? 'India' : '';
    out['person.phone'] = (usePresent ? c.presentMobile : null) ?? c.permanentMobile ?? c.presentMobile ?? '';
    out['person.address'] = oneLineAddress([addr.line1, addr.line2, addr.city, [addr.state, addr.pin].filter(Boolean).join(' - ')]);
  }
  out['person.fatherName'] = emp.fatherName ?? '';
  out['person.aadhaar'] = formatAadhaar(tryDecryptField(emp.kyc?.aadhaarNumberEnc));
  out['person.fatherName'] = emp.fatherName ?? '';
  // Pronouns for designs written as "He has resigned …"; unknown gender keeps both.
  const g = (emp.personalDetails?.gender ?? '').trim().toLowerCase();
  const female = g === 'female' || g === 'f';
  const male = g === 'male' || g === 'm';
  out['person.heShe'] = female ? 'She' : male ? 'He' : 'He/She';
  out['person.heSheLower'] = female ? 'she' : male ? 'he' : 'he/she';
  out['person.hisHer'] = female ? 'her' : male ? 'his' : 'his/her';
  out['person.himHer'] = female ? 'her' : male ? 'him' : 'him/her';
  out['person.sonDaughter'] = female ? 'daughter' : male ? 'son' : 'son/daughter';
  out['person.relationPrefix'] = female ? 'D/O' : male ? 'S/O' : 'S/O / D/O';
  out['person.pan'] = (tryDecryptField(emp.kyc?.panNumberEnc) ?? '').toUpperCase();
  // Official email first (job record, then employee), personal email as the fallback.
  out['person.email'] = emp.jobInfos[0]?.officialEmail || emp.officeEmail || emp.personalDetails?.personalEmail || '';

  // Job details from the current job record and the masters it points to. Only
  // set when known, so a value typed on the letter screen is not blanked.
  const jobNow = emp.jobInfos[0];
  const setIf = (key: string, v: string | null | undefined) => { if (v) out[key] = v; };
  if (jobNow) {
    setIf('person.grade', jobNow.grade?.name);
    setIf('person.subDepartment', jobNow.subDepartment?.name);
    setIf('letter.employmentType', jobNow.employeeType?.name);
    const loc = jobNow.locationId ? await prisma.location.findUnique({ where: { id: jobNow.locationId }, select: { name: true } }) : null;
    setIf('letter.workLocation', loc?.name || jobNow.unit?.name);
    if (jobNow.probationPeriodMonths != null) {
      setIf('letter.probation', jobNow.probationPeriodMonths === 0 ? 'No probation' : `${jobNow.probationPeriodMonths} month${jobNow.probationPeriodMonths === 1 ? '' : 's'}`);
    }
    setIf('person.noticePeriod', noticePeriodText(jobNow.noticePeriodDays));
    setIf('person.confirmationDate', jobNow.confirmationDate ? longDateIn(jobNow.confirmationDate) : '');
  }
  if (opts.joinDate) out['person.completedYears'] = String(wholeYearsBetween(opts.joinDate, opts.asOf ?? new Date()));

  const [current, previous] = revisions;
  if (!current) return out;

  const job = emp.jobInfos[0];
  const restriction = job?.pfRestrictionAmount != null && Number(job.pfRestrictionAmount) > 0 ? Number(job.pfRestrictionAmount) : null;
  const pfRules = pfRate
    ? new Map(
        (await prisma.pfRateComponent.findMany({ where: { pfRateId: pfRate.id }, select: { salaryComponentId: true, calculationType: true, value: true } })).map(
          (r) => [r.salaryComponentId, { calculationType: r.calculationType, value: Number(r.value) }] as const
        )
      )
    : new Map<number, { calculationType: string; value: number }>();
  const ctx: PfContext = {
    pfApplicable: job?.pfApplicable ?? true,
    esiApplicable: job?.esiApplicable ?? false,
    pfRestrictionAmount: restriction,
    pfRate: pfRate ? { employerContributionRate: Number(pfRate.employerContributionRate), wageCeilingMonthly: Number(pfRate.wageCeilingMonthly) } : null,
    pfRules,
    esiRate: esiRate ? { employerContributionRate: Number(esiRate.employerContributionRate) } : null,
  };
  const bonusRate = job?.bonusApplicable
    ? await prisma.bonusRate.findFirst({ where: { companyId: emp.companyId, isActive: true, effectiveTo: null } })
    : null;
  const ctcOnly = (ctc?.components ?? []).map((r) => ({ code: r.salaryComponent.code, name: r.salaryComponent.name, amount: Number(r.amount) }));
  const ctcOnlyTotal = ctcOnly.reduce((s, r) => s + r.amount, 0);

  const annualCtcOf = (components: RevisionComponent[]) => {
    const cost = employerCost(components, ctx);
    const monthly = round2(cost.actual + ctcOnlyTotal + cost.pfEmployer + cost.esiEmployer);
    const basic = Number(components.find((r) => r.salaryComponent.code === 'BASIC')?.amount ?? 0);
    const bonus = bonusRate ? round2(basic * 12 * (Number(bonusRate.ratePercent) / 100)) : 0;
    return { monthly, annual: round2(annualOf(monthly) + bonus), pfEmployer: cost.pfEmployer, esiEmployer: cost.esiEmployer, bonus };
  };

  const now = annualCtcOf(current.components);
  // Each earning lands in exactly one row: a named row when its code or name
  // says which ("CONVEYANCE" / "Conv.Allow", "SPL_ALLOW" / "Spl.Allowance"),
  // otherwise a row of its own — so the rows always add up to the Total CTC.
  const buckets: Record<string, number> = { basic: 0, hra: 0, conveyance: 0, special: 0, other: 0 };
  const extraEarnings: string[][] = [];
  for (const r of current.components) {
    if (r.salaryComponent.type !== 'earning') continue;
    const amount = Number(r.amount);
    const key = salaryRowKey(r.salaryComponent.code, r.salaryComponent.name);
    if (key) buckets[key] += amount;
    else if (amount) extraEarnings.push([r.salaryComponent.name, money(round2(amount)), money(annualOf(amount))]);
  }
  const health = ctcOnly.filter((r) => /health|medical/i.test(`${r.code} ${r.name}`));
  const term = ctcOnly.filter((r) => !health.includes(r) && /term/i.test(`${r.code} ${r.name}`));
  const extraCosts: string[][] = ctcOnly
    .filter((r) => !health.includes(r) && !term.includes(r) && r.amount)
    .map((r) => [r.name, money(round2(r.amount)), money(annualOf(r.amount))]);
  if (now.esiEmployer) extraCosts.push(['ESI (employer contribution)', money(now.esiEmployer), money(annualOf(now.esiEmployer))]);
  if (now.bonus > 0) extraCosts.push(['Bonus', '-', money(now.bonus)]);

  const pair = (key: string, monthly: number) => {
    out[`salary.${key}Monthly`] = monthly ? money(round2(monthly)) : '-';
    out[`salary.${key}Yearly`] = monthly ? money(annualOf(monthly)) : '-';
  };
  out['salary.currency'] = 'Rs. ';
  for (const [key, monthly] of Object.entries(buckets)) pair(key, monthly);
  out['salary.extraEarningRows'] = JSON.stringify(extraEarnings);
  out['salary.extraCostRows'] = JSON.stringify(extraCosts);
  pair('employerPf', now.pfEmployer);
  pair('healthInsurance', health.reduce((s, r) => s + r.amount, 0));
  pair('termInsurance', term.reduce((s, r) => s + r.amount, 0));
  out['salary.healthInsuranceCover'] = health.map((r) => coverOf(r.name)).find(Boolean) ?? '';
  out['salary.termInsuranceCover'] = term.map((r) => coverOf(r.name)).find(Boolean) ?? '';
  out['salary.monthlyCtc'] = money(now.monthly);
  out['salary.annualCtc'] = money(now.annual);
  // Today's CTC-only components on both sides, so the increase is the Salary Details change.
  // A previous revision with no earnings left (its components deleted) has nothing to compare.
  if (previous?.components.some((r) => r.salaryComponent.type === 'earning')) {
    out['salary.annualIncrease'] = money(round2(now.annual - annualCtcOf(previous.components).annual));
  }
  return out;
}
