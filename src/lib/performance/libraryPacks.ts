/**
 * Company-defined KPI library role packs (KpiLibraryPack) — validated to the
 * same rules as the built-in packs (Model A weights, valid measurement types,
 * targets) and turned into RolePack objects so the importer treats both alike.
 */

import { prisma } from '@/lib/prisma';
import { MEASUREMENT_FREQUENCIES, MEASUREMENT_TYPES, validateTargetForType, type MeasurementFrequency, type MeasurementType } from './measurement';
import { KPI_AGGREGATIONS, ROLE_PACKS, type KpiAggregation, type LibraryKra, type RolePack } from './industryLibrary';

export const PACK_INDUSTRIES = ['MANUFACTURING', 'IT', 'OTHER'] as const;
export const CUSTOM_PREFIX = 'custom-';

const s = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const code = (v: unknown) => s(v, 30).toUpperCase().replace(/[^A-Z0-9_-]/g, '-');

export interface PackInput {
  industry: (typeof PACK_INDUSTRIES)[number];
  role: string;
  description: string | null;
  templateCode: string;
  kras: LibraryKra[];
}

/** Validates a pack body from the editor. Returns the clean pack or the first problem found. */
export function validatePack(body: unknown): { data: PackInput } | { error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const role = s(b.role, 150);
  if (!role) return { error: 'Role name is required' };
  const industry = String(b.industry ?? '').toUpperCase();
  if (!(PACK_INDUSTRIES as readonly string[]).includes(industry)) return { error: 'Choose Manufacturing, IT or Other' };
  const templateCode = code(b.templateCode);
  if (!templateCode) return { error: 'Template code is required' };
  if (ROLE_PACKS.some((p) => p.templateCode === templateCode)) return { error: `${templateCode} belongs to a built-in pack — use another template code` };

  const krasIn = Array.isArray(b.kras) ? b.kras : [];
  if (krasIn.length === 0) return { error: 'Add at least one KRA' };
  const kras: LibraryKra[] = [];
  const seenKra = new Set<string>();
  const seenKpi = new Set<string>();
  for (const [i, raw] of krasIn.entries()) {
    const k = (raw ?? {}) as Record<string, unknown>;
    const kc = code(k.code);
    const kn = s(k.name, 150);
    if (!kc || !kn) return { error: `KRA ${i + 1} needs a code and a name` };
    if (seenKra.has(kc)) return { error: `KRA code ${kc} is used twice` };
    seenKra.add(kc);
    const weightage = Number(k.weightage);
    if (!(weightage > 0 && weightage <= 100)) return { error: `KRA ${kn}: weight must be between 1 and 100` };
    const kpisIn = Array.isArray(k.kpis) ? k.kpis : [];
    if (kpisIn.length === 0) return { error: `KRA ${kn} needs at least one KPI` };
    const kpis = [];
    for (const [j, rawKpi] of kpisIn.entries()) {
      const p = (rawKpi ?? {}) as Record<string, unknown>;
      const pc = code(p.code);
      const pn = s(p.name, 150);
      if (!pc || !pn) return { error: `${kn}: KPI ${j + 1} needs a code and a name` };
      if (seenKpi.has(pc)) return { error: `KPI code ${pc} is used twice` };
      seenKpi.add(pc);
      const type = String(p.measurementType ?? '') as MeasurementType;
      if (!(MEASUREMENT_TYPES as readonly string[]).includes(type)) return { error: `${pn}: choose higher is better, lower is better or rating 1-5` };
      const unit = type === 'RATING_1_5' ? 'Rating' : s(p.unit, 30);
      if (!unit) return { error: `${pn}: unit is required (e.g. %, Hours, Count)` };
      const target = Number(p.target);
      const targetErr = validateTargetForType(type, target);
      if (targetErr) return { error: `${pn}: ${targetErr}` };
      const w = Number(p.weightage);
      if (!(w > 0 && w <= 100)) return { error: `${pn}: weight must be between 1 and 100` };
      const frequency = String(p.frequency ?? 'MONTHLY') as MeasurementFrequency;
      if (!(MEASUREMENT_FREQUENCIES as readonly string[]).includes(frequency)) return { error: `${pn}: unknown frequency` };
      const aggregation = String(p.aggregation ?? 'AVERAGE') as KpiAggregation;
      if (!(KPI_AGGREGATIONS as readonly string[]).includes(aggregation)) return { error: `${pn}: unknown monthly roll-up` };
      kpis.push({
        code: pc, name: pn, description: s(p.description, 1000) || pn, measurementType: type, unit, target,
        weightage: w, frequency, aggregation, dataSource: s(p.dataSource, 150),
      });
    }
    const kpiTotal = kpis.reduce((sum, x) => sum + x.weightage, 0);
    if (Math.abs(kpiTotal - 100) > 0.01) return { error: `KRA ${kn}: KPI weights add up to ${kpiTotal}, they must total 100` };
    kras.push({ code: kc, name: kn, description: s(k.description, 1000) || kn, category: s(k.category, 50) || 'General', weightage, kpis });
  }
  const kraTotal = kras.reduce((sum, x) => sum + x.weightage, 0);
  if (Math.abs(kraTotal - 100) > 0.01) return { error: `KRA weights add up to ${kraTotal}, they must total 100` };

  return { data: { industry: industry as PackInput['industry'], role, description: s(b.description, 1000) || null, templateCode, kras } };
}

export function packFromRow(row: { id: number; industry: string; role: string; description: string | null; templateCode: string; definitionJson: string }): RolePack {
  let kras: LibraryKra[] = [];
  try { kras = JSON.parse(row.definitionJson); } catch { kras = []; }
  return {
    key: `${CUSTOM_PREFIX}${row.id}`,
    industry: row.industry as RolePack['industry'],
    role: row.role,
    description: row.description ?? '',
    templateCode: row.templateCode,
    kras,
  };
}

export async function customPacks(companyId: number) {
  const rows = await prisma.kpiLibraryPack.findMany({ where: { companyId, deletedAt: null }, orderBy: { role: 'asc' } });
  return rows.map((r) => ({ id: r.id, pack: packFromRow(r) }));
}
