/**
 * EL-flow test fixture setup (testing only — creates a NEW isolated company
 * "EL Flow Test Co" with its own role, user, leave type and employees.
 * Nothing existing is modified).
 *
 *   node setup-el-test.mjs
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  // 1) Isolated test company
  const company = await prisma.company.upsert({
    where: { code: 'ELTEST' },
    update: { isActive: true, deletedAt: null },
    create: { code: 'ELTEST', name: 'EL Flow Test Co', isActive: true },
  });
  console.log('Company:', company.id, company.name);

  // 2) Role + permissions needed for finalize (workforce.attendance.edit, id 32)
  //    and accrual (workforce.leave.edit, id 34), plus the view perms (31, 33).
  const role = await prisma.role.upsert({
    where: { companyId_code: { companyId: company.id, code: 'hr-admin' } },
    update: { isActive: true, deletedAt: null },
    create: { companyId: company.id, code: 'hr-admin', name: 'HR Admin' },
  });
  for (const permissionId of [31, 32, 33, 34]) {
    const existing = await prisma.rolePermission.findFirst({ where: { roleId: role.id, permissionId } });
    if (!existing) {
      await prisma.rolePermission.create({ data: { roleId: role.id, permissionId } });
      console.log('Granted permissionId', permissionId, 'to role', role.id);
    }
  }

  // 3) Test login user
  const passwordHash = await bcrypt.hash('test123', 10);
  const user = await prisma.user.upsert({
    where: { email: 'eltest@elco.local' },
    update: { roleId: role.id, companyId: company.id, isActive: true, deletedAt: null, passwordHash },
    create: { email: 'eltest@elco.local', passwordHash, companyId: company.id, roleId: role.id, isActive: true },
  });
  console.log('User:', user.id, user.email);

  // 4) Leave master with the EL accrual rule (existing 'EL' is soft-deleted,
  //    so a dedicated test type keeps this additive).
  const elt = await prisma.leaveMaster.upsert({
    where: { code: 'ELT' },
    update: { accrualType: 'EARNED_PER_DAYS_WORKED', daysWorkedPerAccrualUnit: 20, isActive: true, deletedAt: null },
    create: {
      code: 'ELT',
      name: 'Earned Leave (Test)',
      description: 'Test type for EL accrual flow verification — 1 day per 20 worked',
      accrualType: 'EARNED_PER_DAYS_WORKED',
      daysWorkedPerAccrualUnit: 20,
      defaultAnnualDays: 0,
      carryForwardAllowed: false,
      isPaid: true,
      isActive: true,
    },
  });
  console.log('LeaveMaster ELT id:', elt.id);

  // 5) Three test employees
  const defs = [
    { employeeCode: 'EL001', firstName: 'ElTest', lastName: 'TwentySeven' },
    { employeeCode: 'EL002', firstName: 'ElTest', lastName: 'Twenty' },
    { employeeCode: 'EL003', firstName: 'ElTest', lastName: 'Nineteen' },
  ];
  for (const d of defs) {
    const existing = await prisma.employee.findFirst({ where: { companyId: company.id, employeeCode: d.employeeCode } });
    if (existing) {
      console.log('Employee exists:', existing.id, d.employeeCode);
      continue;
    }
    const emp = await prisma.employee.create({
      data: { ...d, companyId: company.id, status: 'active', isActive: true },
    });
    console.log('Employee:', emp.id, d.employeeCode);
  }
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
