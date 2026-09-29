/**
 * Idempotent seed for Finance > Project Costing + Salary JV + Budget
 * Comparison.
 *
 *  - C02 (KUN Aerospace): the ~30 customer projects from the "Final Project
 *    Wise General Costing" sheet (Ametek, Amphenol, Circor, Deutsch, Eaton,
 *    Lockheed Martin, Moog, P&W, Tyco, Woodward, DRDL…).
 *  - SUKI (id 1): three demo projects + a demo GL mapping + department
 *    budgets for the latest payroll run month, and 100% allocations for
 *    active employees so the Project Cost report renders immediately.
 *
 * Run: node scripts/seed-finance-project-cost.mjs
 */

import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

const KUN_PROJECTS = [
  ['AMETEK', 'Ametek'], ['AMPHENOL', 'Amphenol'], ['BARKSDALE', 'Barksdale'],
  ['CIRCOR', 'Circor'], ['CW', 'CW'], ['CRANE', 'Crane'], ['DEUTSCH', 'Deutsch'],
  ['EATON', 'Eaton'], ['HYDROAIRE', 'Hydro - AIRE INC'], ['IEC', 'IEC'],
  ['LOCKHEED', 'Lockheed Martin Corporation'], ['MAGAL', 'Magal Engg. Tech Pvt.'],
  ['MOOG', 'Moog'], ['PW', 'P & W'], ['TAC', 'T.A.C'], ['TYCO', 'Tyco'],
  ['BATL', 'BATL'], ['PARKER', 'Parker'], ['MOTEC', 'Motec'],
  ['WOODWARD', 'WOODWARD INC'], ['BAKER', 'Baker & Hughes'], ['MOBILVERDE', 'MobilVerde'],
  ['TRIUMPH', 'Triumph Aerospace'], ['MP3', 'MP3'], ['DRDL', 'DRDL'], ['LAM', 'LAM'],
  ['EXTANT', 'Extant Aerospace'], ['ICHOR', 'Ichor System'], ['TKF', 'TKF'],
  ['CKD', 'CKD'], ['OTHERS', 'Others'],
];

const SUKI_PROJECTS = [
  ['SUKI-ERP', 'Suki ERP Suite'], ['SUKI-HRMS', 'Suki HRMS'], ['INTERNAL', 'Internal / Bench'],
];

const DEMO_GLS = [
  ['SALARY_EXPENSE', '502010101001', 'INDIRECT PROD. OVERHEAD SALARY'],
  ['EMPLOYER_PF', '502010101005', 'INDIRECT PROD. OVERHEAD PROVIDENT FUND'],
  ['EMPLOYER_ESI', '502010101006', 'INDIRECT PROD. OVERHEAD SOCIAL SECURITY'],
  ['PF_PAYABLE', '204020102015', 'ACCURALS - PROVIDENT FUND PAYABLE'],
  ['ESI_PAYABLE', '204020102014', 'ACCURALS - E.S.I. PAYABLES'],
  ['PT_PAYABLE', '204020102017', 'ACCURALS - PROFESSIONAL TAX PAYABLE'],
  ['TDS_PAYABLE', '204010302001', 'TDS SALARY - 92B'],
  ['OTHER_DEDUCTIONS', '204020102009', 'ACCURALS - OTHER DEDUCTIONS'],
  ['NET_SALARY', '204020102006', 'ACCURALS - SALARIES & WAGES PAYABLE'],
  ['ROUND_OFF', '505010101009', 'ROUND OFF'],
];

async function seedProjects(companyId, list) {
  let created = 0;
  for (const [code, name] of list) {
    const existing = await prisma.project.findUnique({ where: { companyId_code: { companyId, code } } });
    if (existing) {
      if (existing.deletedAt || !existing.isActive || existing.name !== name) {
        await prisma.project.update({ where: { id: existing.id }, data: { name, isActive: true, deletedAt: null } });
      }
      continue;
    }
    await prisma.project.create({ data: { companyId, code, name } });
    created += 1;
  }
  return created;
}

async function seedGls(companyId) {
  for (const [key, glCode, glName] of DEMO_GLS) {
    await prisma.companyPayableGl.upsert({
      where: { companyId_key: { companyId, key } },
      create: { companyId, key, glCode, glName },
      update: { glCode, glName },
    });
  }
}

async function main() {
  const kun = await prisma.company.findFirst({ where: { code: 'C02', deletedAt: null }, select: { id: true } });
  if (kun) {
    const n = await seedProjects(kun.id, KUN_PROJECTS);
    console.log(`C02 (KUN): ${n} projects created (${KUN_PROJECTS.length} total)`);
    await seedGls(kun.id);
    console.log('C02 (KUN): GL mapping seeded');
  } else {
    console.log('C02 (KUN) company not found — skipped');
  }

  const suki = await prisma.company.findFirst({ where: { code: 'SUKI', deletedAt: null }, select: { id: true } });
  if (suki) {
    await seedProjects(suki.id, SUKI_PROJECTS);
    await seedGls(suki.id);
    console.log('SUKI: demo projects + GL mapping seeded');

    // Allocate every active SUKI employee 100% to the INTERNAL demo project
    // for the latest payroll run's month — makes Project Cost render now;
    // HR edits real splits later.
    const run = await prisma.payrollRun.findFirst({ where: { companyId: suki.id }, orderBy: [{ year: 'desc' }, { month: 'desc' }] });
    const internal = await prisma.project.findUnique({ where: { companyId_code: { companyId: suki.id, code: 'INTERNAL' } } });
    if (run && internal) {
      const emps = await prisma.employee.findMany({ where: { companyId: suki.id, deletedAt: null, isActive: true }, select: { id: true } });
      let seeded = 0;
      for (const e of emps) {
        const have = await prisma.employeeProjectAllocation.count({ where: { employeeId: e.id, year: run.year, month: run.month } });
        if (have) continue;
        await prisma.employeeProjectAllocation.create({
          data: { employeeId: e.id, projectId: internal.id, year: run.year, month: run.month, percentage: 100, category: 'PRODUCTION' },
        });
        seeded += 1;
      }
      console.log(`SUKI: ${seeded} employees allocated 100% → INTERNAL for ${run.year}-${run.month}`);
    }
  }
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
