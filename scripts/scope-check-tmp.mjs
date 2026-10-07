import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}
const prisma = new PrismaClient();

const run = await prisma.payrollRun.findFirst({ where: { companyId: 1, year: 2026, month: 9 } });
console.log("PayrollRun:", JSON.stringify({ id: run?.id, status: run?.status, approvedAt: run?.approvedAt, calculatedAt: run?.calculatedAt }));

// The history snapshot of every DailyAttendance row this sync touched for September
const monthStart = new Date(Date.UTC(2026, 8, 1));
const monthEnd = new Date(Date.UTC(2026, 9, 1));

const histRows = await prisma.dailyAttendanceHistory.findMany({
  where: { date: { gte: monthStart, lt: monthEnd }, changedAt: { gte: new Date(Date.UTC(2026,9,7,5,0,0)) } },
  select: { employeeId: true, date: true, status: true, workingMinutes: true, otMinutesCalculated: true },
});
console.log("History snapshots (pre-sync values) for Sept touched by today's sync:", histRows.length);

const current = await prisma.dailyAttendance.findMany({
  where: { date: { gte: monthStart, lt: monthEnd } },
  select: { employeeId: true, date: true, status: true, workingMinutes: true, otMinutesCalculated: true },
});
const currentByKey = new Map(current.map(r => [`${r.employeeId}-${r.date.toISOString().slice(0,10)}`, r]));

let changedStatus = 0, changedWorking = 0, changedOt = 0;
const sampleChanges = [];
for (const h of histRows) {
  const key = `${h.employeeId}-${h.date.toISOString().slice(0,10)}`;
  const now = currentByKey.get(key);
  if (!now) continue;
  const statusDiff = h.status !== now.status;
  const workDiff = Math.abs(h.workingMinutes - now.workingMinutes) > 1;
  const otDiff = Math.abs((h.otMinutesCalculated||0) - (now.otMinutesCalculated||0)) > 1;
  if (statusDiff) changedStatus++;
  if (workDiff) changedWorking++;
  if (otDiff) changedOt++;
  if ((statusDiff || workDiff || otDiff) && sampleChanges.length < 15) {
    sampleChanges.push({ employeeId: h.employeeId, date: key, before: { status: h.status, work: h.workingMinutes, ot: h.otMinutesCalculated }, after: { status: now.status, work: now.workingMinutes, ot: now.otMinutesCalculated } });
  }
}
console.log({ totalHistoryRows: histRows.length, changedStatus, changedWorking, changedOt });
console.log("Sample changes:", JSON.stringify(sampleChanges, null, 2));

await prisma.$disconnect();
