/**
 * Approvals › Document Verification — the queue of documents employees
 * uploaded for themselves (ESS › My Documents), and the single-step HR/Admin
 * verdict on them, one at a time or in bulk.
 *
 * "Employee-uploaded" means the uploader is the owning employee's own login
 * (Employee.userId === PlatformDocument.uploadedByUserId); documents HR
 * uploaded on an employee's behalf stay in the Documents module only.
 *
 * Verdicts go through the same service calls as the Documents module
 * (claim → verify / reject / request resubmission), so the status, audit
 * trail and employee notifications are identical whichever screen is used.
 */

import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { maskValue, tryDecryptField } from '@/lib/crypto';
import type { PlatformActor } from '../contracts';
import { DOC_STATUS, DocumentError, type RejectionReasonCode } from './rules';
import { claimForVerification, rejectDocument, requestResubmission, verifyDocument, viewsForIds, type PlatformDocumentView } from './service';
import { requireChainApprover } from './verificationFlow';

export const QUEUE_TABS = ['pending', 'verified', 'rejected', 'reupload'] as const;
export type QueueTab = (typeof QUEUE_TABS)[number];

const TAB_STATUSES: Record<QueueTab, string[]> = {
  pending: [DOC_STATUS.Uploaded, DOC_STATUS.UnderVerification],
  verified: [DOC_STATUS.Verified],
  rejected: [DOC_STATUS.Rejected],
  reupload: [DOC_STATUS.ReuploadRequired],
};

/** What the reviewer compares the document against — the employee's own record. */
export type EmployeeOnRecord = {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  name: string;
  fatherName: string | null;
  dateOfBirth: string | null;
  gender: string | null;
  department: string | null;
  designation: string | null;
  mobile: string | null;
  email: string | null;
  panMasked: string | null;
  aadhaarMasked: string | null;
  uanNumber: string | null;
  drivingLicenceNumber: string | null;
};

export type QueueRow = PlatformDocumentView & { employee: EmployeeOnRecord | null };

export type QueueQuery = { tab: QueueTab; q?: string; documentTypeId?: number; page: number; limit: number };

export type QueueResult = {
  data: QueueRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  counts: Record<QueueTab, number>;
  documentTypes: Array<{ id: number; name: string }>;
};

/** One employee with their documents in the tab — the row of the employee-wise queue. */
export type EmployeeQueueRow = {
  employeeId: number;
  employee: EmployeeOnRecord | null;
  documents: QueueRow[];
  latestUploadedAt: Date | null;
};

export type EmployeeQueueResult = {
  data: EmployeeQueueRow[];
  /** Paged by employee. */
  pagination: { page: number; limit: number; total: number; totalPages: number };
  /** Documents per tab. */
  counts: Record<QueueTab, number>;
  /** Employees with at least one document per tab. */
  employeeCounts: Record<QueueTab, number>;
  documentTypes: Array<{ id: number; name: string }>;
};

/**
 * Every self-uploaded, non-deleted employee document in the four queue
 * statuses — id, status, type and owner only, newest first. Small enough to
 * hold in memory (one row per live document), and the only way to compare
 * the uploader with the owner's login, which Prisma cannot express as a join.
 */
async function selfUploaded(companyId: number) {
  const rows = await prisma.platformDocument.findMany({
    where: {
      companyId,
      deletedAt: null,
      ownerEntityType: 'EMPLOYEE',
      uploadedByUserId: { not: null },
      verificationStatus: { in: Object.values(TAB_STATUSES).flat() },
    },
    select: { id: true, verificationStatus: true, documentTypeId: true, ownerEntityId: true, uploadedByUserId: true },
    orderBy: [{ uploadedAt: 'desc' }, { id: 'desc' }],
  });
  const ownerIds = [...new Set(rows.map((r) => r.ownerEntityId))];
  const owners = ownerIds.length
    ? await prisma.employee.findMany({ where: { companyId, id: { in: ownerIds } }, select: { id: true, userId: true } })
    : [];
  const loginByEmployee = new Map(owners.map((e) => [e.id, e.userId]));
  return rows.filter((r) => r.uploadedByUserId != null && loginByEmployee.get(r.ownerEntityId) === r.uploadedByUserId);
}

