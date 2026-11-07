/**
 * POST /api/workforce/my-benefits/petrol/claims
 *   multipart/form-data: vehicleType ('BIKE'|'CAR'), days (JSON array of
 *   { travelDate: 'YYYY-MM-DD', km }), remarks?, file? (JPG/PNG/WebP/PDF ≤ 5 MB)
 *
 *   The logged-in employee submits one multi-day petrol claim. The rate comes
 *   from the PETROL_KM benefit they are enrolled in — the client only sends
 *   days and kilometres, so eligibleAmount is computed server-side and a
 *   forged request can't inflate the payout. One PetrolAllowanceEntry is
 *   written per day (PENDING, approvedAmount 0) under a PetrolClaim, so
 *   payroll's "sum APPROVED days" rule is untouched. A day already claimed
 *   (any status but REJECTED) can't be claimed again.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { flowOnHoldResponse } from '@/lib/approvalFlowAccess';
import { saveUploadedFile, deleteStoredFile } from '@/lib/file-storage';
import { petrolClaimSubmitSchema } from '@/lib/validations/master';
import { safeErrorMessage } from '@/lib/safeError';
import {
  PETROL_ATTACHMENT_MAX_BYTES,
  PETROL_ATTACHMENT_TYPES,
  parseTravelDate,
  round2,
} from '@/lib/petrolClaims';

export async function POST(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const ownEmployeeId = await resolveOwnEmployeeId(userId);
  if (!ownEmployeeId) {
    return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
  }

  const held = await flowOnHoldResponse(scope.companyId, 'PETROL_ALLOWANCE');
  if (held) return held;

  if (!(request.headers.get('content-type') ?? '').includes('multipart/form-data')) {
    return NextResponse.json({ error: 'Expected multipart/form-data' }, { status: 400 });
  }
  const form = await request.formData();
  let daysRaw: unknown = null;
  try {
    daysRaw = JSON.parse(String(form.get('days') ?? '[]'));
  } catch {
    return NextResponse.json({ error: 'days must be a JSON array' }, { status: 400 });
  }
  const parsed = petrolClaimSubmitSchema.safeParse({
    vehicleType: form.get('vehicleType'),
    days: daysRaw,
    remarks: String(form.get('remarks') ?? '').trim() || null,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const { vehicleType, days, remarks } = parsed.data;

  const today = new Date().toISOString().slice(0, 10);
  const travelDays: { iso: string; date: Date; km: number }[] = [];
  for (const d of days) {
    const date = parseTravelDate(d.travelDate);
    if (!date) return NextResponse.json({ error: `${d.travelDate} is not a valid date` }, { status: 400 });
    if (d.travelDate > today) return NextResponse.json({ error: `${d.travelDate} is in the future` }, { status: 400 });
    travelDays.push({ iso: d.travelDate, date, km: round2(d.km) });
  }
  travelDays.sort((a, b) => (a.iso < b.iso ? -1 : 1));

  const enrolment = await prisma.employeeBenefit.findFirst({
    where: {
      employeeId: ownEmployeeId,
      isActive: true,
      benefitRate: { companyId: scope.companyId, isActive: true, calcMode: 'PETROL_KM' },
    },
    select: { benefitRate: { select: { id: true, name: true, bikeRatePerKm: true, carRatePerKm: true } } },
  });
  const benefit = enrolment?.benefitRate ?? null;
  if (!benefit) {
    return NextResponse.json(
      { error: 'You are not enrolled in a petrol allowance benefit — contact HR to enrol you before submitting a claim' },
      { status: 403 }
    );
  }
  const rate = vehicleType === 'CAR' ? benefit.carRatePerKm : benefit.bikeRatePerKm;
  if (rate === null) {
    return NextResponse.json(
      { error: `No ${vehicleType === 'CAR' ? 'car' : 'bike'} rate is configured on the ${benefit.name} benefit — contact HR` },
      { status: 422 }
    );
  }
  const rateNum = Number(rate);

  // A travel day may only be claimed once unless its earlier claim was rejected.
  const clash = await prisma.petrolAllowanceEntry.findFirst({
    where: {
      employeeId: ownEmployeeId,
      travelDate: { in: travelDays.map((d) => d.date) },
      status: { not: 'REJECTED' },
    },
    select: { travelDate: true, status: true },
  });
  if (clash) {
    return NextResponse.json(
      { error: `${clash.travelDate.toISOString().slice(0, 10)} is already in a ${clash.status.toLowerCase()} claim` },
      { status: 409 }
    );
  }

  // Optional supporting document — validated before anything is written.
  let upload: { buffer: Buffer; name: string; type: string; size: number; ext: string } | null = null;
  const file = form.get('file');
  if (file instanceof File && file.size > 0) {
    const ext = PETROL_ATTACHMENT_TYPES[file.type];
    if (!ext) return NextResponse.json({ error: 'Only images (JPG, PNG, WebP) and PDF files can be attached' }, { status: 400 });
    if (file.size > PETROL_ATTACHMENT_MAX_BYTES) return NextResponse.json({ error: 'Attachments are limited to 5 MB' }, { status: 400 });
    upload = { buffer: Buffer.from(await file.arrayBuffer()), name: file.name.slice(0, 255), type: file.type, size: file.size, ext };
  }

  const totalKm = round2(travelDays.reduce((s, d) => s + d.km, 0));
  const eligibleAmount = round2(travelDays.reduce((s, d) => s + round2(rateNum * d.km), 0));

  const claim = await prisma.$transaction(async (tx) => {
    const created = await tx.petrolClaim.create({
      data: {
        companyId: scope.companyId,
        employeeId: ownEmployeeId,
        benefitRateId: benefit.id,
        vehicleType,
        ratePerKm: rateNum,
        dayCount: travelDays.length,
        totalKm,
        eligibleAmount,
        approvedAmount: 0,
        status: 'PENDING',
        remarks,
      },
    });
    await tx.petrolAllowanceEntry.createMany({
      data: travelDays.map((d) => ({
        employeeId: ownEmployeeId,
        month: d.date.getUTCMonth() + 1,
        year: d.date.getUTCFullYear(),
        travelDate: d.date,
        vehicleType,
        km: d.km,
        ratePerKm: rateNum,
        eligibleAmount: round2(rateNum * d.km),
        approvedAmount: 0,
        status: 'PENDING',
        claimId: created.id,
      })),
    });
    return created;
  });

  // The file is keyed by claim id, so it is stored after the row exists; a
  // storage failure must not leave the employee with a claim they can't see.
  if (upload) {
    try {
      const path = await saveUploadedFile(
        upload.buffer,
        `petrol/${claim.id}`,
        upload.name.toLowerCase().endsWith(upload.ext) ? upload.name : `${upload.name}${upload.ext}`
      );
      await prisma.petrolClaim.update({
        where: { id: claim.id },
        data: { attachmentPath: path, attachmentName: upload.name, attachmentType: upload.type, attachmentSize: upload.size },
      });
    } catch (err) {
      await prisma.$transaction([
        prisma.petrolAllowanceEntry.deleteMany({ where: { claimId: claim.id } }),
        prisma.petrolClaim.delete({ where: { id: claim.id } }),
      ]);
      await deleteStoredFile(`petrol/${claim.id}`);
      return NextResponse.json({ error: safeErrorMessage(err, 'Could not store the attachment') }, { status: 400 });
    }
  }

  return NextResponse.json(
    { id: claim.id, dayCount: travelDays.length, totalKm, eligibleAmount, status: 'PENDING' },
    { status: 201 }
  );
}
