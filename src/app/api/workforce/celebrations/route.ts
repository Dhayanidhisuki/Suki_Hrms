/**
 * GET /api/workforce/celebrations?days=7 — upcoming birthdays and work
 * anniversaries across the company, within the next `days` days (default 7,
 * max 60), soonest first.
 *
 * Self-service, company-wide: like /api/workforce/my-announcements, this
 * needs no special permission grant and no linked Employee row — an HR/admin
 * login with no employee record still gets the company's celebrations list,
 * it just never appears IN that list itself.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { empId } from '@/lib/employeeId';

type CelebrationType = 'BIRTHDAY' | 'ANNIVERSARY';

interface Celebration {
  employeeId: number;
  employeeCode: string;
  name: string;
  type: CelebrationType;
  date: string; // this (or next) year's occurrence, ISO date
  years: number | null; // years of service for ANNIVERSARY; null for BIRTHDAY
}

/** This year's (or next year's, if already past) occurrence of month/day, measured from `from`'s own midnight. */
function nextOccurrence(source: Date, from: Date): Date {
  const today = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  let occurrence = new Date(from.getFullYear(), source.getMonth(), source.getDate());
  if (occurrence < today) occurrence = new Date(from.getFullYear() + 1, source.getMonth(), source.getDate());
  return occurrence;
}

export async function GET(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const sp = request.nextUrl.searchParams;
  const days = Math.min(Math.max(parseInt(sp.get('days') ?? '7', 10) || 7, 1), 60);

  const employees = await prisma.employee.findMany({
    where: { companyId: scope.companyId, deletedAt: null, isActive: true },
    select: {
      id: true,
      employeeCode: true, oldEmployeeCode: true,
      firstName: true,
      lastName: true,
      personalDetails: { select: { dateOfBirth: true } },
    },
  });
  if (employees.length === 0) return NextResponse.json({ data: [] });

  const jobInfos = await prisma.jobInfo.findMany({
    where: { employeeId: { in: employees.map((e) => e.id) }, effectiveTo: null },
    select: { employeeId: true, joinDate: true },
  });
  const joinDateByEmployee = new Map(jobInfos.map((j) => [j.employeeId, j.joinDate]));

  const now = new Date();
  const horizon = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);

  const data: Celebration[] = [];
  for (const e of employees) {
    const name = [e.firstName, e.lastName].filter(Boolean).join(' ');

    const dob = e.personalDetails?.dateOfBirth;
    if (dob) {
      const occurrence = nextOccurrence(new Date(dob), now);
      if (occurrence <= horizon) {
        data.push({ employeeId: e.id, employeeCode: empId(e), name, type: 'BIRTHDAY', date: occurrence.toISOString(), years: null });
      }
    }

    const joinDate = joinDateByEmployee.get(e.id);
    if (joinDate) {
      const occurrence = nextOccurrence(new Date(joinDate), now);
      if (occurrence <= horizon) {
        const years = occurrence.getFullYear() - new Date(joinDate).getFullYear();
        // A join-date occurrence landing in the join year itself (years===0)
        // isn't an anniversary yet — skip it.
        if (years > 0) {
          data.push({ employeeId: e.id, employeeCode: empId(e), name, type: 'ANNIVERSARY', date: occurrence.toISOString(), years });
        }
      }
    }
  }

  data.sort((a, b) => a.date.localeCompare(b.date));

  return NextResponse.json({ data });
}
