/** Reads a company's salary cycle (Masters > Payroll Settings > Workflow) — see salaryCycle.ts. */

import { Prisma, type PrismaClient } from '@prisma/client';
import { prisma } from './prisma';
import { makeCycleRule, type CycleRule } from './salaryCycle';

type Db = PrismaClient | Prisma.TransactionClient;

/** The company's salary cycle, or null for calendar months. */
export async function cycleRuleForCompany(companyId: number, db: Db = prisma): Promise<CycleRule | null> {
  try {
    const row = await db.payrollWorkflowConfig.findUnique({ where: { companyId }, select: { cutoffDayOfMonth: true, cycleFrom: true } });
    return makeCycleRule(row?.cutoffDayOfMonth, row?.cycleFrom?.toISOString().slice(0, 10));
  } catch (err) {
    // Database without the cycleFrom column yet: nobody has a start date.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2022') return null;
    throw err;
  }
}

export async function cycleRuleForEmployee(employeeId: number, db: Db = prisma): Promise<CycleRule | null> {
  const employee = await db.employee.findUnique({ where: { id: employeeId }, select: { companyId: true } });
  return employee ? cycleRuleForCompany(employee.companyId, db) : null;
}
