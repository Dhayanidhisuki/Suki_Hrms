/**
 * One-off: seed a single company + its admin login directly into a
 * company's database, bypassing the authenticated
 * POST /api/superadmin/companies/.../bootstrap-admin flow — needed because
 * that endpoint always derives the email as admin@<code>.suki.hrms, and this
 * install needs a specific email instead.
 *
 * Mirrors bootstrap-admin's seed logic (permission catalog + starter roles +
 * salary components + one company-admin login), scoped to one company, run
 * directly against whatever DATABASE_URL is set in the environment. Idempotent
 * — safe to re-run.
 *
 * Required env vars (no defaults — nothing here should silently target the
 * wrong database or reuse a stale credential):
 *   DATABASE_URL        connection string for the TARGET company's database
 *   SEED_COMPANY_CODE   e.g. KUNAERO
 *   SEED_COMPANY_NAME   e.g. "KUN AEROSPACE PRIVATE LIMITED"
 *   SEED_ADMIN_EMAIL    e.g. admin@kun.hrms
 *   SEED_ADMIN_PASSWORD
 *
 *   node scripts/seed-kun-admin.mjs
 */

import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const { SEED_COMPANY_CODE, SEED_COMPANY_NAME, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD } = process.env;

// Mirrors src/lib/defaultSalaryComponents.ts — duplicated (not imported)
// since this plain .mjs script has no TS loader; keep in sync if that file
// changes its code list.
const SYSTEM_DEFINED_CODES = new Set(['BASIC', 'PF', 'ESI', 'ARREAR_GROSS', 'ARREAR_PF', 'ARREAR_ESI', 'BONUS', 'COMPOFF_ENCASH']);
const SALARY_COMPONENTS_RAW = [
  ['BASIC', 'Basic Salary', 'earning'], ['SRA', 'SRA', 'earning'], ['QA', 'QA', 'earning'], ['FDA', 'SRA', 'earning'],
  ['SNACKS', 'Snacks Allowance', 'earning'], ['CONVEYANCE', 'Conv.Allow', 'earning'], ['SPL_ALLOW', 'Spl.Allowance', 'earning'],
  ['HEAT', 'Heat Allowance', 'earning'], ['WASH', 'Wash Allowance', 'earning'], ['HRA', 'HRA', 'earning'],
  ['NIGHT_SHIFT', 'Night Shift Allowance', 'earning'], ['DA', 'DA', 'earning'], ['EDUCATION', 'Education Allowance', 'earning'],
  ['ATTENDANCE', 'Attendance Incentive for 100% Attendance', 'earning'], ['ADD_HRA', 'Additional HRA', 'earning'],
  ['HEALTH', 'Health Allowance', 'earning'], ['CANTEEN', 'Canteen Allowance', 'earning'], ['GUEST_HOUSE', 'Guest.House Allowance', 'earning'],
  ['CCA', 'CCA', 'earning'], ['DIS_LOCATION', 'Dis.Location.Allow', 'earning'], ['OTHER1', 'Other Allowance', 'earning'],
  ['OTHER2', 'Other Allowance 2', 'earning'], ['OTHER3', 'Other Allowance 3', 'earning'], ['LUNCH_PER_DAY', 'Lunch Allowance Per/Day', 'earning'],
  ['FOOD', 'Food Allowance', 'earning'], ['PROD_INS', 'Prod.Incentive', 'earning'], ['PERFORMANCE_INS', 'Performance Incentive', 'earning'],
  ['PERFORMANCE', 'Performance Allowance', 'earning'], ['ESI', 'Esi Allowance', 'deduction'], ['PF', 'PF', 'deduction'],
  ['LIC', 'LIC', 'deduction'], ['LWF', 'LWF', 'deduction'], ['ATTENDANCE1', 'Attendance Bonus if 1 day leave', 'earning'],
  ['ATTENDANCE2', 'Attendance Bonus if 2 days leave', 'earning'], ['OTHER_DED2', 'Other Deduction2', 'deduction'],
  ['ARREAR_GROSS', 'Salary Arrear', 'earning'], ['ARREAR_PF', 'PF Arrear', 'deduction'], ['ARREAR_ESI', 'ESI Arrear', 'deduction'],
  ['BONUS', 'Bonus', 'earning'], ['COMPOFF_ENCASH', 'Comp-Off Encashment', 'earning'], ['CANTEEN_DED', 'Canteen Deduction', 'deduction'],
  ['PETROL_ALLOW', 'Petrol Allowance', 'earning'], ['DOUBLE_MACHINE', 'Double Machine Allowance', 'earning'],
  ['EXTRA_WORK', 'Extra Work Allowance', 'earning'], ['REFERRAL_BONUS', 'Referral Bonus', 'earning'],
  ['DM_INCENTIVE', 'Double Machine Incentive', 'earning'], ['ATT_BONUS', 'Attendance Bonus', 'earning'],
  ['SHIFT_BONUS', 'Shift Incentive', 'earning'], ['PETROL', 'Petrol Allowance', 'earning'], ['OT_WEEKLY_INC', 'OT Weekly Incentive', 'earning'],
  ['EMP_REFERRAL', 'Employee Referral', 'earning'],
];
const DEFAULT_SALARY_COMPONENTS = SALARY_COMPONENTS_RAW.map(([code, name, type]) => ({
  code, name, type, isSystemDefined: SYSTEM_DEFINED_CODES.has(code),
}));

