/**
 * Bulk applicant upload, same steps as Employees bulk upload:
 * download template → upload → check the rows → fix and re-upload, or import the good ones.
 *
 * GET  /api/recruitment/candidates/bulk                     → the Excel template
 * POST /api/recruitment/candidates/bulk  { rows, dryRun, sendEmail }
 *      dryRun true:  nothing is written; every row comes back ok or with its problems.
 *      dryRun false: valid rows are created; the rest are left out and reported.
 *
 * Each row passes the same rules as adding one applicant by hand, and a duplicate of an
 * existing candidate (or of an earlier row in the file) is reported rather than created.
 * The Application Received email is off unless `sendEmail` is true.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { allocateApplicationNo } from '@/lib/recruitment/candidate-sequence';
import { APPLICANT_COLUMNS, SAMPLE_ROW_NOTE, normaliseHeaderRow, parseDateText, type RawApplicantRow } from '@/lib/recruitment/applicant-bulk';
import { EVT, sendRecruitmentEmail } from '@/lib/recruitment/mailer';
import { candidateCreateSchema, firstIssue } from '@/lib/validations/recruitment';
import { getCompanyId } from '@/lib/companyScope';
import { buildWorkbookWithDropdowns } from '@/lib/xlsxDropdowns';

const MAX_ROWS = 1000;

export async function GET(request: NextRequest) {
  // Security audit 2026-11-07 (H6): company-scoped.
  const company = getCompanyId(request);
  if ('error' in company) return company.error;
  const [departments, designations, sources, postings] = await Promise.all([
    prisma.department.findMany({ where: { isActive: true, deletedAt: null }, orderBy: { name: 'asc' }, select: { name: true } }),
    prisma.designation.findMany({ where: { isActive: true, deletedAt: null }, orderBy: { name: 'asc' }, select: { name: true } }),
    prisma.sourcingChannel.findMany({ where: { isActive: true, deletedAt: null }, orderBy: { channelName: 'asc' }, select: { channelName: true } }),
    prisma.jobPosting.findMany({ where: { deletedAt: null, OR: [{ companyId: company.companyId }, { companyId: null }] }, orderBy: { title: 'asc' }, select: { title: true } }),
  ]);

  const applicants = [
    APPLICANT_COLUMNS.map((c) => c.header),
    ['Asha', 'Rao', '9876543210', 'asha.rao@example.com', 'Experienced', 'Ms', '1998-05-21', '1234 5678 9012', departments[0]?.name ?? '', designations[0]?.name ?? '', postings[0]?.title ?? '', sources[0]?.channelName ?? '', '3', 'Previous Company Ltd', SAMPLE_ROW_NOTE],
  ];

  const longest = Math.max(departments.length, designations.length, sources.length, postings.length, 3);
  const lists = [
    ['Fresher / Experienced', 'Title', 'Department', 'Designation', 'Job Opening', 'Source'],
    ...Array.from({ length: longest }, (_, i) => [
      ['Fresher', 'Experienced'][i] ?? '',
      ['Mr', 'Mrs', 'Ms', 'Dr'][i] ?? '',
      departments[i]?.name ?? '',
      designations[i]?.name ?? '',
      postings[i]?.title ?? '',
      sources[i]?.channelName ?? '',
    ]),
  ];

  const notes = [
    ['Bulk applicant upload'],
    [''],
    ['Fill the Applicants sheet, one person per row. Columns marked * are required.'],
    ['Mobile must be exactly 10 digits. Aadhaar is optional; when given it must be exactly 12 digits.'],
    ['Fresher / Experienced must be one of those two words.'],
    ['Dates can be yyyy-mm-dd or dd-mm-yyyy.'],
    ['Department, Designation, Job Opening and Source must match the names on the Allowed Values sheet — pick them from the drop-down in each cell.'],
    ['The sample row is ignored on upload, so you can leave it or delete it.'],
  ];

  // 2026-11-20: exceljs instead of SheetJS so the master columns get in-cell
  // drop-downs from the Allowed Values sheet (read fresh from the masters above).
  // Mobile and Aadhaar stay text, or Excel shows them in scientific notation.
  const fromAllowed = (header: string) => ({ sheet: 'Applicants', header, source: { sheet: 'Allowed Values', header } });
  const buffer = await buildWorkbookWithDropdowns(
    [
      { name: 'Applicants', rows: applicants, cols: APPLICANT_COLUMNS.map((c) => Math.max(c.header.length + 2, 16)), textCols: [2, 7] },
      { name: 'Allowed Values', rows: lists, cols: [22, 10, 28, 28, 32, 24] },
      { name: 'Instructions', rows: notes, cols: [110] },
    ],
    [
      { sheet: 'Applicants', header: 'Fresher / Experienced *', source: { sheet: 'Allowed Values', header: 'Fresher / Experienced' } },
      fromAllowed('Title'),
      fromAllowed('Department'),
      fromAllowed('Designation'),
      fromAllowed('Job Opening'),
      fromAllowed('Source'),
    ].map((d) => ({ ...d, toRow: MAX_ROWS + 1 })),
  );

  return new NextResponse(new Uint8Array(buffer as ArrayBuffer), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="applicant-bulk-upload-template.xlsx"',
    },
  });
}

export async function POST(request: NextRequest) {
  const company = getCompanyId(request);
  if ('error' in company) return company.error;
  const body = await request.json().catch(() => null);
  const rawRows: RawApplicantRow[] = Array.isArray(body?.rows) ? body.rows : [];
  const dryRun = body?.dryRun !== false;
  const sendEmail = body?.sendEmail === true;
  if (rawRows.length === 0) return NextResponse.json({ error: 'The file has no applicant rows.' }, { status: 400 });
  if (rawRows.length > MAX_ROWS) return NextResponse.json({ error: `Upload at most ${MAX_ROWS} applicants at a time.` }, { status: 400 });

  const [departments, designations, sources, postings, existing, newStatus] = await Promise.all([
    prisma.department.findMany({ where: { deletedAt: null }, select: { id: true, name: true, code: true } }),
    prisma.designation.findMany({ where: { deletedAt: null }, select: { id: true, name: true, code: true } }),
    prisma.sourcingChannel.findMany({ where: { deletedAt: null }, select: { id: true, channelName: true } }),
    prisma.jobPosting.findMany({ where: { deletedAt: null, OR: [{ companyId: company.companyId }, { companyId: null }] }, select: { id: true, title: true } }),
    prisma.candidate.findMany({ where: { deletedAt: null, OR: [{ companyId: company.companyId }, { companyId: null }] }, select: { applicationNo: true, mobile: true, email: true, aadhaar: true } }),
    prisma.recruitmentStatus.findUnique({ where: { statusCode: 'NEW' } }),
  ]);
  if (!newStatus) return NextResponse.json({ error: 'RecruitmentStatus "NEW" not found — run seed script' }, { status: 500 });

  const key = (v: string) => v.trim().toLowerCase();
  const lookup = <T,>(rows: T[], ...names: ((r: T) => string | null | undefined)[]) => {
    const m = new Map<string, T>();
    for (const r of rows) for (const n of names) { const v = n(r); if (v) m.set(key(v), r); }
    return m;
  };
  const deptBy = lookup(departments, (d) => d.name, (d) => d.code);
  const desigBy = lookup(designations, (d) => d.name, (d) => d.code);
  const sourceBy = lookup(sources, (s) => s.channelName);
  const postingBy = lookup(postings, (p) => p.title);

  // Anything already on record, plus earlier rows of this file as they pass.
  const taken = new Map<string, string>();
  for (const c of existing) {
    taken.set(`m:${c.mobile}`, c.applicationNo);
    taken.set(`e:${c.email.toLowerCase()}`, c.applicationNo);
    if (c.aadhaar) taken.set(`a:${c.aadhaar.replace(/\s+/g, '')}`, c.applicationNo);
  }

  const results: { row: number; ok: boolean; errors: string[]; applicationNo?: string; id?: number }[] = [];
  let created = 0;

  for (let i = 0; i < rawRows.length; i += 1) {
    const raw = normaliseHeaderRow(rawRows[i]);
    const rowNo = Number(rawRows[i]?.__row) || i + 2;
    const errors: string[] = [];

    const resolve = <T,>(value: string, map: Map<string, T>, label: string): T | undefined => {
      if (!value) return undefined;
      const hit = map.get(key(value));
      if (!hit) errors.push(`${label} "${value}" is not in the master`);
      return hit;
    };
    const dept = resolve(raw.department, deptBy, 'Department');
    const desig = resolve(raw.designation, desigBy, 'Designation');
    const source = resolve(raw.source, sourceBy, 'Source');
    const posting = resolve(raw.jobOpening, postingBy, 'Job Opening');

    let dateOfBirth: string | null = null;
    if (raw.dateOfBirth) {
      dateOfBirth = parseDateText(raw.dateOfBirth);
      if (!dateOfBirth) errors.push(`Date of Birth "${raw.dateOfBirth}" is not a date (use yyyy-mm-dd or dd-mm-yyyy)`);
    }

    const parsed = candidateCreateSchema.safeParse({
      title: raw.title || null,
      firstName: raw.firstName,
      lastName: raw.lastName,
      mobile: raw.mobile,
      email: raw.email,
      dateOfBirth,
      aadhaar: raw.aadhaar || null,
      experienceType: raw.experienceType,
      experienceYears: raw.experienceYears,
      previousCompany: raw.previousCompany || null,
      departmentId: dept?.id,
      designationId: desig?.id,
      jobPostingId: posting?.id,
      sourceChannelId: source?.id,
      referenceComments: raw.comments || null,
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        // The validator's own wording ("Invalid input: expected number…") names no column — say which one, with its value.
        const field = String(issue.path[0] ?? '') as keyof typeof raw;
        const header = APPLICANT_COLUMNS.find((c) => c.key === field)?.header.replace(/\s*\*$/, '');
        const generic = !issue.message || /^invalid (input|option)|^expected /i.test(issue.message);
        if (generic && header) {
          const value = raw[field] ?? '';
          errors.push(value ? `${header} "${value}" is not valid${issue.code === 'invalid_type' && /number/i.test(issue.message) ? ' — enter a number' : ''}` : `${header} is required`);
        } else {
          errors.push(issue.message || firstIssue(parsed.error));
        }
      }
    }

    if (parsed.success) {
      const d = parsed.data;
      const dup = taken.get(`m:${d.mobile}`) ?? taken.get(`e:${d.email.toLowerCase()}`) ?? (d.aadhaar ? taken.get(`a:${d.aadhaar}`) : undefined);
      if (dup) errors.push(`Duplicate of ${dup} (same mobile, email or Aadhaar)`);
    }

    if (errors.length > 0 || !parsed.success) {
      results.push({ row: rowNo, ok: false, errors });
      continue;
    }

    const rest = { ...parsed.data };
    delete rest.acknowledgeDuplicate;
    const data = rest.experienceType === 'Fresher' ? { ...rest, experienceYears: null, previousCompany: null } : rest;
    taken.set(`m:${data.mobile}`, `row ${rowNo}`);
    taken.set(`e:${data.email.toLowerCase()}`, `row ${rowNo}`);
    if (data.aadhaar) taken.set(`a:${data.aadhaar}`, `row ${rowNo}`);

    if (dryRun) {
      results.push({ row: rowNo, ok: true, errors: [] });
      continue;
    }

    try {
      const applicationNo = await allocateApplicationNo();
      const userId = Number(request.headers.get('x-user-id')) || null;
      const record = await prisma.candidate.create({
        data: { ...data, applicationNo, companyId: company.companyId, currentStatusId: newStatus.id, dateOfBirth: data.dateOfBirth ?? null, aadhaar: data.aadhaar ?? null, createdById: userId },
      });
      await prisma.candidateActivityLog.create({
        data: { candidateId: record.id, action: 'Candidate registered', toStatus: 'NEW', remarks: `Application ${applicationNo} created by bulk upload`, performedById: userId },
      });
      if (sendEmail) await sendRecruitmentEmail({ candidateId: record.id, event: EVT.APPLICATION_RECEIVED, triggeredBy: 'Auto' });
      created += 1;
      results.push({ row: rowNo, ok: true, errors: [], applicationNo, id: record.id });
    } catch (e) {
      results.push({ row: rowNo, ok: false, errors: [e instanceof Error ? e.message : 'Could not save this row'] });
    }
  }

  const okCount = results.filter((r) => r.ok).length;
  return NextResponse.json({ dryRun, total: results.length, ok: okCount, failed: results.length - okCount, created, results });
}
