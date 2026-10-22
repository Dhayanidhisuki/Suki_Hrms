/**
 * Requisition (MRF/YYYY/NNNN) and Job Opening (JOB/YYYY/NNNN) number generators
 * (BRD §3 "unique ID"). Same counter table as the offer-letter numbers.
 */

import { prisma } from '@/lib/prisma';

async function nextNumber(counterKey: string, exists: (n: number) => Promise<boolean>): Promise<number> {
  const seq = await prisma.employeeIdSequence.upsert({
    where: { counterKey },
    create: { counterKey, lastNumber: 0 },
    update: {},
  });
  let n = seq.lastNumber;
  for (let i = 0; i < 10000; i += 1) {
    n += 1;
    if (!(await exists(n))) {
      await prisma.employeeIdSequence.update({ where: { counterKey }, data: { lastNumber: n } });
      return n;
    }
  }
  throw new Error(`Could not allocate a number for ${counterKey}`);
}

const pad = (n: number) => String(n).padStart(4, '0');

export async function allocateRequisitionNo(): Promise<string> {
  const year = new Date().getFullYear();
  const n = await nextNumber('requisition', async (x) =>
    Boolean(await prisma.manpowerRequisition.findFirst({ where: { requisitionNo: `MRF/${year}/${pad(x)}` }, select: { id: true } })),
  );
  return `MRF/${year}/${pad(n)}`;
}

export async function allocateJobCode(): Promise<string> {
  const year = new Date().getFullYear();
  const n = await nextNumber('job-opening', async (x) =>
    Boolean(await prisma.jobPosting.findFirst({ where: { jobCode: `JOB/${year}/${pad(x)}` }, select: { id: true } })),
  );
  return `JOB/${year}/${pad(n)}`;
}
