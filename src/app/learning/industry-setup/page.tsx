/**
 * Learning — Industry Setup. One-click starter content for Manufacturing
 * (AS9100 / IATF) and IT companies: the skill-level scale, a skill library per
 * department (attached to your departments as requirements so the Skill Matrix
 * shows gaps), mandatory / recurring trainings with validity, and the yearly
 * learning-hours target. Idempotent — anything whose code exists is kept.
 * Research: docs/LEARNING_INDUSTRY_ENHANCEMENT_2026-11-16.md.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Factory, Laptop } from 'lucide-react';
import { Alert, Button, Checkbox, PageHeader, SectionCard, Spinner, StatusBadge, useConfirm } from '@/components/ui';

type Industry = 'MANUFACTURING' | 'IT';
interface Track { key: string; label: string; departmentHint: string; requiredLevel: number; skills: Array<{ code: string; name: string; category: string }>; imported: number }
interface Program { code: string; name: string; type: string; audience: string; durationHours: number; validityMonths: number | null; isMandatory: boolean; certificationRequired: boolean; imported: boolean }
interface Preset {
  industry: Industry; label: string; summary: string; levels: Array<{ levelNumber: number; name: string; description: string }>;
  qualifiedLevel: number; trainerLevel: number; coverageTarget: number; hoursPerYear: number; tracks: Track[]; programs: Program[];
}
interface Resp {
  presets: Preset[];
  companyLevels: Array<{ levelNumber: number; name: string }>;
  departments: Array<{ id: number; name: string }>;
  policy: { name: string; minTrainingHoursPerYear: number | null } | null;
}

const ICON = { MANUFACTURING: Factory, IT: Laptop } as const;

export default function LearningIndustrySetupPage() {
  const [data, setData] = useState<Resp | null>(null);
  const [industry, setIndustry] = useState<Industry>('MANUFACTURING');
  // User's department choices per track; tracks not chosen fall back to the name match below.
  const [deptOverrides, setDeptOverrides] = useState<Record<string, string>>({});
  const [setHours, setSetHours] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { confirm } = useConfirm();

  const load = useCallback(async () => {
    const res = await fetch('/api/learning-automation/library');
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setError(body.error ?? 'Failed to load'); return; }
    setData(body);
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const preset = data?.presets.find((p) => p.industry === industry) ?? null;

  // Pre-select the department whose name matches each track's hint, unless the user picked one.
  const deptMap = useMemo(() => {
    const next: Record<string, string> = {};
    if (!preset || !data) return next;
    for (const t of preset.tracks) {
      const hint = t.departmentHint.toLowerCase();
      const names = data.departments.map((d) => ({ d, n: d.name.toLowerCase() }));
      const match = !hint ? undefined
        : (names.find((x) => x.n === hint) ?? names.find((x) => x.n.startsWith(hint)) ?? names.find((x) => x.n.includes(hint)))?.d;
      next[t.key] = deptOverrides[t.key] ?? (match ? String(match.id) : '');
    }
    return next;
  }, [preset, data, deptOverrides]);

  const totals = useMemo(() => preset ? {
    skills: preset.tracks.reduce((s, t) => s + t.skills.length, 0),
    importedSkills: preset.tracks.reduce((s, t) => s + t.imported, 0),
    programs: preset.programs.length,
    importedPrograms: preset.programs.filter((p) => p.imported).length,
  } : null, [preset]);

  const runImport = async () => {
    if (!preset) return;
    const mapped = preset.tracks.filter((t) => deptMap[t.key]).length;
    const ok = await confirm({
      title: `Import ${preset.label} learning setup`,
      message: `Create ${totals?.skills} skills (${mapped} track(s) attached to your departments as requirements), ${totals?.programs} training programs with validity, ${data?.companyLevels.length ? 'keep your existing level scale' : `the ${preset.levels.length}-level scale`}${setHours && data?.policy ? `, and set the yearly target to ${preset.hoursPerYear} hours` : ''}? Anything that already exists is kept.`,
      confirmLabel: 'Import',
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      const departmentMap: Record<string, number | null> = {};
      for (const t of preset.tracks) departmentMap[t.key] = deptMap[t.key] ? Number(deptMap[t.key]) : null;
      const res = await fetch('/api/learning-automation/library', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ industry, departmentMap, setHoursTarget: setHours }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Import failed');
      setNotice(
        `${preset.label} setup imported: ${body.skillsCreated} skills, ${body.requirementsCreated} department requirements, ${body.programsCreated} training programs` +
        (body.levelsCreated ? `, ${body.levelsCreated} skill levels` : ' (your existing level scale was kept)') +
        (body.hoursTargetSet ? `, learning-hours target ${body.hoursTargetSet} h/year` : '') +
        '. Next: rate people in the Skill Matrix, then use "Create training needs" for the gaps.',
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Industry Setup"
        description="Starter skill library, level scale, mandatory trainings and hours target for Manufacturing or IT. Import, then adjust in the masters."
      />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {!data ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {data.presets.map((p) => {
              const Icon = ICON[p.industry];
              return (
                <Button key={p.industry} variant={industry === p.industry ? 'primary' : 'secondary'} onClick={() => { setIndustry(p.industry); setDeptOverrides({}); }}>
                  <Icon className="mr-1.5 h-4 w-4" /> {p.label}
                </Button>
              );
            })}
          </div>

          {preset && (
            <>
              <SectionCard title={`${preset.label} — what you get`} description={preset.summary}>
                <div className="grid gap-3 sm:grid-cols-4">
                  {[
                    { label: 'Skills', value: `${totals?.importedSkills} / ${totals?.skills} imported` },
                    { label: 'Training programs', value: `${totals?.importedPrograms} / ${totals?.programs} imported` },
                    { label: 'Coverage target', value: `${preset.coverageTarget} qualified per skill` },
                    { label: 'Learning hours', value: `${preset.hoursPerYear} h / year${data.policy?.minTrainingHoursPerYear ? ` (now ${data.policy.minTrainingHoursPerYear})` : ''}` },
                  ].map((t) => (
                    <div key={t.label} className="rounded-lg border p-2.5" style={{ borderColor: 'var(--border-main)' }}>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{t.label}</div>
                      <div className="mt-0.5 text-sm font-semibold">{t.value}</div>
                    </div>
                  ))}
                </div>
              </SectionCard>

              <SectionCard
                title="Skill level scale"
                description={data.companyLevels.length
                  ? `You already have a scale (${data.companyLevels.map((l) => `${l.levelNumber} ${l.name}`).join(', ')}) — it is kept; requirements use level ${preset.qualifiedLevel} as "qualified".`
                  : 'No scale yet — this one is created on import.'}
              >
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                  {preset.levels.map((l) => (
                    <div key={l.levelNumber} className="rounded-lg border p-2.5 text-xs" style={{ borderColor: 'var(--border-main)' }}>
                      <div className="font-semibold">{l.levelNumber} · {l.name}</div>
                      <div className="mt-0.5" style={{ color: 'var(--text-muted)' }}>{l.description}</div>
                    </div>
                  ))}
                </div>
              </SectionCard>

              <SectionCard title="Skill library by department" description="Pick which of your departments each track applies to. Its skills become requirements at the qualified level, so the Skill Matrix shows gaps for those employees. Leave blank to create the skills only.">
                <div className="space-y-2">
                  {preset.tracks.map((t) => (
                    <div key={t.key} className="rounded-lg border p-2.5" style={{ borderColor: 'var(--border-main)' }}>
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium">{t.label} <span className="text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>· required level {t.requiredLevel}</span></div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{t.skills.map((s) => s.name).join(' · ')}</div>
                        </div>
                        {t.imported > 0 && <StatusBadge tone="success" dot>{t.imported}/{t.skills.length} imported</StatusBadge>}
                        <select
                          className="form-control w-52"
                          value={deptMap[t.key] ?? ''}
                          onChange={(e) => setDeptOverrides((m) => ({ ...m, [t.key]: e.target.value }))}
                        >
                          <option value="">— Skills only —</option>
                          {data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              </SectionCard>

              <SectionCard title="Mandatory & recurring trainings" description="Created as training programs. Validity drives certificate expiry, and expiry raises a re-training need automatically.">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs" style={{ color: 'var(--text-muted)' }}>
                        <th className="px-2 py-1.5 font-medium">Training</th>
                        <th className="px-2 py-1.5 font-medium">Type</th>
                        <th className="px-2 py-1.5 font-medium">Audience</th>
                        <th className="px-2 py-1.5 font-medium">Hours</th>
                        <th className="px-2 py-1.5 font-medium">Valid for</th>
                        <th className="px-2 py-1.5 font-medium" />
                      </tr>
                    </thead>
                    <tbody>
                      {preset.programs.map((p) => (
                        <tr key={p.code} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                          <td className="px-2 py-1.5">{p.name}{p.isMandatory && <StatusBadge tone="warning" className="ml-2">Mandatory</StatusBadge>}</td>
                          <td className="px-2 py-1.5 text-xs">{p.type}</td>
                          <td className="px-2 py-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>{p.audience}</td>
                          <td className="px-2 py-1.5 tabular-nums">{p.durationHours}</td>
                          <td className="px-2 py-1.5 text-xs">{p.validityMonths ? `${p.validityMonths} months` : 'Once'}</td>
                          <td className="px-2 py-1.5">{p.imported ? <StatusBadge tone="success" dot>Imported</StatusBadge> : null}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </SectionCard>

              <div className="flex flex-wrap items-center gap-3">
                {data.policy && (
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={setHours} onChange={(c) => setSetHours(c)} />
                    Set the training policy “{data.policy.name}” to {preset.hoursPerYear} learning hours per employee per year
                  </label>
                )}
                <Button variant="primary" className="ml-auto" disabled={busy} onClick={() => void runImport()}>
                  {busy ? 'Importing…' : `Import ${preset.label} setup`}
                </Button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
