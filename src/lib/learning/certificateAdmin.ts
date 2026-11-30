/** Shared checks for the certificate template routes (HR / L&D admin only). */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { isLearningHrOrAdmin } from '@/lib/learning/shared';

/** 403 unless HR / L&D admin. Each handler signs the caller in with learningAuth first. */
export async function notCertificateAdmin(request: NextRequest): Promise<NextResponse | null> {
  return (await isLearningHrOrAdmin(request)) ? null : NextResponse.json({ error: 'HR / L&D admin only' }, { status: 403 });
}

const text = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => v || null);

/** The wording of a built-in design. */
export const designSchema = z.object({
  name: z.string().trim().min(1, 'Give the template a name').max(100),
  style: z.enum(['CLASSIC', 'MODERN']).default('CLASSIC'),
  title: text(150),
  introText: text(200),
  completionText: text(200),
  noteText: text(500),
  isDefault: z.boolean().default(false),
});

/** Only one template per company is the default. */
export async function makeDefault(companyId: number, templateId: number) {
  await prisma.$transaction([
    prisma.certificateTemplate.updateMany({ where: { companyId, id: { not: templateId } }, data: { isDefault: false } }),
    prisma.certificateTemplate.update({ where: { id: templateId }, data: { isDefault: true } }),
  ]);
}
