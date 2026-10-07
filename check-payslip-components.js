const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

(async () => {
  // Suresh EMP027, August 2026 payslip
  const line = await p.payrollLine.findFirst({
    where: {
      employee: { employeeCode: 'EMP027' },
      payrollRun: { year: 2026, month: 8 },
    },
    select: {
      id: true, grossEarnings: true, fixedGross: true, additionalGross: true,
      otherEarningsTotal: true, performanceIncentive: true, otAmount: true, otIncentiveAmount: true,
      netSalary: true,
      components: {
        select: {
          id: true, amount: true, isAdhoc: true,
          salaryComponent: { select: { code: true, name: true, type: true, grossTier: true, includeInGross: true } },
        },
      },
    },
  });
  if (!line) { console.log('line not found'); await p.$disconnect(); return; }
  console.log('line id', line.id, '| gross', String(line.grossEarnings), '| fixed', String(line.fixedGross), '| addl', String(line.additionalGross), '| otherEarn', String(line.otherEarningsTotal), '| net', String(line.netSalary));
  console.log('--- components ---');
  for (const c of line.components) {
    const sc = c.salaryComponent;
    console.log(`id=${c.id} ${sc.code} | ${sc.name} | type=${sc.type} tier=${sc.grossTier} inGross=${sc.includeInGross} adhoc=${c.isAdhoc} amt=${String(c.amount)}`);
  }
  await p.$disconnect();
})().catch(e => { console.error(e); process.exit(1); });
