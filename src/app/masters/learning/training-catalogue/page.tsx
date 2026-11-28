'use client';

/**
 * Training Catalogue (Masters → Learning): every training in one list — online
 * courses and classroom programs — with the skill it builds and its level step
 * (from → to). The step is how a skill gap finds its training: an L1 welder
 * with an L3 requirement is offered "TIG basics L1 → L2", then "TIG advanced
 * L2 → L3". Content is still built where it lives (online lessons in Online
 * Courses, classroom details in Classroom Setup → Programs).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, MonitorPlay, Presentation } from 'lucide-react';
import { saveError, Alert, Button, DataTable, FormModal, KPICard, KPIGrid, PageHeader, StatusBadge, type Column, type FieldDef } from '@/components/ui';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';

interface Item {
  key: string; type: 'ONLINE' | 'CLASSROOM'; id: number; code: string | null; title: string; category: string | null;
  status: string; length: string | null; mandatory: boolean; lessons: number | null; learners: number | null;
  skillId: number | null; fromLevelId: number | null; toLevelId: number | null;
}
interface Level { id: number; levelNumber: number; name: string }

export default function TrainingCataloguePage() {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [skills, setSkills] = useState<Array<{ id: number; name: string; practicalSignOff: boolean }>>([]);
  const [levels, setLevels] = useState<Level[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Item | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/training-catalogue');
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Could not load the catalogue');
      setItems(body.items ?? []);
      setSkills(body.skills ?? []);
      setLevels(body.levels ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load');
    } finally {
      setLoading(false);
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const skillName = useMemo(() => new Map(skills.map((s) => [s.id, s.name])), [skills]);
  const level = useMemo(() => new Map(levels.map((l) => [l.id, l])), [levels]);
  const filters = useMemo<FilterDef<Item>[]>(() => [
    { key: 'type', label: 'Types', get: (r) => r.type, format: (v) => (v === 'ONLINE' ? 'Online course' : 'Classroom') },
    { key: 'skill', label: 'Skills', get: (r) => (r.skillId ? skillName.get(r.skillId) ?? '' : 'No skill') },
  ], [skillName]);
  const f = useTableFilters(items, filters);

  const step = (r: Item) => {
    if (!r.skillId) return <span style={{ color: 'var(--color-warning)' }}>Not linked to a skill</span>;
    const from = r.fromLevelId ? level.get(r.fromLevelId) : null;
    const to = r.toLevelId ? level.get(r.toLevelId) : null;
    return (
      <span className="inline-flex items-center gap-1 tabular-nums">
        {from ? `L${from.levelNumber}` : 'Any'} <ArrowRight className="h-3 w-3" aria-hidden /> {to ? `L${to.levelNumber}` : '—'}
      </span>
    );
  };

  const columns: Column<Item>[] = [
    {
      key: 'type', label: 'Type', sortable: true, sortValue: (r) => (r.type === 'ONLINE' ? 'Online' : 'Classroom'),
      render: (r) => r.type === 'ONLINE'
        ? <span className="inline-flex items-center gap-1.5"><MonitorPlay className="h-4 w-4" style={{ color: 'var(--primary)' }} aria-hidden />Online</span>
        : <span className="inline-flex items-center gap-1.5"><Presentation className="h-4 w-4" style={{ color: 'var(--color-warning)' }} aria-hidden />Classroom</span>,
    },
    {
      key: 'title', label: 'Training', sortable: true, sortValue: (r) => `${r.title} ${r.code ?? ''} ${r.category ?? ''}`,
      render: (r) => <div><div className="font-medium">{r.title}</div><div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{[r.code, r.category, r.length, r.lessons != null ? `${r.lessons} lessons` : null].filter(Boolean).join(' · ')}</div></div>,
    },
    { key: 'skillId', label: 'Builds skill', sortable: true, sortValue: (r) => (r.skillId ? skillName.get(r.skillId) ?? '' : ''), render: (r) => (r.skillId ? skillName.get(r.skillId) : '—') },
    { key: 'step', label: 'Level step', render: step },
    {
      key: 'status', label: 'Status',
      render: (r) => <StatusBadge tone={r.status === 'PUBLISHED' || r.status === 'ACTIVE' ? 'success' : 'neutral'} dot>{r.status.charAt(0) + r.status.slice(1).toLowerCase()}</StatusBadge>,
    },
  ];

  const fields: FieldDef[] = [
    { name: 'skillId', label: 'Skill it builds', type: 'select', required: true, span: 'full', options: [{ label: '— Choose —', value: 0 }, ...skills.map((s) => ({ label: s.name, value: s.id }))], info: 'The skill this training improves. Example: "TIG basics" builds the skill TIG Welding. A training not linked to a skill is never offered for a skill gap.' },
    { name: 'fromLevelId', label: 'For employees at level', type: 'select', options: [{ label: 'Any level', value: 0 }, ...levels.map((l) => ({ label: `${l.levelNumber} · ${l.name}`, value: l.id }))], helpText: 'The level this training starts from.', info: 'Who this training is meant for. Example: Level 1 for a beginners\' course. Choose "Any level" if anyone can take it.' },
    { name: 'toLevelId', label: 'Takes them to level', type: 'select', required: true, options: [{ label: '— Choose —', value: 0 }, ...levels.map((l) => ({ label: `${l.levelNumber} · ${l.name}`, value: l.id }))], helpText: 'With Score Bands, a higher score can reach a higher level.', info: 'The level an employee should reach after finishing it. Example: L1 → L2. A gap is matched to the training that starts at or below the person\'s level and takes the smallest step up.' },
  ];

  const save = async (values: Record<string, string | number | boolean>) => {
    if (!editing) return;
    const res = await fetch('/api/training-catalogue', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: editing.type, id: editing.id, skillId: values.skillId, fromLevelId: values.fromLevelId, toLevelId: values.toLevelId }),
    });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setEditing(null);
    await load();
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Masters · Learning"
        title="Training Catalogue"
        description="Every training — online and classroom — with the skill it builds and the level step it covers. A skill gap is matched to trainings by this step."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => router.push('/masters/learning/programs')}><Presentation className="h-4 w-4" /> + Classroom program</Button>
            <Button variant="primary" onClick={() => router.push('/learning/courses')}><MonitorPlay className="h-4 w-4" /> + Online course</Button>
          </div>
        }
      />
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}
      <KPIGrid columns={4}>
        <KPICard label="Trainings" value={items.length} tone="info" />
        <KPICard label="Online" value={items.filter((i) => i.type === 'ONLINE').length} tone="accent" />
        <KPICard label="Classroom" value={items.filter((i) => i.type === 'CLASSROOM').length} tone="warning" />
        <KPICard label="Not linked to a skill" value={items.filter((i) => !i.skillId).length} tone="danger" />
      </KPIGrid>
      <DataTable
        variant="card"
        clientPaging
        columns={columns}
        data={f.filtered}
        loading={loading}
        filters={f.controls}
        rowKey={(r) => r.key}
        searchPlaceholder="Search trainings…"
        emptyMessage="No trainings yet. Add an online course or a classroom program."
        renderRowActions={(r) => (
          <div className="flex gap-1.5">
            <Button size="xs" variant="secondary" onClick={() => setEditing(r)}>Set level step</Button>
            <Button size="xs" variant="ghost" onClick={() => router.push(r.type === 'ONLINE' ? '/learning/courses' : '/masters/learning/programs')}>Open</Button>
          </div>
        )}
      />
      <FormModal
        title={editing ? `Level step — ${editing.title}` : 'Level step'}
        fields={fields}
        initialValues={editing ? { skillId: editing.skillId ?? 0, fromLevelId: editing.fromLevelId ?? 0, toLevelId: editing.toLevelId ?? 0 } : {}}
        isOpen={!!editing}
        onClose={() => setEditing(null)}
        onSubmit={save}
        submitLabel="Save"
        layout="two-column"
      />
    </div>
  );
}