for (const [name, value] of Object.entries({ SEED_COMPANY_CODE, SEED_COMPANY_NAME, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD })) {
  if (!value) {
    console.error(`Missing required env var: ${name}`);
    process.exit(1);
  }
}

// Same permission catalog as bootstrap-admin — kept minimal here (codes only
// matter for role grants); full descriptions live in that route as the
// source of truth and get filled in properly the next time bootstrap-admin
// runs for this company from the Superadmin UI.
const MASTERS = ['masters.org.view','masters.org.edit','masters.statutory.view','masters.statutory.edit','masters.shift.view','masters.shift.edit','masters.dropdown.view','masters.dropdown.edit','masters.definition.view','masters.definition.edit'];
const EMPLOYEE = ['employee.view','employee.create','employee.edit','employee.deactivate','employee.export','employee.salary.view','employee.salary.edit','employee.kyc.view','employee.kyc.edit','employee.kyc.reveal','employee.document.view','employee.document.edit','employee.asset.allocate','employee.activity.view','employee.separation.view','employee.separation.edit'];
const WORKFORCE = ['workforce.attendance.view','workforce.attendance.edit','workforce.biometric.view','workforce.biometric.edit','workforce.leave.view','workforce.leave.edit','workforce.leave.approve','workforce.mispunch.view','workforce.mispunch.approve','workforce.on-duty.view','workforce.on-duty.approve','workforce.wfh.view','workforce.wfh.approve','workforce.ot.view','workforce.ot.approve','workforce.permission.view','workforce.permission.approve'];
const PAYROLL = ['payroll.processing.view','payroll.processing.edit','payroll.processing.approve','payroll.revision.view','payroll.revision.edit','payroll.revision.approve','payroll.bonus.view','payroll.bonus.edit','payroll.bonus.approve','payroll.gratuity.view','payroll.gratuity.edit','payroll.gratuity.approve','payroll.pms.view','payroll.pms.approve','payroll.dm.approve'];
const ADMIN = ['admin.users.view','admin.users.edit','admin.roles.view','admin.roles.edit','admin.permissions.view'];
const ALL_CODES = [...MASTERS, ...EMPLOYEE, ...WORKFORCE, ...PAYROLL, ...ADMIN];

const prisma = new PrismaClient();

try {
  const company = await prisma.company.upsert({
    where: { code: SEED_COMPANY_CODE },
    update: {},
    create: { code: SEED_COMPANY_CODE, name: SEED_COMPANY_NAME, isActive: true },
  });
  console.log(`Company: #${company.id} ${company.code} — ${company.name}`);

  for (const code of ALL_CODES) {
    await prisma.permission.upsert({
      where: { code },
      update: {},
      create: { code, module: code.split('.')[0], submodule: null, page: null, action: code.split('.').at(-1), description: code },
    });
  }

  const role = await prisma.role.upsert({
    where: { companyId_code: { companyId: company.id, code: 'company-admin' } },
    update: { name: 'Company Admin', description: 'Full access within this company, including its user & role administration' },
    create: { companyId: company.id, code: 'company-admin', name: 'Company Admin', description: 'Full access within this company, including its user & role administration' },
  });
  for (const code of ALL_CODES) {
    const permission = await prisma.permission.findUnique({ where: { code } });
    if (!permission) continue;
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
      update: {},
      create: { roleId: role.id, permissionId: permission.id },
    });
  }
  console.log(`Role: #${role.id} company-admin (${ALL_CODES.length} permissions granted)`);

  for (const comp of DEFAULT_SALARY_COMPONENTS) {
    await prisma.salaryComponent.upsert({
      where: { companyId_code: { companyId: company.id, code: comp.code } },
      update: {},
      create: { companyId: company.id, code: comp.code, name: comp.name, type: comp.type, isSystemDefined: comp.isSystemDefined },
    });
  }
  console.log(`Salary components: ${DEFAULT_SALARY_COMPONENTS.length} seeded`);

  const passwordHash = await bcrypt.hash(SEED_ADMIN_PASSWORD, 10);
  const existing = await prisma.user.findUnique({ where: { email: SEED_ADMIN_EMAIL } });
  const user = existing
    ? await prisma.user.update({
        where: { id: existing.id },
        data: { companyId: company.id, roleId: role.id, isActive: true, deletedAt: null, passwordHash },
        select: { id: true, email: true },
      })
    : await prisma.user.create({
        data: { email: SEED_ADMIN_EMAIL, passwordHash, companyId: company.id, roleId: role.id, isActive: true },
        select: { id: true, email: true },
      });

  console.log(`\n${existing ? 'Updated' : 'Created'} admin login: #${user.id} ${user.email}`);
} catch (err) {
  console.error("\nFAILED:", err);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