async function employeesOnRecord(companyId: number, ids: number[]): Promise<Map<number, EmployeeOnRecord>> {
  if (ids.length === 0) return new Map();
  const emps = await prisma.employee.findMany({
    where: { companyId, id: { in: ids } },
    select: {
      id: true,
      employeeCode: true,
      oldEmployeeCode: true,
      firstName: true,
      lastName: true,
      fatherName: true,
      officeEmail: true,
      personalDetails: { select: { dateOfBirth: true, gender: true } },
      contactDetails: { select: { presentMobile: true, permanentMobile: true } },
      jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } }, designation: { select: { name: true } } } },
    },
  });
  const kycs = await prisma.employeeKyc.findMany({
    where: { employeeId: { in: ids } },
    select: { employeeId: true, panNumberEnc: true, aadhaarNumberEnc: true, uanNumber: true, drivingLicenceNumber: true },
  });
  const kycByEmployee = new Map(kycs.map((k) => [k.employeeId, k]));
  return new Map(
    emps.map((e) => {
      const kyc = kycByEmployee.get(e.id);
      const job = e.jobInfos[0];
      return [e.id, {
        id: e.id,
        employeeCode: e.employeeCode,
        oldEmployeeCode: e.oldEmployeeCode,
        name: `${e.firstName} ${e.lastName}`.trim(),
        fatherName: e.fatherName,
        dateOfBirth: e.personalDetails?.dateOfBirth ? e.personalDetails.dateOfBirth.toISOString().slice(0, 10) : null,
        gender: e.personalDetails?.gender ?? null,
        department: job?.department.name ?? null,
        designation: job?.designation.name ?? null,
        mobile: e.contactDetails?.presentMobile || e.contactDetails?.permanentMobile || null,
        email: e.officeEmail,
        panMasked: maskValue(tryDecryptField(kyc?.panNumberEnc)),
        aadhaarMasked: maskValue(tryDecryptField(kyc?.aadhaarNumberEnc)),
        uanNumber: kyc?.uanNumber ?? null,
        drivingLicenceNumber: kyc?.drivingLicenceNumber ?? null,
      }];
    }),
  );
}

type QueueFilter = Pick<QueueQuery, 'q' | 'documentTypeId'>;

/** The queue after the search and type filter, plus every document type that appears in it at all. */
async function filteredQueue(companyId: number, query: QueueFilter) {
  const all = await selfUploaded(companyId);

  // Search narrows by employee name / code; the tab counts follow the search
  // and type filter so the numbers always match what the table can show.
  let matchingOwners: Set<number> | null = null;
  const q = query.q?.trim();
  if (q) {
    const emps = await prisma.employee.findMany({
      where: {
        companyId,
        id: { in: [...new Set(all.map((r) => r.ownerEntityId))] },
        OR: [
          { employeeCode: { contains: q } },
          { oldEmployeeCode: { contains: q } },
          { firstName: { contains: q } },
          { lastName: { contains: q } },
        ],
      },
      select: { id: true },
    });
    matchingOwners = new Set(emps.map((e) => e.id));
  }
  const filtered = all.filter(
    (r) => (!matchingOwners || matchingOwners.has(r.ownerEntityId)) && (!query.documentTypeId || r.documentTypeId === query.documentTypeId),
  );

  const typeIds = [...new Set(all.map((r) => r.documentTypeId))];
  const documentTypes = typeIds.length
    ? await prisma.platformDocumentType.findMany({ where: { companyId, id: { in: typeIds } }, select: { id: true, name: true }, orderBy: { name: 'asc' } })
    : [];
  return { filtered, documentTypes };
}

const inTabOf = <T extends { verificationStatus: string }>(rows: T[], tab: QueueTab) => rows.filter((r) => TAB_STATUSES[tab].includes(r.verificationStatus));

export async function listVerificationQueue(companyId: number, query: QueueQuery): Promise<QueueResult> {
  const { filtered, documentTypes } = await filteredQueue(companyId, query);

  const counts = Object.fromEntries(QUEUE_TABS.map((t) => [t, inTabOf(filtered, t).length])) as Record<QueueTab, number>;

  const inTab = inTabOf(filtered, query.tab);
  const pageIds = inTab.slice((query.page - 1) * query.limit, query.page * query.limit).map((r) => r.id);
  const views = await viewsForIds(companyId, pageIds);
  const onRecord = await employeesOnRecord(companyId, [...new Set(views.map((v) => v.ownerEntityId))]);

  return {
    data: views.map((v) => ({ ...v, employee: onRecord.get(v.ownerEntityId) ?? null })),
    pagination: { page: query.page, limit: query.limit, total: inTab.length, totalPages: Math.ceil(inTab.length / query.limit) },
    counts,
    documentTypes,
  };
}

/**
 * The same queue, one row per employee: their documents in the tab, newest
 * upload first, and employees ordered by their newest upload. Paged by
 * employee, so one person's documents never split across pages.
 */
