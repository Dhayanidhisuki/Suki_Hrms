/**
 * One JSON shape for a petrol claim wherever it is listed — the HR queue
 * (/api/workforce/petrol-claims) and the employee's own list
 * (/api/workforce/my-benefits/petrol) — so both pages render the same thing.
 */

import type { Prisma } from '@prisma/client';

export const CLAIM_INCLUDE = {
  employee: { select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } },
  entries: { orderBy: { travelDate: 'asc' as const } },
} satisfies Prisma.PetrolClaimInclude;

type ClaimWithDays = Prisma.PetrolClaimGetPayload<{ include: typeof CLAIM_INCLUDE }>;

export function serializeClaim(c: ClaimWithDays) {
  return {
    id: c.id,
    employeeId: c.employeeId,
    employeeCode: c.employee.employeeCode,
    oldEmployeeCode: c.employee.oldEmployeeCode,
    employeeName: `${c.employee.firstName} ${c.employee.lastName ?? ''}`.trim(),
    vehicleType: c.vehicleType,
    ratePerKm: Number(c.ratePerKm),
    dayCount: c.dayCount,
    totalKm: Number(c.totalKm),
    eligibleAmount: Number(c.eligibleAmount),
    approvedAmount: Number(c.approvedAmount),
    status: c.status,
    remarks: c.remarks,
    attachment: c.attachmentPath
      ? { url: `/api/uploads/${c.attachmentPath}`, name: c.attachmentName, type: c.attachmentType, size: c.attachmentSize }
      : null,
    decidedAt: c.decidedAt,
    createdAt: c.createdAt,
    fromDate: c.entries[0]?.travelDate ?? null,
    toDate: c.entries[c.entries.length - 1]?.travelDate ?? null,
    days: c.entries.map((e) => ({
      id: e.id,
      travelDate: e.travelDate,
      km: Number(e.km),
      eligibleAmount: Number(e.eligibleAmount),
      approvedAmount: Number(e.approvedAmount),
      status: e.status,
      rejectionReason: e.rejectionReason,
    })),
  };
}

export type SerializedClaim = ReturnType<typeof serializeClaim>;
