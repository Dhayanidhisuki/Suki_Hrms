import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { leaveMasterSchema } from '@/lib/validations/master';
import { creditLeaveTypeNow } from '@/lib/leaveAccrual';

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const search = searchParams.get('search') ?? '';
  // 'active' | 'inactive'; anything else (including absent) means no filter,
  // so an existing caller that never sends it keeps seeing every row.
  const status = searchParams.get('status');

  const where = {
    deletedAt: null,
    ...(status === 'active' ? { isActive: true } : status === 'inactive' ? { isActive: false } : {}),
    ...(search ? { OR: [{ code: { contains: search } }, { name: { contains: search } }] } : {}),
  };

  const [data, total] = await Promise.all([
    prisma.leaveMaster.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: 'desc' } }),
    prisma.leaveMaster.count({ where }),
  ]);

  return NextResponse.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

const CODE_PREFIX = 'LT-';

/** Next LT-NNN code — scans existing LT- codes (including soft-deleted, so a
 *  deleted row's code is never reissued) and picks one past the highest. */
async function allocateLeaveMasterCode(): Promise<string> {
  const existing = await prisma.leaveMaster.findMany({
    where: { code: { startsWith: CODE_PREFIX } },
    select: { code: true },
  });
  const maxSeq = existing.reduce((max, e) => {
    const n = parseInt(e.code.slice(CODE_PREFIX.length), 10);
    return Number.isFinite(n) && n > max ? n : max;
  }, 0);
  return `${CODE_PREFIX}${String(maxSeq + 1).padStart(3, '0')}`;
}

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const body = await request.json();
  const parsed = leaveMasterSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  // A code the admin typed (SL, CL, LOP …) is kept as-is, upper-cased. Left
  // blank, it is automatic. The two types the app looks up by code get theirs
  // from what they are: an unpaid type is LOP, a manually credited paid type is
  // COMPOFF (Compensatory Off) — unless that code is already in use, in which
  // case it is LT-001, LT-002, ... like every other leave type.
  const standardCode =
    parsed.data.isPaid === false && parsed.data.accrualType === 'NONE' ? 'LOP' : parsed.data.accrualType === 'MANUAL' ? 'COMPOFF' : null;
  const standardRow = standardCode ? await prisma.leaveMaster.findUnique({ where: { code: standardCode } }) : null;
  const useStandard = standardCode !== null && (standardRow === null || standardRow.deletedAt !== null);
  const code = parsed.data.code?.trim().toUpperCase() || (useStandard ? standardCode! : await allocateLeaveMasterCode());

  const existing = await prisma.leaveMaster.findUnique({ where: { code } });
  if (existing && existing.deletedAt === null) return NextResponse.json({ error: `Code "${code}" is already in use` }, { status: 409 });

  const nameConflict = await prisma.leaveMaster.findFirst({ where: { name: parsed.data.name, deletedAt: null } });
  if (nameConflict) return NextResponse.json({ error: 'A leave type with this name already exists' }, { status: 409 });

  // A deleted leave type still holds its code (the column is unique), and its
  // old balances and applications point at it — bring that row back with the
  // new settings instead of failing on the duplicate code.
  const record = existing
    ? await prisma.leaveMaster.update({ where: { id: existing.id }, data: { ...parsed.data, code, deletedAt: null } })
    : await prisma.leaveMaster.create({ data: { ...parsed.data, code } });
  // Credit it now (in the background) so balances appear straight away.
  void creditLeaveTypeNow(record.id);
  return NextResponse.json(record, { status: existing ? 200 : 201 });
}