export async function listVerificationQueueByEmployee(companyId: number, query: QueueQuery): Promise<EmployeeQueueResult> {
  const { filtered, documentTypes } = await filteredQueue(companyId, query);

  const counts = Object.fromEntries(QUEUE_TABS.map((t) => [t, inTabOf(filtered, t).length])) as Record<QueueTab, number>;
  const employeeCounts = Object.fromEntries(
    QUEUE_TABS.map((t) => [t, new Set(inTabOf(filtered, t).map((r) => r.ownerEntityId)).size]),
  ) as Record<QueueTab, number>;

  // Map keeps first-seen order, and the rows arrive newest first.
  const groups = new Map<number, number[]>();
  for (const r of inTabOf(filtered, query.tab)) {
    const ids = groups.get(r.ownerEntityId) ?? [];
    ids.push(r.id);
    groups.set(r.ownerEntityId, ids);
  }
  const owners = [...groups.keys()];
  const pageOwners = owners.slice((query.page - 1) * query.limit, query.page * query.limit);
  const views = await viewsForIds(companyId, pageOwners.flatMap((o) => groups.get(o) ?? []));
  const onRecord = await employeesOnRecord(companyId, pageOwners);

  const data = pageOwners.map((employeeId) => {
    const documents = views.filter((v) => v.ownerEntityId === employeeId).map((v) => ({ ...v, employee: onRecord.get(employeeId) ?? null }));
    return { employeeId, employee: onRecord.get(employeeId) ?? null, documents, latestUploadedAt: documents[0]?.uploadedAt ?? null };
  });

  return {
    data,
    pagination: { page: query.page, limit: query.limit, total: owners.length, totalPages: Math.ceil(owners.length / query.limit) },
    counts,
    employeeCounts,
    documentTypes,
  };
}

/** Every queue document of one employee, in all four states — the employee's review popup. */
export async function employeeVerificationDocuments(companyId: number, employeeId: number): Promise<{ employee: EmployeeOnRecord | null; documents: QueueRow[] }> {
  const ids = (await selfUploaded(companyId)).filter((r) => r.ownerEntityId === employeeId).map((r) => r.id);
  const [views, onRecord] = await Promise.all([viewsForIds(companyId, ids), employeesOnRecord(companyId, [employeeId])]);
  const employee = onRecord.get(employeeId) ?? null;
  return { employee, documents: views.map((v) => ({ ...v, employee })) };
}

/** Pending self-uploaded documents — the Approvals rail badge. */
export async function pendingVerificationCount(companyId: number): Promise<number> {
  return (await selfUploaded(companyId)).filter((r) => TAB_STATUSES.pending.includes(r.verificationStatus)).length;
}

export type QueueDecision =
  | { action: 'verify'; remark?: string }
  | { action: 'reject'; reasonCode: RejectionReasonCode; remark: string }
  | { action: 'reupload'; remark: string };

export type DecisionOutcome = { id: number; ok: boolean; error?: string };

/**
 * One verdict on each document. A document still in Uploaded is claimed first
 * (the service only decides a claimed document). Each id stands alone: one
 * failure — not an approver for it, already decided, missing expiry date —
 * is reported for that id and the rest carry on.
 */
export async function decideDocuments(
  request: NextRequest,
  companyId: number,
  actor: PlatformActor,
  ids: number[],
  decision: QueueDecision,
): Promise<DecisionOutcome[]> {
  const out: DecisionOutcome[] = [];
  for (const id of ids) {
    try {
      const denied = await requireChainApprover(request, companyId, actor.userId ?? null, id);
      if (denied) {
        out.push({ id, ok: false, error: 'You are not an approver for this document' });
        continue;
      }
      const doc = await prisma.platformDocument.findFirst({ where: { id, companyId, deletedAt: null }, select: { verificationStatus: true } });
      if (!doc) throw new DocumentError(404, 'Document not found');
      if (doc.verificationStatus === DOC_STATUS.Uploaded) await claimForVerification(companyId, id, actor);
      if (decision.action === 'verify') await verifyDocument(companyId, id, actor, decision.remark);
      else if (decision.action === 'reject') await rejectDocument(companyId, id, actor, decision.reasonCode, decision.remark);
      else await requestResubmission(companyId, id, actor, decision.remark);
      out.push({ id, ok: true });
    } catch (err) {
      out.push({ id, ok: false, error: err instanceof DocumentError ? err.message : 'Could not update this document' });
      if (!(err instanceof DocumentError)) console.error('[document verification] decide failed for', id, err);
    }
  }
  return out;
}
