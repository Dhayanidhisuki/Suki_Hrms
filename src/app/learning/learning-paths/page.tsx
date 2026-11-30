/**
 * Learning Paths — an ordered set of published courses assigned in one go
 * (e.g. "New CNC operator induction", "New developer onboarding"). Assigning a
 * path enrols each person in every course in it.
 *
 * 2026-11-30 (Suresh): a path can be filled from a skill + the level to reach —
 * that skill's published courses come in level order (src/lib/learning/pathFill.ts),
 * and every course shows its level step.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { saveError, Alert, Button, FormModal, InfoTip, KPICard, KPIGrid, PageHeader, PeriodFilter, SearchableSelect, SectionCard, Spinner, StatusBadge, StatusPillTabs, type BadgeTone, useConfirm } from '@/components/ui';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import { useReportPeriod } from '@/hooks/useReportPeriod';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { empId } from '@/lib/employeeId';
import { fillFromSkill, gapsText, levelStepText } from '@/lib/learning/pathFill';

interface PathCourse { courseId: number; sortOrder: number; course: { id: number; code: string; title: string; status: string; estimatedMinutes: number } }
interface Path { id: number; code: string; title: string; description: string | null; audience: string | null; status: string; createdAt?: string; courses: PathCourse[] }
interface Course {
  id: number; code: string; title: string; status: string; estimatedMinutes: number; category?: string | null;
  skillId: number | null; skillFromLevelId: number | null; skillLevelOnCompletionId: number | null;
  _count?: { modules: number; enrollments: number }; completedCount?: number;
}
interface Skill { id: number; name: string }
interface Level { id: number; levelNumber: number; name: string }

const TONE: Record<string, BadgeTone> = { DRAFT: 'neutral', PUBLISHED: 'success', ARCHIVED: 'danger' };
const PATH_STATUSES = ['PUBLISHED', 'DRAFT', 'ARCHIVED'];
const getPathStatus = (p: Path) => p.status;
const DATE_SCOPES = [{ value: 'all', label: 'All time' }, { value: 'period', label: 'Created in period' }];
/** An instant as the viewer's local calendar day ("YYYY-MM-DD"). */
const localDay = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export default function LearningPathsPage() {
  const [paths, setPaths] = useState<Path[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [departments, setDepartments] = useState<Array<{ id: number; name: string }>>([]);
  const [employees, setEmployees] = useState<Array<{ id: number; employeeCode: string; oldEmployeeCode: string | null; firstName: string; lastName: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<Path | null>(null);
  const [order, setOrder] = useState<number[]>([]);
  const [addCourse, setAddCourse] = useState('');
  const [assigning, setAssigning] = useState<Path | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [levels, setLevels] = useState<Level[]>([]);
  const [fillSkill, setFillSkill] = useState('');
  const [fillLevel, setFillLevel] = useState('');
  const [fillNote, setFillNote] = useState<string | null>(null);
  const { confirm } = useConfirm();

  const load = useCallback(async () => {
    setLoading(true);
    const [p, c, s, l] = await Promise.all([fetch('/api/learning-paths'), fetch('/api/courses'), fetch('/api/skills'), fetch('/api/skill-levels?limit=100')]);
    if (p.ok) setPaths((await p.json()).data ?? []); else setError((await p.json().catch(() => ({}))).error ?? 'Failed to load');
    if (c.ok) setCourses(((await c.json()).data ?? []).filter((x: Course) => x.status !== 'ARCHIVED'));
    if (s.ok) { const j = await s.json(); setSkills(Array.isArray(j) ? j : j.data ?? []); }
    if (l.ok) { const j = await l.json(); setLevels(Array.isArray(j) ? j : j.data ?? []); }
    setLoading(false);
  }, []);

  // ── Level steps: "React · L1 → L2" on every course, and fill-from-skill. ──
  const levelNum = useMemo(() => new Map(levels.map((l) => [l.id, l.levelNumber])), [levels]);
  const skillName = useMemo(() => new Map(skills.map((s) => [s.id, s.name])), [skills]);
  const courseMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const stepOf = useCallback((courseId: number): string | null => {
    const c = courseMap.get(courseId);
    if (!c?.skillId || c.skillLevelOnCompletionId == null) return null;
    const step = levelStepText(c.skillFromLevelId == null ? null : levelNum.get(c.skillFromLevelId) ?? null, levelNum.get(c.skillLevelOnCompletionId) ?? null);
    return step ? `${skillName.get(c.skillId) ?? 'Skill'} · ${step}` : null;
  }, [courseMap, levelNum, skillName]);
  /** Only skills some course teaches can fill a path. */
  const skillOptions = useMemo(() => {
    const taught = new Set(courses.filter((c) => c.skillId != null && c.status === 'PUBLISHED').map((c) => c.skillId));
    return skills.filter((s) => taught.has(s.id)).sort((a, b) => a.name.localeCompare(b.name)).map((s) => ({ label: s.name, value: s.id }));
  }, [courses, skills]);
  const levelOptions = useMemo(() => [...levels].sort((a, b) => a.levelNumber - b.levelNumber).map((l) => ({ label: `L${l.levelNumber} · ${l.name}`, value: l.levelNumber })), [levels]);
  /** The skill's courses up to the level, plus a line naming any level no course reaches. */
  const skillFill = useCallback((skillId: number, target: number) => {
    const r = fillFromSkill(courses, levels, skillId, target);
    const gap = gapsText(r.gaps);
    const name = skillName.get(skillId) ?? 'this skill';
    return { ...r, gapLine: gap ? `No published ${name} course yet takes learners to ${gap} — add one in Online Courses to close the gap.` : null };
  }, [courses, levels, skillName]);
  const fillPath = () => {
    const skillId = Number(fillSkill);
    const target = Number(fillLevel);
    if (!skillId || !target) return;
    const r = skillFill(skillId, target);
    const added = r.courseIds.filter((id) => !order.includes(id));
    setOrder((o) => [...o, ...added]);
    setFillNote(r.gapLine);
    setNotice(added.length
      ? `Added ${added.length} ${skillName.get(skillId)} course(s) up to Level ${target}, in level order. Save to keep them.`
      : r.courseIds.length ? 'Those courses are already in the path.' : `No published ${skillName.get(skillId)} course reaches Level ${target} or below.`);
  };
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    void (async () => {
      const [d, e] = await Promise.all([fetch('/api/masters/departments?limit=500'), fetch('/api/employees?limit=1000')]);
      if (d.ok) setDepartments((await d.json()).data ?? []);
      if (e.ok) setEmployees((await e.json()).data ?? []);
    })();
  }, []);

  const create = async (v: Record<string, string | number | boolean>) => {
    const { skillId: rawSkill, targetLevel: rawTarget, ...rest } = v;
    const skillId = Number(rawSkill);
    const target = Number(rawTarget);
    const fill = skillId && target ? skillFill(skillId, target) : null;
    const res = await fetch('/api/learning-paths', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...rest, ...(fill ? { courseIds: fill.courseIds } : {}) }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw saveError(body, 'Create failed');
    setCreateOpen(false);
    await load();
    setEditing(body);
    setOrder(((body.courses ?? []) as PathCourse[]).map((c) => c.courseId));
    setFillNote(fill?.gapLine ?? null);
    setNotice(fill && fill.courseIds.length
      ? `Path created with ${fill.courseIds.length} ${skillName.get(skillId)} course(s) up to Level ${target}, in level order — check them, then publish.`
      : 'Path created — add its courses in order, then publish.');
  };

  const save = async (status?: string) => {
    if (!editing) return;
    setError(null);
    const res = await fetch(`/api/learning-paths/${editing.id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ courseIds: order, ...(status ? { status } : {}) }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setError(body.error ?? 'Save failed'); return; }
    setEditing(body);
    setNotice(status === 'PUBLISHED' ? 'Path published — assign it to people or a department.' : 'Path saved.');
    await load();
  };

  const assign = async (v: Record<string, string | number | boolean>) => {
    if (!assigning) return;
    const ids = Array.isArray(v.employeeIds) ? (v.employeeIds as unknown as string[]).map(Number) : [];
    const res = await fetch(`/api/learning-paths/${assigning.id}/assign`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ employeeIds: ids, departmentId: v.departmentId ? Number(v.departmentId) : null, dueDate: v.dueDate || null }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw saveError(body, 'Assign failed');
    setAssigning(null);
    setNotice(`Assigned ${body.courses} course(s) to ${body.employees} employee(s): ${body.created} new enrolment(s), ${body.existing} already enrolled.`);
  };

  const archive = async (p: Path) => {
    if (!(await confirm({ title: 'Archive path', message: `Archive "${p.title}"? Existing enrolments stay.`, confirmLabel: 'Archive', tone: 'danger' }))) return;
    const res = await fetch(`/api/learning-paths/${p.id}`, { method: 'DELETE' });
    if (res.ok) { setNotice('Path archived.'); setEditing(null); await load(); }
  };

  // ── List filters: period (created date) → audience / course / size → status pills. ──
  const { period, setPeriod, from: periodFrom, to: periodTo, label: periodText } = useReportPeriod();
  const [dateScope, setDateScope] = usePersistedState<'all' | 'period'>('dateScope', 'all');
  const [courseFilter, setCourseFilter] = usePersistedState('courseFilter', '');
  const inPeriod = useMemo(
    () => (dateScope === 'all' ? paths : paths.filter((p) => { const d = localDay(p.createdAt); return d >= periodFrom && d <= periodTo; })),
    [paths, dateScope, periodFrom, periodTo],
  );
  const withCourse = useMemo(
    () => (courseFilter ? inPeriod.filter((p) => p.courses.some((c) => String(c.courseId) === courseFilter)) : inPeriod),
    [inPeriod, courseFilter],
  );
  const filterDefs = useMemo<FilterDef<Path>[]>(() => [
    { key: 'audience', label: 'Audiences', get: (p) => p.audience },
    { key: 'size', label: 'Path sizes', width: 'w-40', options: [
      { value: 'empty', label: 'No courses', test: (p) => p.courses.length === 0 },
      { value: 'short', label: '1–3 courses', test: (p) => p.courses.length >= 1 && p.courses.length <= 3 },
      { value: 'long', label: '4+ courses', test: (p) => p.courses.length >= 4 },
    ] },
  ], []);
  const tf = useTableFilters(withCourse, filterDefs, { showReset: false });
  const tabs = useStatusTabs(tf.filtered, getPathStatus, { statuses: PATH_STATUSES });
  const courseById = courseMap;
  const kpi = useMemo(() => {
    const list = tf.filtered;
    const ids = new Set(list.flatMap((p) => p.courses.map((c) => c.courseId)));
    let enrolled = 0;
    let done = 0;
    for (const id of ids) {
      const c = courseById.get(id);
      enrolled += c?._count?.enrollments ?? 0;
      done += c?.completedCount ?? 0;
    }
    return {
      published: list.filter((p) => p.status === 'PUBLISHED').length,
      draft: list.filter((p) => p.status === 'DRAFT').length,
      total: list.length,
      courses: ids.size,
      minutes: [...ids].reduce((s, id) => s + (courseById.get(id)?.estimatedMinutes ?? 0), 0),
      enrolled,
      done,
      pct: enrolled ? Math.round((done / enrolled) * 100) : 0,
    };
  }, [tf.filtered, courseById]);
  const pathCourseOptions = useMemo(() => {
    const seen = new Map<number, string>();
    for (const p of paths) for (const c of p.courses) seen.set(c.courseId, c.course.title);
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([id, title]) => ({ value: String(id), label: title }));
  }, [paths]);
  const resetCount = tf.activeCount + (courseFilter ? 1 : 0);

  const titleOf = (id: number) => courses.find((c) => c.id === id) ?? editing?.courses.find((c) => c.courseId === id)?.course;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Learning Paths"
        description={<>Ordered sets of courses — e.g. new-joiner induction or role onboarding — assigned in one go.<InfoTip text="Add published courses in the order they should be taken, publish the path, then assign it. Each person is enrolled in every course of the path." /></>}
        actions={editing ? <Button variant="ghost" onClick={() => setEditing(null)}>Back to list</Button> : <Button variant="primary" onClick={() => setCreateOpen(true)}>+ New Path</Button>}
      />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {editing && fillNote && <Alert tone="warning" onDismiss={() => setFillNote(null)}>{fillNote}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {editing ? (
        <SectionCard title={editing.title} description={[editing.code, editing.audience].filter(Boolean).join(' · ')} actions={<StatusBadge tone={TONE[editing.status] ?? 'neutral'} dot>{editing.status}</StatusBadge>}>
          <div className="space-y-2">
            {order.length === 0 && <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No courses yet.</p>}
            {order.map((cid, i) => {
              const c = titleOf(cid);
              const step = stepOf(cid);
              return (
                <div key={cid} className="flex items-center gap-2 rounded-lg border p-2 text-sm" style={{ borderColor: 'var(--border-main)' }}>
                  <span className="w-6 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>{i + 1}</span>
                  <span className="min-w-0 flex-1">{c ? `${c.title} (${c.estimatedMinutes} min)` : `Course #${cid}`}</span>
                  {step ? <StatusBadge tone="info">{step}</StatusBadge> : <span className="text-xs" style={{ color: 'var(--text-muted)' }}>No skill step</span>}
                  {c && c.status !== 'PUBLISHED' && <StatusBadge tone="warning">Not published</StatusBadge>}
                  <Button size="xs" variant="ghost" aria-label="Up" onClick={() => setOrder((o) => { const n = [...o]; if (i > 0) [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; })}><ArrowUp className="h-3.5 w-3.5" /></Button>
                  <Button size="xs" variant="ghost" aria-label="Down" onClick={() => setOrder((o) => { const n = [...o]; if (i < n.length - 1) [n[i + 1], n[i]] = [n[i], n[i + 1]]; return n; })}><ArrowDown className="h-3.5 w-3.5" /></Button>
                  <Button size="xs" variant="ghost" aria-label="Remove" onClick={() => setOrder((o) => o.filter((x) => x !== cid))}><Trash2 className="h-3.5 w-3.5" style={{ color: 'var(--color-danger)' }} /></Button>
                </div>
              );
            })}
            <div className="flex flex-wrap items-center gap-2">
              <select className="form-control w-full sm:w-80" value={addCourse} onChange={(e) => setAddCourse(e.target.value)} aria-label="Add a course">
                <option value="">— Add a course —</option>
                {courses.filter((c) => !order.includes(c.id)).map((c) => {
                  const step = stepOf(c.id);
                  return <option key={c.id} value={c.id}>{c.title}{step ? ` — ${step}` : ''}{c.status !== 'PUBLISHED' ? ' (draft)' : ''}</option>;
                })}
              </select>
              <Button variant="secondary" disabled={!addCourse} onClick={() => { setOrder((o) => [...o, Number(addCourse)]); setAddCourse(''); }}>Add</Button>
            </div>
            <div className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
              <p className="mb-2 flex items-center gap-1 text-sm font-medium">
                Fill from a skill
                <InfoTip text="Adds that skill's published courses up to the level you pick, lowest level first (e.g. React L1 → L2, then L2 → L3). Courses already in the path are skipped; use the arrows to reorder." />
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-full sm:w-56">
                  <SearchableSelect value={fillSkill} options={[{ value: '', label: '— Skill —' }, ...skillOptions]} onChange={(v) => setFillSkill(String(v))} placeholder="— Skill —" />
                </div>
                <select className="form-control w-full sm:w-44" value={fillLevel} onChange={(e) => setFillLevel(e.target.value)} aria-label="Level to reach">
                  <option value="">— Reach level —</option>
                  {levelOptions.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                </select>
                <Button variant="secondary" disabled={!fillSkill || !fillLevel} onClick={fillPath}>Fill courses</Button>
              </div>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => void save()}>Save</Button>
            {editing.status !== 'PUBLISHED' && <Button variant="primary" disabled={order.length === 0} onClick={() => void save('PUBLISHED')}>Save & publish</Button>}
            {editing.status === 'PUBLISHED' && <Button variant="primary" onClick={() => setAssigning(editing)}>Assign…</Button>}
            <Button variant="ghost" onClick={() => void archive(editing)}>Archive</Button>
          </div>
        </SectionCard>
      ) : loading ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : paths.length === 0 ? (
        <SectionCard title="No learning paths yet"><p className="text-sm" style={{ color: 'var(--text-muted)' }}>Create courses first, then click + New Path.</p></SectionCard>
      ) : (
        <>
        <KPIGrid columns={4}>
          <KPICard label="Published paths" value={kpi.published} tone="success" subtitle={`${kpi.draft} draft · ${kpi.total} shown`} />
          <KPICard label="Courses in paths" value={kpi.courses} tone="info" subtitle={`${Math.round(kpi.minutes / 60)} h of content`} />
          <KPICard label="Learners enrolled" value={kpi.enrolled} tone="accent" subtitle="Enrolments in these paths’ courses" />
          <KPICard label="Completion" value={`${kpi.pct}%`} tone="warning" subtitle={`${kpi.done} of ${kpi.enrolled} completed`} />
        </KPIGrid>
        <div className="flex flex-wrap items-center gap-3">
          <StatusPillTabs items={DATE_SCOPES} value={dateScope} onChange={(v) => setDateScope(v as 'all' | 'period')} idPrefix="path-date-scope" />
          <PeriodFilter value={period} onChange={setPeriod} disabled={dateScope === 'all'} />
          {dateScope === 'period' && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Paths created in {periodText}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-56">
            <SearchableSelect value={courseFilter} options={[{ value: '', label: 'All Courses' }, ...pathCourseOptions]} onChange={(v) => setCourseFilter(String(v))} placeholder="All Courses" />
          </div>
          {tf.controls}
          {resetCount > 0 && <ResetFiltersButton count={resetCount} onClick={() => { tf.reset(); setCourseFilter(''); }} />}
        </div>
        <StatusPillTabs items={tabs.items} value={tabs.value} onChange={tabs.setValue} idPrefix="path-status" />
        {tabs.filtered.length === 0 ? (
          <SectionCard title="No paths match these filters"><p className="text-sm" style={{ color: 'var(--text-muted)' }}>Change the filters above, or pick All time.</p></SectionCard>
        ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {tabs.filtered.map((p) => (
            <SectionCard key={p.id} title={p.title} description={[p.code, p.audience].filter(Boolean).join(' · ')} actions={<StatusBadge tone={TONE[p.status] ?? 'neutral'} dot>{p.status}</StatusBadge>}>
              <ol className="list-decimal space-y-0.5 pl-5 text-sm">
                {p.courses.map((c) => {
                  const step = stepOf(c.courseId);
                  return <li key={c.courseId}>{c.course.title} <span className="text-xs" style={{ color: 'var(--text-muted)' }}>({c.course.estimatedMinutes} min{step ? ` · ${step}` : ''})</span></li>;
                })}
              </ol>
              <div className="mt-3 flex gap-2">
                <Button size="xs" variant="secondary" onClick={() => { setEditing(p); setOrder(p.courses.map((c) => c.courseId)); }}>Open</Button>
                {p.status === 'PUBLISHED' && <Button size="xs" variant="primary" onClick={() => setAssigning(p)}>Assign</Button>}
              </div>
            </SectionCard>
          ))}
        </div>
        )}
        </>
      )}

      <FormModal
        title="New learning path"
        fields={[
          { name: 'title', label: 'Title', type: 'text', required: true, placeholder: 'e.g. New CNC operator induction' },
          { name: 'code', label: 'Code', type: 'text', helpText: 'Blank = next LP-001' },
          { name: 'audience', label: 'Who it is for', type: 'text', placeholder: 'e.g. New joiners in Production', info: 'A note on who should get this path. It is only shown as a label — you still pick the people when you assign it.' },
          { name: 'skillId', label: 'Fill from skill (optional)', type: 'select', options: [{ label: '— None: add courses by hand —', value: 0 }, ...skillOptions], info: 'Pick a skill and the level to reach: the path is created with that skill\'s published courses, lowest level first. You can still add, remove or reorder courses after.' },
          { name: 'targetLevel', label: 'Reach level', type: 'select', options: levelOptions, showIf: (fv: Record<string, unknown>) => !!Number(fv.skillId), requiredIf: (fv: Record<string, unknown>) => !!Number(fv.skillId), info: 'Courses that take learners up to this level are added, e.g. React to Level 3 adds L1 → L2 and L2 → L3.' },
          { name: 'description', label: 'Description', type: 'textarea' },
        ]}
        initialValues={{}}
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        onSubmit={create}
        submitLabel="Create"
      />
      <FormModal
        title={assigning ? `Assign — ${assigning.title}` : 'Assign'}
        fields={[
          { name: 'employeeIds', label: 'Employees', type: 'multiselect', options: employees.map((e) => ({ label: `${empId(e)} — ${e.firstName} ${e.lastName}`, value: e.id })), info: 'Each person chosen is enrolled in every course of the path. Leave empty if you pick a department instead.' },
          { name: 'departmentId', label: 'And / or a whole department', type: 'select', options: [{ label: '— None —', value: 0 }, ...departments.map((d) => ({ label: d.name, value: d.id }))], info: 'Enrol everyone in this department too. Example: Production for all new operators. Leave None to use only the people chosen above.' },
          { name: 'dueDate', label: 'Complete by', type: 'date', info: 'The date by which all the path\'s courses should be finished. Leave empty if there is no deadline.' },
        ]}
        initialValues={{}}
        isOpen={assigning !== null}
        onClose={() => setAssigning(null)}
        onSubmit={assign}
        submitLabel="Assign"
      />
    </div>
  );
}
