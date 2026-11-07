/**
 * GET  /api/ess/site-visits
 *   ?scope=mine (default) | manager | hr
 *   ?employeeId=<n>  — for manager/hr to filter by employee
 *   ?from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * POST /api/ess/site-visits — check in at a site (geofenced)
 *   body: { siteId, purpose, latitude, longitude }
 */
import { NextRequest, NextResponse } from "next/server";
import { prisma, ensureDbConnected } from "@/lib/prisma";
import { getCompanyId } from "@/lib/companyScope";
import { resolveOwnEmployeeId } from "@/lib/reportingManager";
import { checkSpecificPermission } from "@/lib/rbac-employee";
import { distanceMeters } from "@/lib/haversine";

const DEFAULT_RADIUS_M = 200;

const EMPLOYEE_SELECT = {
  id: true,
  employeeCode: true,
  firstName: true,
  lastName: true,
};

const SITE_SELECT = {
  id: true,
  code: true,
  name: true,
  city: true,
};

export async function GET(request: NextRequest) {
  await ensureDbConnected();
  const userId = Number(request.headers.get("x-user-id"));
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const scope = getCompanyId(request);
  if ("error" in scope) return scope.error;

  const params = request.nextUrl.searchParams;
  const scopeParam = params.get("scope") ?? "mine";
  const fromParam = params.get("from");
  const toParam = params.get("to");
  const employeeIdParam = params.get("employeeId");

  const dateWhere = {
    ...(fromParam ? { checkInTime: { gte: new Date(fromParam) } } : {}),
    ...(toParam ? { checkInTime: { lte: new Date(toParam + "T23:59:59") } } : {}),
  };

  const include = {
    employee: { select: EMPLOYEE_SELECT },
    site: { select: SITE_SELECT },
  };

  if (scopeParam === "mine") {
    const ownEmployeeId = await resolveOwnEmployeeId(userId);
    if (!ownEmployeeId) {
      return NextResponse.json({ error: "No linked employee record" }, { status: 403 });
    }
    const data = await prisma.siteVisitLog.findMany({
      where: { employeeId: ownEmployeeId, ...dateWhere },
      include,
      orderBy: { checkInTime: "desc" },
    });
    return NextResponse.json({ data });
  }

  if (scopeParam === "manager") {
    const ownEmployeeId = await resolveOwnEmployeeId(userId);
    if (!ownEmployeeId) {
      return NextResponse.json({ error: "No linked employee record" }, { status: 403 });
    }
    // Always limited to the manager's own direct reports in this company; an
    // employeeId narrows within that team, it never widens past it (security
    // audit 2026-11-07, M4 — it used to return anyone's visits).
    const team = { reportingManagerId: ownEmployeeId, companyId: scope.companyId, deletedAt: null };
    const empFilter = employeeIdParam
      ? { employeeId: Number(employeeIdParam), employee: team }
      : { employee: team };
    const data = await prisma.siteVisitLog.findMany({
      where: { ...empFilter, ...dateWhere },
      include,
      orderBy: { checkInTime: "desc" },
    });
    return NextResponse.json({ data });
  }

  if (scopeParam === "hr") {
    const permErr = await checkSpecificPermission(request, "workforce.on-duty.view");
    if (permErr) return permErr;
    const data = await prisma.siteVisitLog.findMany({
      where: {
        companyId: scope.companyId,
        ...(employeeIdParam ? { employeeId: Number(employeeIdParam) } : {}),
        ...dateWhere,
      },
      include,
      orderBy: { checkInTime: "desc" },
    });
    return NextResponse.json({ data });
  }

  return NextResponse.json({ error: "Invalid scope" }, { status: 400 });
}

export async function POST(request: NextRequest) {
  await ensureDbConnected();
  const userId = Number(request.headers.get("x-user-id"));
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const scope = getCompanyId(request);
  if ("error" in scope) return scope.error;

  const ownEmployeeId = await resolveOwnEmployeeId(userId);
  if (!ownEmployeeId) {
    return NextResponse.json({ error: "No linked employee record" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });

  const { siteId, purpose, latitude, longitude, photo } = body as {
    siteId?: number;
    purpose?: string;
    latitude?: number;
    longitude?: number;
    photo?: string;
  };

  if (!siteId || typeof siteId !== "number") {
    return NextResponse.json({ error: "siteId is required" }, { status: 400 });
  }
  if (!purpose?.trim()) {
    return NextResponse.json({ error: "purpose is required" }, { status: 400 });
  }
  if (typeof latitude !== "number" || typeof longitude !== "number") {
    return NextResponse.json({ error: "latitude and longitude are required" }, { status: 400 });
  }

  // Verify the site belongs to the same company
  const site = await prisma.site.findFirst({
    where: { id: siteId, companyId: scope.companyId, deletedAt: null },
  });
  if (!site) {
    return NextResponse.json({ error: "Site not found" }, { status: 404 });
  }

  // Geofence check — hard block when site has coordinates
  if (site.latitude !== null && site.longitude !== null) {
    const distM = distanceMeters(
      latitude,
      longitude,
      Number(site.latitude),
      Number(site.longitude),
    );
    const radiusM = site.radiusMeters ?? DEFAULT_RADIUS_M;
    if (distM > radiusM) {
      const distDisplay = distM < 1000 ? `${Math.round(distM)} m` : `${(distM / 1000).toFixed(1)} km`;
      return NextResponse.json(
        {
          error: `You are ${distDisplay} away from ${site.name}. Move within ${radiusM} m to check in.`,
          distanceMeters: Math.round(distM),
        },
        { status: 400 },
      );
    }
  }

  // Block double check-in at the same site
  const openVisit = await prisma.siteVisitLog.findFirst({
    where: { employeeId: ownEmployeeId, siteId, status: "CHECKED_IN" },
  });
  if (openVisit) {
    return NextResponse.json(
      { error: "You already have an open check-in at this site. Check out first." },
      { status: 409 },
    );
  }

  const log = await prisma.siteVisitLog.create({
    data: {
      companyId: scope.companyId,
      employeeId: ownEmployeeId,
      siteId,
      purpose: purpose.trim(),
      checkInLat: latitude,
      checkInLon: longitude,
      checkInPhoto: photo ?? null,
      status: "CHECKED_IN",
    },
    include: {
      site: { select: SITE_SELECT },
    },
  });

  return NextResponse.json({ data: log }, { status: 201 });
}
