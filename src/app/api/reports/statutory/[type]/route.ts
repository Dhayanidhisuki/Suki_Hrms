/**
 * GET /api/reports/statutory/[type]?runId= | ?year=&month= | &format=csv
 *
 * One statutory register for PF / ESI / LWF / TDS — the amounts already live
 * on PayrollLine (pfEmployee/pfEmployer, esiEmployee/esiEmployer, lwfAmount,
 * tds), so this aggregates a payroll run's lines per employee rather than
 * recomputing. Read-only; powers both Payroll > Statutory and the matching
 * Reports > Statutory leaves. Lines still on HOLD are listed (greyed in the
 * UI) but excluded from the totals so the register reconciles to the run.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { prisma } from '@/lib/prisma';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { decryptField } from '@/lib/crypto';
import { arrangeIndexes, arrangeTable, screenTablesFrom } from '@/lib/reportExportOrder';

const TYPE_FIELDS: Record<string, { label: string; employee: string; employer: string | null }> = {
  pf:  { label: 'PF',  employee: 'pfEmployee',  employer: 'pfEmployer' },
  esi: { label: 'ESI', employee: 'esiEmployee', employer: 'esiEmployer' },
  lwf: { label: 'LWF', employee: 'lwfAmount',   employer: null },
  tds: { label: 'TDS', employee: 'tds',         employer: null },
};

const PAYABLE = ['OK', 'PROCESSED', 'PAID'];

function csvResponse(filename: string, head: string[], rows: (string | number | null)[][]) {
  const body = rows.map((r) => r.map((v) => (typeof v === 'string' && v.includes(',') ? `"${v}"` : (v ?? ''))).join(','));
  return new NextResponse([head.join(','), ...body].join('\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'X-Export-Count': String(rows.length),
    },
  });
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ type: string }> }) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { type } = await params;
  // 'esi-pf' is the FY-comparison pivot, which builds its own columns below.
  const cfg = TYPE_FIELDS[type.toLowerCase()] ?? (type.toLowerCase() === 'esi-pf' ? TYPE_FIELDS.pf : undefined);
  if (!cfg) return NextResponse.json({ error: `Unknown statutory type '${type}' — expected pf | esi | lwf | tds` }, { status: 400 });

  const { searchParams } = new URL(request.url);
  const runIdParam = searchParams.get('runId');
  const year = Number(searchParams.get('year'));
  const month = Number(searchParams.get('month'));
  const format = searchParams.get('format');

  // Financial-year pivot — Reports > Finance > ESI & PF Comparison (FY) and
  // Quarterly TDS aggregate every run in Apr FY → Mar FY+1 per employee.
  const financialYear = Number(searchParams.get('financialYear'));
  if (financialYear && ['pf', 'esi', 'esi-pf', 'tds'].includes(type.toLowerCase())) {
    const fyMonths = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3].map((m) => ({ year: m >= 4 ? financialYear : financialYear + 1, month: m }));
    const fyRuns = await prisma.payrollRun.findMany({
      where: { companyId: scope.companyId, status: { in: ['APPROVED', 'LOCKED', 'POSTED'] }, OR: fyMonths }, // finalised runs only
    });
    const runIds = fyRuns.map((r) => r.id);
    const runMonth = new Map(fyRuns.map((r) => [r.id, r.month]));
    const fyLines = runIds.length
      ? await prisma.payrollLine.findMany({
          where: { payrollRunId: { in: runIds } },
          include: { employee: { select: { employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } } },
        })
      : [];

    // employeeId → per-quarter sums (Apr-Jun=Q1 … Jan-Mar=Q4)
    const quarterOf = (m: number) => (m >= 4 && m <= 6 ? 0 : m <= 9 ? 1 : m <= 12 ? 2 : 3);
    const byEmp = new Map<number, {
      code: string; name: string; gross: number;
      pfE: number; pfEr: number; esiE: number; esiEr: number;
      tdsQ: number[];
    }>();
    for (const l of fyLines) {
      if (!PAYABLE.includes(l.status)) continue;
      const e = byEmp.get(l.employeeId) ?? {
        code: empId(l.employee),
        name: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
        gross: 0, pfE: 0, pfEr: 0, esiE: 0, esiEr: 0, tdsQ: [0, 0, 0, 0],
      };
      e.gross += Number(l.grossEarnings);
      // Employer PF = EPF (pfEmployer, 3.67%) + EPS pension (epsEmployer, 8.33%).
      e.pfE += Number(l.pfEmployee); e.pfEr += Number(l.pfEmployer) + Number(l.epsEmployer);
      e.esiE += Number(l.esiEmployee); e.esiEr += Number(l.esiEmployer);
      e.tdsQ[quarterOf(runMonth.get(l.payrollRunId)!)] += Number(l.tds);
      byEmp.set(l.employeeId, e);
    }
    const fyRows = [...byEmp.entries()].sort((a, b) => a[1].code.localeCompare(b[1].code)).map(([employeeId, e], i) => ({ id: employeeId ?? i, ...e }));

    if (format === 'csv') {
      const isTds = type.toLowerCase() === 'tds';
      const head = isTds
        ? ['Employee', 'Name', 'Q1 TDS', 'Q2 TDS', 'Q3 TDS', 'Q4 TDS', 'Total TDS']
        : ['Employee', 'Name', 'Gross', 'PF (Emp)', 'PF (Eor)', 'ESI (Emp)', 'ESI (Eor)', 'Total'];
      const fyBody: (string | number | null)[][] = fyRows.map((r) =>
        isTds
          ? [r.code, r.name, ...r.tdsQ.map((q) => q.toFixed(2)), r.tdsQ.reduce((a, b) => a + b, 0).toFixed(2)]
          : [r.code, r.name, r.gross.toFixed(2), r.pfE.toFixed(2), r.pfEr.toFixed(2), r.esiE.toFixed(2), r.esiEr.toFixed(2), (r.pfE + r.pfEr + r.esiE + r.esiEr).toFixed(2)]);
      // Same column order / hidden columns as the table on screen (?cols=); unchanged without it.
      // "Employee" here is the code column — on screen "Employee" is the name.
      const out = arrangeTable(head, fyBody, screenTablesFrom(searchParams), {
        aliases: isTds
          ? { Employee: EMP_ID_LABEL, Name: 'Employee', 'Q1 TDS': 'Q1 (Apr–Jun)', 'Q2 TDS': 'Q2 (Jul–Sep)', 'Q3 TDS': 'Q3 (Oct–Dec)', 'Q4 TDS': 'Q4 (Jan–Mar)', 'Total TDS': 'Total' }
          : { Employee: EMP_ID_LABEL, Name: 'Employee', 'PF (Emp)': 'PF (Employee)', 'PF (Eor)': 'PF (Employer)', 'ESI (Emp)': 'ESI (Employee)', 'ESI (Eor)': 'ESI (Employer)' },
      });
      return csvResponse(`${type}-fy${financialYear}.csv`, out.headers, out.rows);
    }
    return NextResponse.json({ financialYear, runs: runIds.length, rows: fyRows });
  }

  const run = runIdParam
    ? await prisma.payrollRun.findFirst({ where: { id: Number(runIdParam), companyId: scope.companyId } })
    : year && month
      ? await prisma.payrollRun.findFirst({ where: { companyId: scope.companyId, year, month } })
      : null;
  if (!run) return NextResponse.json({ error: 'Pass runId or year+month of a payroll run' }, { status: 400 });

  const lines = await prisma.payrollLine.findMany({
    where: { payrollRunId: run.id },
    include: {
      employee: {
        select: {
          employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
          jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } }, unit: { select: { name: true } } } },
        },
      },
    },
    orderBy: { employee: { employeeCode: 'asc' } },
  });

  // ── PF ECR upload text file (EPFO ECR 2.0 "#~#" layout) ───────────────────
  // ECR 2.0 = one line per member, NO header line, exactly 11 fields:
  //   UAN #~# Name #~# Gross Wages #~# EPF Wages #~# EPS Wages #~# EDLI Wages
  //   #~# EPF Contri (EE) #~# EPS Contri #~# EPF-EPS Diff (ER) #~# NCP Days
  //   #~# Refund of Advances
  // The previous version wrote the retired ECR 1.0 layout (header line + 25
  // fields), which the EPFO portal rejects. Members without a UAN cannot be
  // filed — they are excluded here, counted in X-Missing-Uan, and listed on
  // the register screen (filingGaps) so they are never dropped silently.
  if (type.toLowerCase() === 'pf' && format === 'ecr') {
    // Every PF member paid this month — including one with 0 PF because the
    // whole month was NCP (ECR still expects the member with NCP days).
    const payable = lines.filter((l) => PAYABLE.includes(l.status) && (l.pfApplicable || Number(l.pfEmployee) > 0));
    const empIds = payable.map((l) => l.employeeId);
    const kycs = await prisma.employeeKyc.findMany({ where: { employeeId: { in: empIds } }, select: { employeeId: true, uanNumber: true } });
    const uanByEmp = new Map(kycs.map((k) => [k.employeeId, k.uanNumber]));
    const wageMonth = String(run.month).padStart(2, '0');

    const records: string[] = [];
    let missingUan = 0;
    for (const l of payable) {
      const uan = uanByEmp.get(l.employeeId)?.trim();
      if (!uan) { missingUan += 1; continue; }
      const eeShare = Number(l.pfEmployee);
      // PF wage base is not stored on the line; 12% EE share → wage base
      // (exact at the ₹15,000 ceiling: 1800 → 15000).
      const epfWages = Math.round(eeShare / 0.12);
      const epsWages = Math.min(epfWages, 15000);
      const edliWages = Math.min(epfWages, 15000);
      const epsShare = Number(l.epsEmployer) > 0 ? Number(l.epsEmployer) : Math.min(Math.round(epsWages * 0.0833), 1250);
      // ER difference = the employer's EPF part as actually calculated.
      const erDiff = Number(l.pfEmployer) > 0 ? Number(l.pfEmployer) : Math.max(0, eeShare - epsShare);
      // NCP = every unpaid day (absent + LOP), not just LOP: payroll pays
      // payableDays of totalWorkingDays.
      const ncpDays = Math.max(0, Math.round(Number(l.totalWorkingDays) - Number(l.payableDays)));
      const fields = [
        uan,
        `${l.employee.firstName} ${l.employee.lastName ?? ''}`.trim().replace(/#~#/g, ' '),
        (Number(l.grossEarnings) + Number(l.otherEarningsTotal)).toFixed(0),
        String(epfWages),
        String(epsWages),
        String(edliWages),
        eeShare.toFixed(0),
        epsShare.toFixed(0),
        erDiff.toFixed(0),
        String(ncpDays),
        '0',
      ];
      records.push(fields.join('#~#'));
    }
    const content = records.join('\n');
    return new NextResponse(content, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="ECR_${run.year}_${wageMonth}.txt"`,
        'X-Export-Count': String(records.length),
        'X-Missing-Uan': String(missingUan),
      },
    });
  }

  // ── ESI MC monthly-contribution upload (the client's ESIC template) ──────
  // Columns from the KUN sample: IP Number, IP Name, No of Days, Total
  // Monthly Wages, Reason Code, Last Working Day (reason 2 = left service,
  // with the last working day; 0 = without reason).
  if (type.toLowerCase() === 'esi' && format === 'mc') {
    const covered = lines.filter((l) => PAYABLE.includes(l.status) && l.esiApplicable);
    const empIds = covered.map((l) => l.employeeId);
    const [kycs, exits] = await Promise.all([
      prisma.employeeKyc.findMany({ where: { employeeId: { in: empIds } }, select: { employeeId: true, esiNumber: true } }),
      prisma.exitInterview.findMany({ where: { employeeId: { in: empIds } }, select: { employeeId: true, exitDate: true } }),
    ]);
    const ipByEmp = new Map(kycs.map((k) => [k.employeeId, k.esiNumber]));
    const exitByEmp = new Map(exits.map((e) => [e.employeeId, e.exitDate]));

    const esc = (v: string | number) => String(v);
    const head = ['IP Number', 'IP Name', 'No of Days for which wages paid/payable during the month', 'Total Monthly Wages', 'Reason Code for Zero workings days(numeric only; provide 0 for all other reasons- Click on the link for reference)', 'Last Working Day'];
    const body: string[] = [];
    let missingIp = 0;
    for (const l of covered) {
      const ip = ipByEmp.get(l.employeeId);
      if (!ip) { missingIp += 1; continue; }
      const exit = exitByEmp.get(l.employeeId);
      const exitInRunMonth = exit && exit.getUTCFullYear() === run.year && exit.getUTCMonth() + 1 === run.month;
      body.push([
        ip,
        `"${l.employee.firstName} ${l.employee.lastName}`.trim() + '"',
        Math.round(Number(l.payableDays)),
        Number(l.grossEarnings).toFixed(2),
        exitInRunMonth ? '2' : '0',
        exitInRunMonth ? `${String(exit!.getUTCDate()).padStart(2, '0')}/${String(exit!.getUTCMonth() + 1).padStart(2, '0')}/${exit!.getUTCFullYear()}` : '',
      ].map(esc).join(','));
    }
    const csv = [head.map((h) => `"${h}"`).join(','), ...body].join('\n');
    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="ESI_MC_${run.year}_${String(run.month).padStart(2, '0')}.csv"`,
        'X-Export-Count': String(body.length),
        'X-Missing-Ip': String(missingIp),
      },
    });
  }

  // ── LWF filing CSV (the Labour Welfare Board's upload format) ────────────
  // Columns from the KUN sample (LWFDECEMBER.csv): aadhar_no, employee_name,
  // contact_no, gender, differently abled. Aadhaar is stored encrypted
  // (EmployeeKyc.aadhaarNumberEnc) — decrypted here for the statutory filing,
  // the same convention as the TDS-24Q export decrypting PAN. "Differently
  // abled" has no source field yet — filed as N until one exists.
  if (type.toLowerCase() === 'lwf' && format === 'lwf') {
    const payable = lines.filter((l) => PAYABLE.includes(l.status));
    const empIds = payable.map((l) => l.employeeId);
    const [kycs, contacts, personals] = await Promise.all([
      prisma.employeeKyc.findMany({ where: { employeeId: { in: empIds } }, select: { employeeId: true, aadhaarNumberEnc: true } }),
      prisma.employeeContactDetails.findMany({ where: { employeeId: { in: empIds } }, select: { employeeId: true, permanentMobile: true } }),
      prisma.personalDetails.findMany({ where: { employeeId: { in: empIds } }, select: { employeeId: true, gender: true } }),
    ]);
    const aadhaarByEmp = new Map(kycs.map((k) => [k.employeeId, k.aadhaarNumberEnc ? decryptField(k.aadhaarNumberEnc) : null]));
    const mobileByEmp = new Map(contacts.map((c) => [c.employeeId, c.permanentMobile]));
    const genderByEmp = new Map(personals.map((p) => [p.employeeId, p.gender]));

    const rows = payable.map((l) => [
      aadhaarByEmp.get(l.employeeId) ?? '',
      `${l.employee.firstName} ${l.employee.lastName}`.trim(),
      mobileByEmp.get(l.employeeId) ?? '',
      (genderByEmp.get(l.employeeId) ?? '').charAt(0).toUpperCase(),
      'N',
    ] as (string | number | null)[]);
    return csvResponse(`LWF_${run.year}_${String(run.month).padStart(2, '0')}.csv`, ['aadhar_no', 'employee_name', 'contact_no', 'gender', 'differently abled'], rows);
  }

  // ── Suki PF register layout ─────────────────────────────────────────────
  // Suki files its PF register with a wider column set (ESI/UAN numbers,
  // master salary split, EPS / 3.67% employer split, CTC, net pay). Only the
  // Suki company gets it — every other company keeps the standard register.
  // Its Excel is built on the page from these rows (serial numbers follow
  // the on-screen tab and filters), so there is no CSV form of it.
  if (type.toLowerCase() === 'pf') {
    const company = await prisma.company.findUnique({ where: { id: scope.companyId }, select: { code: true, name: true } });
    if (company && /suki/i.test(`${company.code} ${company.name}`)) {
      return sukiPfRegister(run, lines.map((l) => l.id));
    }
  }

  const empField = cfg.employee as 'pfEmployee';
  const erField = cfg.employer as 'pfEmployer' | null;

  const rows = lines.map((l) => {
    const payable = PAYABLE.includes(l.status);
    const employeeAmt = payable ? Number(l[empField]) : 0;
    // PF employer share = EPF (pfEmployer, 3.67%) + EPS pension (epsEmployer, 8.33%).
    const employerAmt = erField && payable
      ? Number(l[erField]) + (erField === 'pfEmployer' ? Number(l.epsEmployer) : 0)
      : 0;
    return {
      id: l.employeeId,
      employeeId: l.employeeId,
      employeeCode: l.employee.employeeCode,
      oldEmployeeCode: l.employee.oldEmployeeCode,
      employeeName: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
      department: l.employee.jobInfos[0]?.department?.name ?? null,
      unit: l.employee.jobInfos[0]?.unit?.name ?? null,
      status: l.status,
      holdReason: l.holdReason,
      gross: Number(l.grossEarnings),
      employeeShare: employeeAmt,
      employerShare: cfg.employer ? employerAmt : null,
      total: employeeAmt + employerAmt,
    };
  });

  // Filing gaps: members this register deducted for who cannot go into the
  // upload file (PF without UAN → not in ECR; ESI without IP number → not in
  // the MC file). Listed on screen so a deduction is never filed short silently.
  let filingGaps: { reason: string; employees: string[] } | null = null;
  if (['pf', 'esi'].includes(type.toLowerCase())) {
    const isPf = type.toLowerCase() === 'pf';
    const deducted = lines.filter((l) => PAYABLE.includes(l.status) && Number(isPf ? l.pfEmployee : l.esiEmployee) > 0);
    const kycs = await prisma.employeeKyc.findMany({
      where: { employeeId: { in: deducted.map((l) => l.employeeId) } },
      select: { employeeId: true, uanNumber: true, esiNumber: true },
    });
    const idOk = new Set(kycs.filter((k) => (isPf ? k.uanNumber : k.esiNumber)?.trim()).map((k) => k.employeeId));
    const missing = deducted.filter((l) => !idOk.has(l.employeeId));
    if (missing.length) {
      filingGaps = {
        reason: isPf
          ? `${missing.length} employee(s) had PF deducted but have no UAN — they are left out of the ECR file. Add the UAN in Employee → KYC, then download the ECR again.`
          : `${missing.length} employee(s) had ESI deducted but have no ESIC IP number — they are left out of the MC file. Add the IP number in Employee → KYC, then download the MC file again.`,
        employees: missing.map((l) => `${empId(l.employee)} ${l.employee.firstName} ${l.employee.lastName ?? ''}`.trim()),
      };
    }
  }

  const totals = rows.reduce(
    (t, r) => ({
      gross: t.gross + r.gross,
      employeeShare: t.employeeShare + r.employeeShare,
      employerShare: t.employerShare + (r.employerShare ?? 0),
      total: t.total + r.total,
      count: t.count + (PAYABLE.includes(r.status) ? 1 : 0),
    }),
    { gross: 0, employeeShare: 0, employerShare: 0, total: 0, count: 0 }
  );

  if (format === 'csv') {
    const head = [EMP_ID_LABEL, 'Employee Name', 'Department', 'Unit', 'Gross', `${cfg.label} (Employee)`, ...(cfg.employer ? [`${cfg.label} (Employer)`] : []), 'Total'];
    const cells: (string | number | null)[][] = rows.filter((r) => PAYABLE.includes(r.status)).map((r) =>
      [empId(r), `"${r.employeeName}"`, r.department ?? '', r.unit ?? '', r.gross, r.employeeShare, ...(cfg.employer ? [r.employerShare] : []), r.total]
    );
    const totalCells: (string | number | null)[] = ['TOTALS', `"${totals.count} employees"`, '', '', totals.gross, totals.employeeShare, ...(cfg.employer ? [totals.employerShare] : []), totals.total];
    // Same column order / hidden columns as the register on screen (?cols=);
    // the TOTALS row follows the same order. Unchanged without it.
    const screen = screenTablesFrom(searchParams);
    const aliases = {
      'Employee Name': 'Employee',
      [`${cfg.label} (Employee)`]: 'Employee Share',
      [`${cfg.label} (Employer)`]: 'Employer Share',
    };
    const order = arrangeIndexes(head, screen, { aliases });
    const pick = <V,>(arr: V[]) => (order ? order.map((i) => arr[i]) : arr);
    const body = [...cells, totalCells].map((c) => pick(c).join(','));
    const csv = [pick(head).join(','), ...body].join('\n');
    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${type}-register-${run.year}-${String(run.month).padStart(2, '0')}.csv"`,
        'X-Export-Count': String(rows.length),
      },
    });
  }

  return NextResponse.json({
    type: type.toLowerCase(),
    run: { id: run.id, year: run.year, month: run.month, status: run.status },
    rows,
    totals,
    filingGaps,
  });
}

// Salary-component buckets for the Suki register's master split.
function componentBucket(code: string, name: string): 'basicDa' | 'hra' | 'others' {
  const c = `${code} ${name}`.toUpperCase();
  if (/BASIC|\bDA\b|DEARNESS/.test(c)) return 'basicDa';
  if (/HRA|HOUSE RENT/.test(c)) return 'hra';
  return 'others';
}

async function sukiPfRegister(run: { id: number; year: number; month: number; status: string }, lineIds: number[]) {
  const monthStart = new Date(Date.UTC(run.year, run.month - 1, 1));
  const monthEnd = new Date(Date.UTC(run.year, run.month, 0, 23, 59, 59));

  const lines = await prisma.payrollLine.findMany({
    where: { id: { in: lineIds } },
    include: {
      employee: {
        select: {
          employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
          jobInfos: {
            where: { effectiveTo: null }, take: 1,
            select: {
              department: { select: { name: true } }, unit: { select: { name: true } },
              designation: { select: { name: true } }, employeeType: { select: { name: true } },
            },
          },
        },
      },
    },
    orderBy: { employee: { employeeCode: 'asc' } },
  });
  const empIds = lines.map((l) => l.employeeId);

  const [kycs, revisions] = await Promise.all([
    prisma.employeeKyc.findMany({ where: { employeeId: { in: empIds } }, select: { employeeId: true, uanNumber: true, esiNumber: true } }),
    // The salary revision in force during the run month (latest one that overlaps it).
    prisma.employeeSalaryRevision.findMany({
      where: {
        employeeId: { in: empIds },
        effectiveFrom: { lte: monthEnd },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: monthStart } }],
      },
      orderBy: { effectiveFrom: 'desc' },
      include: { components: { include: { salaryComponent: { select: { code: true, name: true, type: true, includeInGross: true, grossTier: true } } } } },
    }),
  ]);
  const kycByEmp = new Map(kycs.map((k) => [k.employeeId, k]));
  const revByEmp = new Map<number, (typeof revisions)[number]>();
  for (const r of revisions) if (!revByEmp.has(r.employeeId)) revByEmp.set(r.employeeId, r);

  const rows = lines.map((l) => {
    const payable = PAYABLE.includes(l.status);
    const n = (v: unknown) => (payable ? Number(v) : 0);
    const kyc = kycByEmp.get(l.employeeId);
    const rev = revByEmp.get(l.employeeId);
    const job = l.employee.jobInfos[0];

    const split = { basicDa: 0, hra: 0, others: 0 };
    for (const c of rev?.components ?? []) {
      // Only the FIXED-tier earnings make up the master gross (Basic 50 / HRA 30 / rest 20);
      // ADDITIONAL top-ups such as "Other Allowance" sit outside the goal-seek split.
      if (c.salaryComponent.type !== 'earning' || !c.salaryComponent.includeInGross || c.salaryComponent.grossTier !== 'FIXED') continue;
      split[componentBucket(c.salaryComponent.code, c.salaryComponent.name)] += Number(c.amount);
    }

    const pfEmployee = n(l.pfEmployee);
    // Employer 12% = EPS 8.33% (wage capped at ₹15,000) + 3.67% EPF (the rest) —
    // same split as the ECR file. PayrollLine.pfEmployer holds only the 3.67% part.
    const epfWages = Math.round(pfEmployee / 0.12);
    const eps = Number(l.epsEmployer) > 0 ? n(l.epsEmployer) : pfEmployee > 0 ? Math.min(Math.round(Math.min(epfWages, 15000) * 0.0833), 1250) : 0;
    const edli = Number(l.pfEmployer) > 0 ? n(l.pfEmployer) : Math.max(pfEmployee - eps, 0);
    const pfEmployer = eps + edli;
    // Fixed gross only (Basic/HRA/Conveyance/Special earned this month) — ADDITIONAL
    // top-ups such as "Other Allowance" are left out, matching the master split.
    const gross = n(l.fixedGross);
    const esiEmployee = n(l.esiEmployee);
    const esiEmployer = n(l.esiEmployer);

    return {
      id: l.employeeId,
      employeeId: l.employeeId,
      employeeCode: l.employee.employeeCode,
      oldEmployeeCode: l.employee.oldEmployeeCode,
      employeeName: `${l.employee.firstName} ${l.employee.lastName ?? ''}`.trim(),
      esiNumber: kyc?.esiNumber ?? null,
      uanNumber: kyc?.uanNumber ?? null,
      designation: job?.designation?.name ?? null,
      employmentType: job?.employeeType?.name ?? null,
      department: job?.department?.name ?? null,
      unit: job?.unit?.name ?? null,
      status: l.status,
      holdReason: l.holdReason,
      goalSeekGross: rev ? Number(rev.grossSalary) : 0,
      basicDa: split.basicDa,
      hra: split.hra,
      others: split.others,
      gross,
      pfEmployee,
      eps,
      edli,
      esiEmployee,
      esiEmployer,
      ctc: gross + pfEmployer + esiEmployer,
      netPayable: n(l.netSalary),
      // Kept so the standard totals bar fields still add up.
      employeeShare: pfEmployee,
      employerShare: pfEmployer,
      total: pfEmployee + pfEmployer,
    };
  });

  const sumKeys = ['goalSeekGross', 'basicDa', 'hra', 'others', 'gross', 'pfEmployee', 'eps', 'edli', 'esiEmployee', 'esiEmployer', 'ctc', 'netPayable', 'employeeShare', 'employerShare', 'total'] as const;
  const totals = Object.fromEntries(sumKeys.map((k) => [k, 0])) as Record<(typeof sumKeys)[number], number> & { count: number };
  totals.count = 0;
  for (const r of rows) {
    if (!PAYABLE.includes(r.status)) continue;
    totals.count += 1;
    for (const k of sumKeys) totals[k] += r[k];
  }

  return NextResponse.json({
    type: 'pf',
    layout: 'suki',
    run: { id: run.id, year: run.year, month: run.month, status: run.status },
    rows,
    totals,
  });
}
