/**
 * Completes the Score & Weightage master so every interview level can actually
 * be scored (BRD masters §4):
 *
 *   - Levels with no scorecard at all (LEVEL_1, LEVEL_2, L4, and the missing
 *     criteria on L3 / LEVEL_3) get a config row for each generic criterion of
 *     their Interview Type (department/designation left blank = applies to all).
 *   - Config rows whose weightage is 0 get a real weightage: the criteria
 *     master's weightage, scaled so the criteria of one level add up to 100.
 *
 * It never changes a row whose weightage an admin already set, never deletes
 * anything, and skips a level + criteria pair that already has a generic config.
 *
 *   npx tsx scripts/fix-recruitment-score-configs.ts            → dry run
 *   npx tsx scripts/fix-recruitment-score-configs.ts --apply    → writes
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');

/** Passing score for a level that has no minimum of its own, by interview type. */
const DEFAULT_PASS: Record<string, number> = { HR: 60, TECHNICAL: 70, MANAGERIAL: 65 };

async function main() {
  const levels = await prisma.interviewLevel.findMany({
    where: { isActive: true, deletedAt: null },
    include: { interviewType: { select: { typeCode: true } } },
    orderBy: { id: 'asc' },
  });
  const criteria = await prisma.interviewCriteria.findMany({
    where: { isActive: true, deletedAt: null, departmentId: null, designationId: null },
  });
  const configs = await prisma.interviewScoreConfig.findMany({ where: { departmentId: null, designationId: null } });
  const usedCodes = new Set((await prisma.interviewScoreConfig.findMany({ select: { configCode: true } })).map((c) => c.configCode));

  let created = 0;
  let reweighted = 0;

  for (const level of levels) {
    const applicable = criteria.filter(
      (c) => c.interviewTypeId === level.interviewTypeId && (c.interviewLevelId == null || c.interviewLevelId === level.id),
    );
    if (applicable.length === 0) { console.log(`skip   ${level.levelCode}: no generic criteria for its interview type`); continue; }

    const totalWeight = applicable.reduce((s, c) => s + Number(c.weightage), 0);
    const weightOf = (c: (typeof applicable)[number]) =>
      totalWeight > 0 ? Math.round((Number(c.weightage) / totalWeight) * 10000) / 100 : Math.round(10000 / applicable.length) / 100;
    const pass = level.minPassingScore != null ? Number(level.minPassingScore) : DEFAULT_PASS[level.interviewType.typeCode] ?? 60;

    for (const c of applicable) {
      const existing = configs.find((x) => x.interviewLevelId === level.id && x.interviewTypeId === level.interviewTypeId && x.criteriaId === c.id);
      const weight = weightOf(c);
      if (existing) {
        if (Number(existing.weightage) === 0) {
          console.log(`${apply ? 'update' : 'would update'} ${existing.configCode}: weightage 0 → ${weight}`);
          reweighted += 1;
          if (apply) await prisma.interviewScoreConfig.update({ where: { id: existing.id }, data: { weightage: weight } });
        }
        continue;
      }
      let code = `SC_${level.levelCode}_${c.criteriaCode}`.slice(0, 20);
      while (usedCodes.has(code)) code = (code.slice(0, 19) + 'X');
      usedCodes.add(code);
      console.log(`${apply ? 'create' : 'would create'} ${code}: ${level.levelCode} / ${c.criteriaCode} weight ${weight}, pass ${pass}`);
      created += 1;
      if (apply) {
        await prisma.interviewScoreConfig.create({
          data: {
            configCode: code,
            interviewLevelId: level.id,
            interviewTypeId: level.interviewTypeId,
            criteriaId: c.id,
            maxScore: Number(c.maxScore),
            minScore: Number(c.minScore),
            weightage: weight,
            passingScore: pass,
            ratingScale: c.scoreType || '10',
          },
        });
      }
    }
  }

  console.log(`\n${apply ? 'Created' : 'Would create'} ${created} config(s); ${apply ? 'reweighted' : 'would reweight'} ${reweighted}.${apply ? '' : ' Re-run with --apply to write them.'}`);
}

main().finally(() => prisma.$disconnect());
