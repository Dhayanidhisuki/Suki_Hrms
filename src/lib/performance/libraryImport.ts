/**
 * Imports industry role packs (src/lib/performance/industryLibrary.ts) into a
 * company's KRA / KPI masters and builds one Active goal template per role.
 * Idempotent: a KRA, KPI or template whose code already exists is reused /
 * skipped, never overwritten — so re-running after editing targets is safe.
 */

import { prisma } from '@/lib/prisma';
import { ROLE_PACKS, type RolePack } from './industryLibrary';
import { CUSTOM_PREFIX, customPacks } from './libraryPacks';

const INDUSTRY_LABEL: Record<string, string> = { MANUFACTURING: 'Manufacturing', IT: 'IT', OTHER: 'Custom' };

/** KRAs from the library are effective from this date so any cycle can use them. */
const LIBRARY_EFFECTIVE_FROM = new Date('2020-01-01T00:00:00.000Z');

export interface ImportSummary {
  packs: number;
  krasCreated: number;
  kpisCreated: number;
  templatesCreated: number;
  skipped: string[];
}

export async function libraryStatus(companyId: number, extra: RolePack[] = []) {
  const all = [...ROLE_PACKS, ...extra];
  const codes = all.map((p) => p.templateCode);
  const templates = await prisma.goalTemplate.findMany({
    where: { companyId, code: { in: codes } },
    select: { code: true, status: true, id: true },
  });
  const byCode = new Map(templates.map((t) => [t.code, t]));
  return all.map((p) => ({ key: p.key, templateCode: p.templateCode, imported: byCode.get(p.templateCode) ?? null }));
}

export async function importRolePacks(companyId: number, userId: number | null, keys: string[]): Promise<ImportSummary> {
  // Built-in packs plus this company's own packs (keys "custom-<id>").
  const own = keys.some((k) => k.startsWith(CUSTOM_PREFIX)) ? (await customPacks(companyId)).map((c) => c.pack) : [];
  const packs = [...ROLE_PACKS, ...own].filter((p) => keys.includes(p.key));
  const summary: ImportSummary = { packs: packs.length, krasCreated: 0, kpisCreated: 0, templatesCreated: 0, skipped: [] };
  for (const pack of packs) await importPack(companyId, userId, pack, summary);
  return summary;
}

async function importPack(companyId: number, userId: number | null, pack: RolePack, summary: ImportSummary) {
  await prisma.$transaction(async (tx) => {
    const lines: Array<{ kraId: number; weightage: number; kraCode: string; kraName: string; kraCategory: string; kpis: Array<{ kpiId: number; description: string; measurementType: string; unit: string; target: number; weightage: number; frequency: string }> }> = [];

    for (const kra of pack.kras) {
      let kraRow = await tx.kra.findFirst({ where: { companyId, code: kra.code }, select: { id: true } });
      if (!kraRow) {
        kraRow = await tx.kra.create({
          data: {
            companyId,
            code: kra.code,
            name: kra.name,
            description: kra.description,
            jobRole: pack.role,
            category: kra.category,
            defaultWeightage: kra.weightage,
            status: 'ACTIVE',
            effectiveFrom: LIBRARY_EFFECTIVE_FROM,
          },
          select: { id: true },
        });
        summary.krasCreated += 1;
      }

      const kpiLines = [];
      for (const kpi of kra.kpis) {
        let kpiRow = await tx.kpi.findFirst({
          where: { companyId, code: kpi.code },
          select: { id: true, kraId: true, description: true, measurementType: true, unit: true, target: true, frequency: true },
        });
        if (!kpiRow) {
          kpiRow = await tx.kpi.create({
            data: {
              companyId,
              kraId: kraRow.id,
              code: kpi.code,
              name: kpi.name,
              description: kpi.description,
              measurementType: kpi.measurementType,
              unit: kpi.unit,
              target: kpi.target,
              weightage: kpi.weightage,
              frequency: kpi.frequency,
              dataSource: kpi.dataSource,
              aggregation: kpi.aggregation,
              status: 'ACTIVE',
            },
            select: { id: true, kraId: true, description: true, measurementType: true, unit: true, target: true, frequency: true },
          });
          summary.kpisCreated += 1;
        } else if (kpiRow.kraId !== kraRow.id) {
          // Same code already used under another KRA — leave both alone, skip from this template.
          summary.skipped.push(`${kpi.code} (belongs to another KRA)`);
          continue;
        }
        // Existing KPI rows keep their (possibly edited) values; the template snapshots them.
        kpiLines.push({
          kpiId: kpiRow.id,
          description: kpiRow.description,
          measurementType: kpiRow.measurementType,
          unit: kpiRow.unit,
          target: Number(kpiRow.target),
          weightage: kpi.weightage,
          frequency: kpiRow.frequency,
        });
      }
      lines.push({ kraId: kraRow.id, weightage: kra.weightage, kraCode: kra.code, kraName: kra.name, kraCategory: kra.category, kpis: kpiLines });
    }

    const existingTemplate = await tx.goalTemplate.findFirst({ where: { companyId, code: pack.templateCode }, select: { id: true } });
    if (existingTemplate) {
      summary.skipped.push(`${pack.templateCode} (template already exists)`);
      return;
    }
    // Only create a template whose weights still add up (a skipped KPI would break Model A).
    const balanced = lines.every((l) => l.kpis.length > 0 && Math.abs(l.kpis.reduce((s, p) => s + p.weightage, 0) - 100) < 0.01);
    if (!balanced) {
      summary.skipped.push(`${pack.templateCode} (KPI weights no longer add up to 100 — build it by hand)`);
      return;
    }
    await tx.goalTemplate.create({
      data: {
        companyId,
        code: pack.templateCode,
        name: `${pack.role} — ${INDUSTRY_LABEL[pack.industry] ?? pack.industry}`,
        description: pack.description,
        jobRole: pack.role,
        status: 'ACTIVE',
        createdByUserId: userId,
        kras: {
          create: lines.map((l) => ({
            kraId: l.kraId,
            weightage: l.weightage,
            kraCode: l.kraCode,
            kraName: l.kraName,
            kraCategory: l.kraCategory,
            kpis: { create: l.kpis },
          })),
        },
      },
    });
    summary.templatesCreated += 1;
  }, { timeout: 60_000 });
}
