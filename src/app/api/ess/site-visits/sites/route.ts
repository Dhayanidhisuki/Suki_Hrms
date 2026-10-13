/**
 * GET /api/ess/site-visits/sites
 * Returns all active sites for the caller's company — used by the
 * Site Visit Log ESS page to populate the site picker. Requires only
 * a valid session (no master-admin permission needed).
 */
import { NextRequest, NextResponse } from "next/server";
import { prisma, ensureDbConnected } from "@/lib/prisma";
import { getCompanyId } from "@/lib/companyScope";

export async function GET(request: NextRequest) {
  await ensureDbConnected();
  const userId = Number(request.headers.get("x-user-id"));
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const scope = getCompanyId(request);
  if ("error" in scope) return scope.error;

  const sites = await prisma.site.findMany({
    where: { companyId: scope.companyId, isActive: true, deletedAt: null },
    select: { id: true, code: true, name: true, city: true },
    orderBy: { name: "asc" },
  });

  return NextResponse.json({ data: sites });
}
