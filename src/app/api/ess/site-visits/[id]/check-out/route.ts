/**
 * POST /api/ess/site-visits/[id]/check-out
 * body: { outcome, latitude, longitude }
 *
 * Closes an open (CHECKED_IN) site visit log. The employee must own the
 * record, or have manager/hr access to act on someone else's.
 */
import { NextRequest, NextResponse } from "next/server";
import { prisma, ensureDbConnected } from "@/lib/prisma";
import { getCompanyId } from "@/lib/companyScope";
import { resolveOwnEmployeeId } from "@/lib/reportingManager";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  await ensureDbConnected();
  const userId = Number(request.headers.get("x-user-id"));
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const scope = getCompanyId(request);
  if ("error" in scope) return scope.error;

  const { id: idParam } = await params;
  const id = Number(idParam);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const body = await request.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });

  const { outcome, latitude, longitude, photo } = body as {
    outcome?: string;
    latitude?: number;
    longitude?: number;
    photo?: string;
  };

  if (!outcome?.trim()) {
    return NextResponse.json({ error: "outcome is required" }, { status: 400 });
  }

  // Load the record
  const log = await prisma.siteVisitLog.findFirst({
    where: { id, companyId: scope.companyId },
  });
  if (!log) return NextResponse.json({ error: "Visit not found" }, { status: 404 });
  if (log.status !== "CHECKED_IN") {
    return NextResponse.json({ error: "Visit is already checked out" }, { status: 409 });
  }

  // Ownership: must be the employee's own record, unless they're a manager
  // who owns this employee (checked loosely — HR can also proceed).
  const ownEmployeeId = await resolveOwnEmployeeId(userId);
  if (log.employeeId !== ownEmployeeId) {
    // Allow managers: verify the visitor is a direct report
    if (ownEmployeeId) {
      const report = await prisma.employee.findFirst({
        where: { id: log.employeeId, reportingManagerId: ownEmployeeId },
      });
      if (!report) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    } else {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const updated = await prisma.siteVisitLog.update({
    where: { id },
    data: {
      status: "CHECKED_OUT",
      outcome: outcome.trim(),
      checkOutTime: new Date(),
      checkOutLat: typeof latitude === "number" ? latitude : null,
      checkOutLon: typeof longitude === "number" ? longitude : null,
      checkOutPhoto: photo ?? null,
    },
    include: {
      site: { select: { id: true, code: true, name: true, city: true } },
    },
  });

  return NextResponse.json({ data: updated });
}
