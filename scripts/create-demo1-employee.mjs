/**
 * One-off: link the existing demo1employee@gmail.com login (User id 1078,
 * company 1, already has a password set) to a new demo Employee record, so
 * it can be used to check the Announcements module end-to-end (list, popup,
 * read receipts, Celebrations widget).
 */
import { readFileSync } from "node:fs";
for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}
const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

const userId = 1078; // demo1employee@gmail.com
const companyId = 1;
const employeeCode = "DEMO01";

const existing = await prisma.employee.findFirst({ where: { userId } });
if (existing) {
  console.log("Already linked to employee:", existing.id, existing.employeeCode);
  await prisma.$disconnect();
  process.exit(0);
}

// Copy org refs from a real employee's current JobInfo, same approach as
// create-admin-employee.mjs, so shift/department-dependent screens don't choke.
const ref = await prisma.jobInfo.findFirst({
  where: { employee: { companyId } },
  orderBy: { id: "desc" },
  select: { departmentId: true, designationId: true, employeeTypeId: true, unitId: true, shiftMasterId: true },
});
console.log("Org refs copied:", JSON.stringify(ref));

const emp = await prisma.employee.create({
  data: {
    companyId,
    userId,
    employeeCode,
    firstName: "Demo",
    lastName: "Employee",
    status: "active",
    isActive: true,
  },
});
console.log("Created employee:", emp.id, emp.employeeCode);

const today = new Date();
const joinDate = new Date(today.getFullYear() - 2, today.getMonth(), today.getDate());

if (ref) {
  await prisma.jobInfo.create({
    data: {
      employeeId: emp.id,
      departmentId: ref.departmentId,
      designationId: ref.designationId,
      employeeTypeId: ref.employeeTypeId,
      unitId: ref.unitId,
      shiftMasterId: ref.shiftMasterId,
      joinDate,
      effectiveFrom: joinDate,
      effectiveTo: null,
      esiApplicable: false,
      professionalTaxApplicable: false,
      pfApplicable: true,
      overtimeAllowed: false,
    },
  });
  console.log("Created JobInfo (joinDate", joinDate.toISOString().slice(0, 10), "— a 2-year work anniversary lands within the Celebrations window if today is within 7 days of it)");
}

// Birthday 2 days from today, so the Celebrations widget has something to show out of the box.
const dob = new Date(1995, today.getMonth(), today.getDate() + 2);
await prisma.personalDetails.create({
  data: { employeeId: emp.id, dateOfBirth: dob },
});
console.log("Created PersonalDetails with dateOfBirth", dob.toISOString().slice(0, 10));

await prisma.$disconnect();
