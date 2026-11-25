/**
 * Whose birthday is it on a given day (2026-11-19) — shared by the birthday
 * mails (src/lib/birthdayMail.ts) and the birthday popup
 * (GET /api/workforce/celebrations/today).
 *
 * Date of birth is EmployeePersonalDetails.dateOfBirth (a date column, so its
 * UTC fields are the calendar date). Someone born on 29 February is
 * celebrated on 28 February in a non-leap year.
 */

import { prisma } from '@/lib/prisma';
import { empId } from '@/lib/employeeId';

export interface BirthdayPerson {
  id: number;
  code: string;
  name: string;
  firstName: string;
  designation: string | null;
  department: string | null;
  /** Official email — where the birthday mails go, like the attendance mails. */
  officeEmail: string | null;
  hasPhoto: boolean;
}

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Is `dob` a birthday on `iso` ("YYYY-MM-DD")? Exported for tests. */
export function isBirthdayOn(dob: Date, iso: string): boolean {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  const d = Number(iso.slice(8, 10));
  const bm = dob.getUTCMonth() + 1;
  const bd = dob.getUTCDate();
  if (bm === m && bd === d) return true;
  return bm === 2 && bd === 29 && m === 2 && d === 28 && !isLeap(y);
}

/** Today in India as "YYYY-MM-DD". */
export const istTodayIso = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

/** Active employees of the company whose birthday falls on `iso`. */
export async function birthdaysOn(companyId: number, iso: string): Promise<BirthdayPerson[]> {
  const rows = await prisma.employee.findMany({
    where: { companyId, deletedAt: null, isActive: true, personalDetails: { is: { dateOfBirth: { not: null } } } },
    select: {
      id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true, officeEmail: true, profilePhotoPath: true,
      personalDetails: { select: { dateOfBirth: true } },
      jobInfos: {
        where: { effectiveTo: null },
        select: { department: { select: { name: true } }, designation: { select: { name: true } } },
        take: 1,
      },
    },
    orderBy: { firstName: 'asc' },
  });
  return rows
    .filter((e) => e.personalDetails?.dateOfBirth && isBirthdayOn(new Date(e.personalDetails.dateOfBirth), iso))
    .map((e) => ({
      id: e.id,
      code: empId(e),
      name: [e.firstName, e.lastName].filter(Boolean).join(' ').trim(),
      firstName: e.firstName,
      designation: e.jobInfos[0]?.designation?.name ?? null,
      department: e.jobInfos[0]?.department?.name ?? null,
      officeEmail: e.officeEmail?.trim() || null,
      hasPhoto: !!e.profilePhotoPath,
    }));
}

/** Stored profile photo bytes for the mail (PNG / JPEG / WebP), or null. */
export async function photoOf(employeeId: number): Promise<{ content: Buffer; contentType: string } | null> {
  const e = await prisma.employee.findUnique({ where: { id: employeeId }, select: { profilePhoto: true, profilePhotoMime: true } });
  if (!e?.profilePhoto) return null;
  const content = Buffer.from(e.profilePhoto);
  return { content, contentType: e.profilePhotoMime ?? 'image/jpeg' };
}
