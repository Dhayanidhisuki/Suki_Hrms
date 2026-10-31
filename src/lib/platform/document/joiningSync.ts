/**
 * Masters > Joining Documents is the list of documents an employee uploads in ESS (and that HR
 * checks on Employee Master). The Documents module stores and verifies every file, and needs a
 * document type row per code, so this keeps one Documents-module type per Joining Document, in
 * step with Masters: new ones are added, and name / mandatory / file rules / limits / on-off
 * follow what is set in Masters. How a file is verified is set on the Document types screen
 * (it follows Masters > Approval Chain) and is left alone here.
 *
 * Other Documents-module types (letters, payslips, F&F statements…) are not employee uploads and
 * are not touched.
 */

import { prisma } from '@/lib/prisma';

const CATEGORY: Record<string, string> = { identity: 'IDENTITY', education: 'EDUCATION', employment: 'EMPLOYMENT', other: 'OTHER' };

type Master = Awaited<ReturnType<typeof prisma.documentType.findMany>>[number];

/** The Masters row as the Documents-module type fields it controls. */
function fieldsFrom(m: Master, deptName: Map<number, string>, desigName: Map<number, string>) {
  // The Masters list has typos such as "jpj"; keep only extensions the upload check accepts.
  const exts = (m.allowedFileTypes || 'pdf,jpg,png')
    .split(',').map((x) => x.trim().toLowerCase().replace(/^jpj$/, 'jpg')).filter(Boolean).join(',');
  return {
    name: m.documentName.trim().slice(0, 120),
    category: CATEGORY[m.category.trim().toLowerCase()] ?? 'OTHER',
    mandatoryFlag: m.mandatory,
    mandatoryFromStage: m.mandatory ? 'JOINING' : null,
    applicableDepartment: m.departmentId ? deptName.get(m.departmentId) ?? null : null,
    applicableDesignation: m.designationId ? desigName.get(m.designationId) ?? null : null,
    applicableEmploymentType: m.employmentType || null,
    expiryRequired: m.expiryRequired,
    allowedFileTypes: exts.slice(0, 100),
    maxFileSizeMb: m.maxFileSizeMb || 5,
    maxFileCount: m.multipleFiles ? 5 : 1,
    isActive: m.isActive && m.deletedAt === null,
  };
}

export interface JoiningSyncResult {
  added: { id: number; code: string }[];
  updated: string[];
  /** Every Masters code (active or not) — the Documents-module types these control. */
  masterCodes: string[];
}

export async function syncJoiningDocumentTypes(companyId: number): Promise<JoiningSyncResult> {
  const [masters, existing, depts, desigs] = await Promise.all([
    prisma.documentType.findMany({ orderBy: { documentCode: 'asc' } }),
    prisma.platformDocumentType.findMany({ where: { companyId, appliesToEntity: 'EMPLOYEE' } }),
    prisma.department.findMany({ select: { id: true, name: true } }),
    prisma.designation.findMany({ select: { id: true, name: true } }),
  ]);
  const deptName = new Map(depts.map((d) => [d.id, d.name]));
  const desigName = new Map(desigs.map((d) => [d.id, d.name]));
  const byCode = new Map(existing.map((t) => [t.code, t]));

  const added: JoiningSyncResult['added'] = [];
  const updated: string[] = [];
  for (const m of masters) {
    const code = m.documentCode.trim().toUpperCase();
    const want = fieldsFrom(m, deptName, desigName);
    const have = byCode.get(code);
    if (m.deletedAt) {
      // Deleted in Masters: switch off our copy, but only a DOC-series one — an older row may share a code
      // (AADHAAR, RESUME…) with an unrelated Documents-module type that must be left alone.
      if (have && have.isActive && /^DOCd+$/.test(code)) {
        await prisma.platformDocumentType.update({ where: { id: have.id }, data: { isActive: false } });
        updated.push(code);
      }
      continue;
    }
    if (!have) {
      if (!want.isActive) continue;
      const created = await prisma.platformDocumentType.create({
        data: {
          companyId,
          code,
          ...want,
          businessCategory: 'EMPLOYEE',
          uploadMode: 'EMPLOYEE_WITH_HR_VERIFICATION',
          appliesToEntity: 'EMPLOYEE',
          documentClass: 'INTERNAL',
          verificationRequired: true,
          verifierRole: 'hr-admin',
        },
      });
      added.push({ id: created.id, code });
      continue;
    }
    const changed = (Object.keys(want) as (keyof typeof want)[]).filter((k) => have[k] !== want[k]);
    if (changed.length > 0) {
      await prisma.platformDocumentType.update({ where: { id: have.id }, data: want });
      updated.push(code);
    }
  }
  return { added, updated, masterCodes: masters.filter((m) => !m.deletedAt).map((m) => m.documentCode.trim().toUpperCase()) };
}

/** Codes of the Joining Documents that are switched on in Masters (what employees upload). */
export async function activeJoiningCodes(): Promise<Set<string>> {
  const rows = await prisma.documentType.findMany({ where: { deletedAt: null, isActive: true }, select: { documentCode: true } });
  return new Set(rows.map((r) => r.documentCode.trim().toUpperCase()));
}

// ESS reads the list on every page view; re-checking Masters at most once a minute is plenty.
const lastSync = new Map<number, number>();
export async function syncJoiningDocumentTypesIfStale(companyId: number, maxAgeMs = 60_000): Promise<void> {
  const now = Date.now();
  if (now - (lastSync.get(companyId) ?? 0) < maxAgeMs) return;
  lastSync.set(companyId, now);
  await syncJoiningDocumentTypes(companyId);
}

/** Codes of every Joining Document in Masters that has not been deleted — the types managed there, not on the Document types screen. */
export async function joiningCodes(): Promise<Set<string>> {
  const rows = await prisma.documentType.findMany({ where: { deletedAt: null }, select: { documentCode: true } });
  return new Set(rows.map((r) => r.documentCode.trim().toUpperCase()));
}
