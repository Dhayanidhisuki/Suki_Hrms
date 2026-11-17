/**
 * Values for the recruitment letter templates (offer, appointment order,
 * internship acceptance / completion) — the `person.*`, `offer.*` and `intern.*`
 * placeholder sources a candidate letter can use, keyed by source code.
 *
 *   - name with title, address and his/her from the candidate;
 *   - the offer's salary breakup: the offered CTC split by Masters > Gross Split
 *     Rules, with employer PF from Masters > PF Rates taken out of it first
 *     (the CTC tab's own sum, worked backwards from the CTC);
 *   - roles & responsibilities from the Job Description master of the
 *     candidate's designation;
 *   - the internship's college, course and training dates.
 *
 * Missing data leaves a value blank (the letter prints nothing there) rather
 * than guessing.
 */

import { prisma } from '@/lib/prisma';

const money = (n: number) => Math.round(n).toLocaleString('en-IN');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${suffix}`;
}

/** "15th November 2026" — dates are calendar dates stored at UTC midnight. */
export function longDate(d: Date): string {
  return `${ordinal(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const numericDate = (d: Date, sep: '/' | '-') => `${pad(d.getUTCDate())}${sep}${pad(d.getUTCMonth() + 1)}${sep}${d.getUTCFullYear()}`;

const PROBATION_WORDS: Record<number, string> = {
  1: 'One Month', 2: 'Two Months', 3: 'Three Months', 4: 'Four Months', 5: 'Five Months', 6: 'Six Months',
  7: 'Seven Months', 8: 'Eight Months', 9: 'Nine Months', 10: 'Ten Months', 11: 'Eleven Months', 12: 'Twelve Months',
};
export const probationWords = (months: number | null | undefined) =>
  months == null ? '' : months === 0 ? 'Nil' : (PROBATION_WORDS[months] ?? `${months} Months`);

/** "Mr" / "mr." / gender → "Mr." / "Ms." (blank when neither is known). */
export function honorific(title: string | null | undefined, gender: string | null | undefined): string {
  const t = (title ?? '').trim().replace(/\.$/, '').toLowerCase();
  if (t === 'mr') return 'Mr.';
  if (t === 'ms' || t === 'miss' || t === 'mrs') return t === 'mrs' ? 'Mrs.' : 'Ms.';
  if (t === 'dr') return 'Dr.';
  const g = (gender ?? '').trim().toLowerCase();
  if (g === 'male' || g === 'm') return 'Mr.';
  if (g === 'female' || g === 'f') return 'Ms.';
  return '';
}

/** A free-text address as two letter lines: its own line breaks, else split at the comma nearest the middle. */
export function addressLines(address: string | null | undefined): [string, string] {
  const text = (address ?? '').trim();
  if (!text) return ['', ''];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length >= 2) return [lines[0], lines.slice(1).join(', ')];
  const commas = [...text.matchAll(/,/g)].map((m) => m.index!);
  if (!commas.length) return [text, ''];
  const cut = commas.reduce((best, i) => (Math.abs(i - text.length / 2) < Math.abs(best - text.length / 2) ? i : best));
  return [text.slice(0, cut + 1).trim(), text.slice(cut + 1).trim()];
}

/** "Loyola College, Chennai" → ["Loyola College,", "Chennai."] */
export function collegeLines(college: string | null | undefined): [string, string] {
  const text = (college ?? '').trim();
  if (!text) return ['', ''];
  const at = text.lastIndexOf(',');
  if (at < 0) return [text, ''];
  const place = text.slice(at + 1).trim();
  return [`${text.slice(0, at).trim()},`, place ? `${place.replace(/\.$/, '')}.` : ''];
}

/**
 * Roles & responsibilities as up to `max` printed lines: one bullet per item of
 * the Job Description (its lines, or its sentences), long items wrapped onto the
 * next line without a bullet. More than fits ends with "…".
 */
export function roleLines(description: string | null | undefined, max = 10, width = 105): string[] {
  const plain = (description ?? '')
    .replace(/<\/(p|li|div|h\d)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
  const BULLET = /^\s*(?:[-*•○●▪◦]|\d+[.)])\s*/;
  const rows = plain.split(/\r?\n/).filter((l) => l.trim());
  // A JD written with headings ("Role summary", "Key responsibilities") and
  // bullets: the bullets are the roles; headings and summary prose are not.
  // With a "Key responsibilities" / "Duties" heading, only the bullets under it
  // (not "Skills and qualifications" further down).
  const head = rows.findIndex((l) => !BULLET.test(l) && /responsibilit|duties|key result/i.test(l));
  const under: string[] = [];
  if (head >= 0) for (const l of rows.slice(head + 1)) { if (!BULLET.test(l)) break; under.push(l); }
  const bulleted = under.length ? under : rows.filter((l) => BULLET.test(l));
  let items = (bulleted.length ? bulleted : rows).map((l) => l.replace(BULLET, '').trim()).filter(Boolean);
  if (items.length === 1) items = items[0].split(/(?<=\.)\s+(?=[A-Z])/).map((s) => s.trim()).filter(Boolean);
  const out: string[] = [];
  for (const item of items) {
    const words = item.split(/\s+/);
    let line = '';
    let first = true;
    const flush = () => {
      out.push(`${first ? '○ ' : '   '}${line}`);
      first = false;
      line = '';
    };
    for (const w of words) {
      if (line && line.length + 1 + w.length > width) flush();
      line = line ? `${line} ${w}` : w;
    }
    if (line) flush();
  }
  if (out.length > max) {
    const kept = out.slice(0, max);
    kept[max - 1] = `${kept[max - 1].replace(/[.,;:]?\s*$/, '')} …`;
    return kept;
  }
  return out;
}

type SplitRule = { name: string; percent: number; salaryComponentId: number };
type PfSetup = { rate: number; ceiling: number; rules: Map<number, { calculationType: string; value: number }> } | null;

/**
 * Monthly components of `monthlyCtc` = gross (split by the rules) + employer PF.
 * Employer PF depends on the gross, so the gross is found by iterating
 * gross = CTC − PF(gross); it settles in a few steps.
 */
export function salaryBreakup(annualCtc: number, rules: SplitRule[], pf: PfSetup) {
  const monthlyCtc = annualCtc / 12;
  const pfOf = (gross: number) => {
    if (!pf || pf.rate <= 0) return 0;
    const parts = rules.map((r) => ({ id: r.salaryComponentId, amount: (gross * r.percent) / 100 }));
    const base = pf.rules.size
      ? parts.reduce((s, p) => {
          const rule = pf.rules.get(p.id);
          return rule ? s + (rule.calculationType === 'inr' ? rule.value : (p.amount * rule.value) / 100) : s;
        }, 0)
      : gross;
    const wage = pf.ceiling > 0 ? Math.min(base, pf.ceiling) : base;
    return Math.round((wage * pf.rate) / 100);
  };
  let gross = monthlyCtc;
  for (let i = 0; i < 25; i++) {
    const next = monthlyCtc - pfOf(gross);
    if (Math.abs(next - gross) < 0.01) break;
    gross = next;
  }
  const employerPf = Math.max(0, Math.round(monthlyCtc - gross));
  const percentTotal = rules.reduce((s, r) => s + r.percent, 0);

  // Yearly figures add up to the offered CTC exactly; monthly figures to the monthly CTC.
  const yearlyGross = annualCtc - employerPf * 12;
  const rows: { name: string; yearly: number; monthly: number }[] =
    rules.length && percentTotal > 0
      ? rules.map((r) => ({ name: r.name, yearly: Math.round((yearlyGross * r.percent) / percentTotal), monthly: 0 }))
      : [{ name: 'Gross Salary', yearly: Math.round(yearlyGross), monthly: 0 }];
  const fixLast = (key: 'yearly' | 'monthly', target: number, list: typeof rows) => {
    const diff = target - list.reduce((s, r) => s + r[key], 0);
    const biggest = list.reduce((a, b) => (b[key] > a[key] ? b : a));
    biggest[key] += diff;
  };
  fixLast('yearly', Math.round(yearlyGross), rows);
  for (const r of rows) r.monthly = Math.round(r.yearly / 12);
  fixLast('monthly', Math.round(yearlyGross / 12), rows);
  if (employerPf > 0) rows.push({ name: 'PF (Employer Contribution)', yearly: employerPf * 12, monthly: employerPf });

  const totalMonthly = rows.reduce((s, r) => s + r.monthly, 0);
  const totalYearly = rows.reduce((s, r) => s + r.yearly, 0);
  return { rows, totalMonthly, totalYearly, monthlyGross: Math.round(yearlyGross / 12) };
}

async function loadSalarySetup(companyId: number) {
  const [rules, pfRate] = await Promise.all([
    prisma.grossSplitRule.findMany({
      where: { companyId, isActive: true, percentOfGross: { gt: 0 } },
      include: { salaryComponent: { select: { name: true } } },
      orderBy: { percentOfGross: 'desc' },
    }),
    prisma.pfRate.findFirst({ where: { isActive: true, effectiveTo: null }, orderBy: { effectiveFrom: 'desc' } }),
  ]);
  const pfRules = pfRate
    ? new Map(
        (await prisma.pfRateComponent.findMany({ where: { pfRateId: pfRate.id }, select: { salaryComponentId: true, calculationType: true, value: true } })).map(
          (r) => [r.salaryComponentId, { calculationType: r.calculationType, value: Number(r.value) }] as const,
        ),
      )
    : new Map();
  return {
    rules: rules.map((r) => ({ name: r.salaryComponent.name, percent: Number(r.percentOfGross), salaryComponentId: r.salaryComponentId })),
    pf: pfRate ? { rate: Number(pfRate.employerContributionRate), ceiling: Number(pfRate.wageCeilingMonthly), rules: pfRules } : null,
  };
}

export interface CandidateLetterInput {
  companyId: number;
  candidateId: number;
  joinDate?: Date | null;
  offer?: {
    annualCtc: number | null;
    reportingManager?: string | null;
    probationMonths?: number | null;
  };
  internship?: {
    college: string | null;
    regNo: string | null;
    course: string | null;
    trainingStart: Date;
    trainingEnd: Date;
  };
}

export async function candidateLetterSources(input: CandidateLetterInput): Promise<Record<string, string>> {
  const cand = await prisma.candidate.findFirst({
    where: { id: input.candidateId },
    select: {
      title: true, firstName: true, lastName: true, designationId: true, departmentId: true,
      designation: { select: { name: true } },
      detail: { select: { gender: true, communicationAddress: true, permanentAddress: true } },
      joiningForm: { select: { communicationAddress: true, permanentAddress: true } },
    },
  });
  if (!cand) return {};
  const out: Record<string, string> = {};
  const name = `${cand.firstName} ${cand.lastName}`.trim();
  const title = honorific(cand.title, cand.detail?.gender);
  out['person.titledName'] = [title, name].filter(Boolean).join(' ');
  out['person.titledNameUpper'] = [title, name.toUpperCase()].filter(Boolean).join(' ');
  const g = (cand.detail?.gender ?? '').toLowerCase();
  out['person.hisHer'] = g.startsWith('f') ? 'her' : g.startsWith('m') ? 'his' : title === 'Ms.' || title === 'Mrs.' ? 'her' : title === 'Mr.' ? 'his' : 'their';
  // Same order as buildLetterFields: the joining form first, then the candidate details.
  const jf = cand.joiningForm;
  const [a1, a2] = addressLines(jf?.communicationAddress || cand.detail?.communicationAddress || jf?.permanentAddress || cand.detail?.permanentAddress);
  out['person.addressLine1'] = a1;
  out['person.addressLine2'] = a2;

  if (input.joinDate) {
    out['person.joinDateNumeric'] = numericDate(input.joinDate, '/');
    out['offer.joinBySentence'] = `You are requested to join us on or before ${longDate(input.joinDate)}.`;
  } else {
    out['offer.joinBySentence'] = 'You are requested to join us on the date we confirm with you.';
  }

  if (input.offer) {
    const designation = cand.designation?.name ?? '';
    out['offer.rolesTitle'] = designation ? `${designation} – Roles & Responsibilities` : 'Your Roles & Responsibilities';
    // Only an Active, not-deleted JD — a draft or archived one (often test text)
    // must not print in an offer. Same pick as the JD attached to recruitment
    // mails (jd-attachment.ts): the candidate's own department first.
    const jds = cand.designationId
      ? await prisma.jobDescription.findMany({
          where: { designationId: cand.designationId, status: 'Active', deletedAt: null },
          orderBy: { id: 'desc' },
          select: { description: true, departmentId: true },
        })
      : [];
    const jd = jds.find((j) => j.departmentId === cand.departmentId) ?? jds[0] ?? null;
    const roles = roleLines(jd?.description);
    const lines = roles.length ? roles : ['○ As assigned by your reporting manager, in line with the role and the company\'s policies.'];
    for (let i = 0; i < 10; i++) out[`offer.role${i + 1}`] = lines[i] ?? '';

    out['offer.reportingToText'] = input.offer.reportingManager ? `to ${input.offer.reportingManager}.` : 'to the manager named at joining.';
    out['offer.probationWords'] = probationWords(input.offer.probationMonths ?? 6);

    const ctc = input.offer.annualCtc;
    // The applicant's negotiated draft (recruitment auto openings, 2026-11-14): print its own
    // components when the offer is at the draft's CTC, not a fresh master split.
    const draft = await prisma.candidateSalaryDraft.findUnique({
      where: { candidateId: input.candidateId },
      include: { components: { include: { salaryComponent: { select: { name: true } } } } },
    });
    if (ctc && draft && draft.components.length && Math.round(Number(draft.annualCtc)) === Math.round(ctc)) {
      const rows: [string, number][] = draft.components.map((c) => [c.salaryComponent.name, Number(c.amount)]);
      if (Number(draft.employerPf) > 0) rows.push(['PF (Employer Contribution)', Number(draft.employerPf)]);
      if (Number(draft.employerEsi) > 0) rows.push(['ESI (Employer Contribution)', Number(draft.employerEsi)]);
      out['offer.salaryTable'] = JSON.stringify(rows.map(([name, monthly]) => [name, money(monthly), money(monthly * 12)]));
      out['offer.monthlyCtc'] = money(Number(draft.monthlyCtc));
      out['offer.annualCtc'] = money(Number(draft.annualCtc));
      out['offer.monthlyGrossPlain'] = String(Math.round(Number(draft.monthlyGross)));
      out['offer.annualCtcPlain'] = String(Math.round(ctc));
    } else if (ctc && ctc > 0) {
      const setup = await loadSalarySetup(input.companyId);
      const b = salaryBreakup(ctc, setup.rules, setup.pf);
      out['offer.salaryTable'] = JSON.stringify(b.rows.map((r) => [r.name, money(r.monthly), money(r.yearly)]));
      out['offer.monthlyCtc'] = money(b.totalMonthly);
      out['offer.annualCtc'] = money(b.totalYearly);
      out['offer.monthlyGrossPlain'] = String(b.monthlyGross);
      out['offer.annualCtcPlain'] = String(Math.round(ctc));
    } else {
      out['offer.salaryTable'] = '[]';
    }
  }

  if (input.internship) {
    const it = input.internship;
    out['intern.college'] = it.college ?? '';
    const [c1, c2] = collegeLines(it.college);
    out['intern.collegeLine1'] = c1;
    out['intern.collegeLine2'] = c2;
    out['intern.regNoText'] = it.regNo ? `, Reg No. ${it.regNo}` : '';
    out['intern.course'] = it.course ?? '';
    out['intern.startLong'] = longDate(it.trainingStart);
    out['intern.endLong'] = longDate(it.trainingEnd);
    out['intern.startNumeric'] = numericDate(it.trainingStart, '-');
    out['intern.endNumeric'] = numericDate(it.trainingEnd, '-');
  }
  return out;
}
