/**
 * Courses — e-learning content for HR / L&D.
 *
 * A course is an ordered list of modules: Video (YouTube / file URL), Document
 * or Link (opens a URL), Text (read in the page) and Test. A video or test
 * lesson can draw its questions from a Question Bank group, with the company's
 * Online Course Settings or this lesson's own (pass mark, attempts, time…). Publish, then assign to people or a
 * department. Completion writes training history (learning hours), can issue a
 * certificate, and — if the course has a passed quiz — raises the linked skill.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import {
  saveError, Alert, Button, DataTable, FormModal, FormSubmitError, InfoTip, KPICard, KPIGrid, PageHeader, PeriodFilter, SectionCard, Spinner, StatusBadge, StatusPillTabs, type Column, type BadgeTone, useConfirm,
} from '@/components/ui';
import { useReportPeriod } from '@/hooks/useReportPeriod';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { empId } from '@/lib/employeeId';
import LessonTestEditor, { type LessonTestSettings } from '@/components/learning/LessonTestEditor';
import PageTour from '@/components/tour/PageTour';
import LessonFileUpload from '@/components/learning/LessonFileUpload';
import QuestionSheetUpload from '@/components/learning/QuestionSheetUpload';
import CoursePipeline, { type Stage } from '@/components/learning/CoursePipeline';
import { COURSES_EDITOR_TOUR, COURSES_FORM_TOUR, COURSES_PAGE_TOUR, COURSES_TOUR_ID } from '@/components/learning/courseTours';

interface CourseRow {
  id: number; code: string; title: string; description: string | null; category: string | null; level: string | null;
  skillId: number | null; skillFromLevelId?: number | null; skillLevelOnCompletionId: number | null; estimatedMinutes: number; isMandatory: boolean;
  validityMonths: number | null; issueCertificate: boolean; status: string; repeatEveryMonths?: number | null;
  createdAt?: string;
  _count?: { modules: number; enrollments: number }; completedCount?: number;
}
interface QuizQ { question: string; options: string[]; answer: number }
interface ModuleDraft {
  id: number | null; title: string; contentType: string; url: string; body: string; passMark: number; durationMinutes: number; quiz: QuizQ[];
  /** VIDEO: % that must actually be played before the next lesson opens. */
  requiredWatchPct: number;
  /** VIDEO / QUIZ: Question Bank group for the lesson test, and the settings this lesson changes. */
  testGroupId: number | '';
  testSettings: LessonTestSettings;
  /** VIDEO: a different video for repeat rounds (blank = the same video). */
  repeatUrl: string;
}
interface Enrollment {
  id: number; status: string; source: string; progressPct: string; dueDate: string | null; completedAt: string | null;
  employee: { id: number; employeeCode: string; oldEmployeeCode: string | null; firstName: string; lastName: string } | null;
}

const STATUS_TONE: Record<string, BadgeTone> = { DRAFT: 'neutral', PUBLISHED: 'success', ARCHIVED: 'danger' };
const TYPES = [
  { value: 'VIDEO', label: 'Video (upload or YouTube / file link)' },
  { value: 'DOCUMENT', label: 'Document (upload or link: PDF / slides)' },
  { value: 'LINK', label: 'Web link' },
  { value: 'TEXT', label: 'Text to read' },
  { value: 'QUIZ', label: 'Test (Question Bank or typed questions)' },
  { value: 'FINAL_TEST', label: 'Final test (last module)' },
];
const SKILL_TIP = 'Link the course to a skill and the level it teaches. Passing raises the employee to the \'to\' level; it is also how auto-assign picks this course for a skill gap. Leave empty for general courses (safety, policy, induction).';

const COURSE_STATUSES = ['PUBLISHED', 'DRAFT', 'ARCHIVED'];
const getCourseStatus = (r: CourseRow) => r.status;
/** An instant ("2026-11-03T10:15:00Z") as the viewer's local calendar day. */
const localDay = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const DATE_SCOPES = [{ value: 'all', label: 'All time' }, { value: 'period', label: 'Created in period' }];

const emptyModule = (): ModuleDraft => ({ id: null, title: '', contentType: 'TEXT', url: '', body: '', passMark: 70, durationMinutes: 5, quiz: [], requiredWatchPct: 90, testGroupId: '', testSettings: {}, repeatUrl: '' });

export default function CoursesPage() {
  const [rows, setRows] = useState<CourseRow[]>([]);
  const [skills, setSkills] = useState<Array<{ id: number; name: string }>>([]);
  const [levels, setLevels] = useState<Array<{ id: number; levelNumber: number; name: string }>>([]);
  const [departments, setDepartments] = useState<Array<{ id: number; name: string }>>([]);
  const [employees, setEmployees] = useState<Array<{ id: number; employeeCode: string; oldEmployeeCode: string | null; firstName: string; lastName: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<CourseRow | null>(null);
  const [modules, setModules] = useState<ModuleDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [assigning, setAssigning] = useState<CourseRow | null>(null);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  /** Assign dialog, skill-linked course: each employee's current level of that skill (employeeId → level number). */
  const [assignLevels, setAssignLevels] = useState<Map<number, number> | null>(null);
  const [assignPicked, setAssignPicked] = useState<number[]>([]);
  const [testGroups, setTestGroups] = useState<Array<{ id: number; name: string; _count?: { questions: number } }>>([]);
  const [testDefaults, setTestDefaults] = useState<Record<string, string | number | boolean | null> | null>(null);
  /** Question upload opened from the builder: for one lesson (attach the group to it) or for any group. */
  const [uploadFor, setUploadFor] = useState<{ moduleIndex: number | null } | null>(null);
  const refreshGroups = useCallback(async () => {
    const g = await fetch('/api/question-bank-groups');
    if (g.ok) { const j = await g.json(); setTestGroups(Array.isArray(j) ? j : j.data ?? []); }
  }, []);
  const { confirm } = useConfirm();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/courses');
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Failed to load courses');
      setRows(body.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    void (async () => {
      const [s, l, d, e, g, td] = await Promise.all([
        fetch('/api/skills?limit=500'), fetch('/api/skill-levels'), fetch('/api/masters/departments?limit=500'), fetch('/api/employees?limit=1000'),
        fetch('/api/question-bank-groups'), fetch('/api/masters/online-course-settings'),
      ]);
      if (g.ok) { const j = await g.json(); setTestGroups(Array.isArray(j) ? j : j.data ?? []); }
      if (td.ok) setTestDefaults(await td.json());
      if (s.ok) { const j = await s.json(); setSkills(Array.isArray(j) ? j : j.data ?? []); }
      if (l.ok) { const j = await l.json(); setLevels(Array.isArray(j) ? j : j.data ?? []); }
      if (d.ok) setDepartments((await d.json()).data ?? []);
      if (e.ok) setEmployees((await e.json()).data ?? []);
    })();
  }, []);

  const openEditor = async (row: CourseRow) => {
    setError(null);
    const res = await fetch(`/api/courses/${row.id}`);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setError(body.error ?? 'Failed to open'); return; }
    setEditing(body);
    setModules((body.modules ?? []).map((m: { id: number; title: string; contentType: string; url: string | null; body: string | null; passMark: number | null; durationMinutes: number; quizJson: string | null; requiredWatchPct: number | null; testGroupId: number | null; testSettingsJson: string | null; repeatUrl: string | null }) => ({
      id: m.id, title: m.title, contentType: m.contentType, url: m.url ?? '', body: m.body ?? '', passMark: m.passMark ?? 70,
      durationMinutes: m.durationMinutes, quiz: m.quizJson ? JSON.parse(m.quizJson) : [], requiredWatchPct: m.requiredWatchPct ?? 90,
      testGroupId: m.testGroupId ?? '', testSettings: m.testSettingsJson ? JSON.parse(m.testSettingsJson) : {}, repeatUrl: m.repeatUrl ?? '',
    })));
    const en = await fetch(`/api/courses/${row.id}/enrollments`);
    setEnrollments(en.ok ? (await en.json()).data ?? [] : []);
  };

  const levelById = useMemo(() => new Map(levels.map((l) => [l.id, l])), [levels]);
  const levelNo = useCallback((id: number | null | undefined) => (id ? levelById.get(id)?.levelNumber ?? null : null), [levelById]);
  /** "CNC · L1 → L2" for a skill-linked course, else null. */
  const skillStep = useCallback((r: { skillId: number | null; skillFromLevelId?: number | null; skillLevelOnCompletionId: number | null }) => {
    if (!r.skillId) return null;
    const name = skills.find((s) => s.id === r.skillId)?.name ?? 'Skill';
    const from = levelNo(r.skillFromLevelId);
    const to = levelNo(r.skillLevelOnCompletionId);
    if (from == null && to == null) return name;
    return `${name} · ${from != null ? `L${from}` : 'Any'} → ${to != null ? `L${to}` : '—'}`;
  }, [skills, levelNo]);
  /** "to" must be above "from" when both are set. Returns the problem, or null. */
  const levelStepError = (fromId: unknown, toId: unknown) => {
    const from = levelNo(Number(fromId) || null);
    const to = levelNo(Number(toId) || null);
    return from != null && to != null && to <= from ? 'must be a higher level than "Takes the employee from"' : null;
  };

  // The everyday fields first, then the skill step (shown once a skill is picked);
  // code, certificate and repeat sit behind "More options".
  const headerFields = useMemo(() => {
    const more = (v: Record<string, unknown>) => v.moreOptions === true;
    const hasSkill = (v: Record<string, unknown>) => !!Number(v.skillId);
    const levelOptions = levels.map((l) => ({ label: `${l.levelNumber} · ${l.name}`, value: l.id }));
    return [
      { name: 'title', label: 'Course title', type: 'text' as const, required: true, span: 'full' as const, placeholder: 'e.g. Fire safety basics' },
      { name: 'category', label: 'Category', type: 'text' as const, placeholder: 'e.g. Safety, Quality, Technical' },
      { name: 'estimatedMinutes', label: 'Length (minutes)', type: 'number' as const, info: 'About how long the whole course takes. Counted as learning hours when completed.' },
      { name: 'skillId', label: 'Skill', type: 'select' as const, options: [{ label: '— None (general course) —', value: 0 }, ...skills.map((s) => ({ label: s.name, value: s.id }))], info: SKILL_TIP },
      { name: 'isMandatory', label: 'Mandatory course', type: 'checkbox' as const, info: 'Everyone it is assigned to must finish it. Shows as mandatory in their course list.' },
      { name: 'skillFromLevelId', label: 'Takes the employee from', type: 'select' as const, options: [{ label: 'Any level', value: 0 }, ...levelOptions], info: 'The level the learner is at before this course. "Any level" if it suits everyone.', showIf: hasSkill },
      { name: 'skillLevelOnCompletionId', label: 'to', type: 'select' as const, options: levelOptions, requiredIf: hasSkill, info: 'The level the learner reaches after passing the final test. Must be higher than the "from" level.', showIf: hasSkill },
      { name: 'description', label: 'What the employee will learn', type: 'textarea' as const, span: 'full' as const },
      { name: 'moreOptions', label: 'More options', type: 'checkbox' as const, span: 'full' as const, helpText: 'Course code, certificate, repeating' },
      { name: 'code', label: 'Course code', type: 'text' as const, helpText: 'Blank = next CRS-0001', showIf: more },
      { name: 'repeatEveryMonths', label: 'Repeat every (months)', type: 'number' as const, helpText: 'Blank = once', info: 'For refreshers, e.g. 12 = everyone takes it again a year after finishing.', showIf: more },
      { name: 'issueCertificate', label: 'Issue a certificate', type: 'checkbox' as const, showIf: more },
      { name: 'validityMonths', label: 'Certificate valid for (months)', type: 'number' as const, helpText: 'Blank = no expiry', showIf: (v: Record<string, unknown>) => more(v) && v.issueCertificate === true },
    ];
  }, [skills, levels]);

  const createCourse = async (values: Record<string, string | number | boolean>) => {
    const stepErr = Number(values.skillId) ? levelStepError(values.skillFromLevelId, values.skillLevelOnCompletionId) : null;
    if (stepErr) throw new FormSubmitError(`to ${stepErr}`, { skillLevelOnCompletionId: stepErr });
    // The old Beginner/Intermediate/Advanced "level" is not asked any more; the skill step replaces it.
    const payload: Record<string, string | number | boolean> = { ...values };
    delete payload.level;
    delete payload.moreOptions;
    const res = await fetch('/api/courses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw saveError(body, 'Create failed');
    setCreateOpen(false);
    await load();
    await openEditor(body);
    setNotice('Course created — now add its modules and publish it.');
  };

  const save = async (status?: string) => {
    if (!editing) return;
    const stepErr = editing.skillId ? levelStepError(editing.skillFromLevelId, editing.skillLevelOnCompletionId) : null;
    if (stepErr) { setError(`Skill level: "to" ${stepErr}.`); return; }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/courses/${editing.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...editing, ...(status ? { status } : {}), modules }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw saveError(body, 'Save failed');
      setNotice(status === 'PUBLISHED' ? 'Course published — it can now be assigned and appears in employees’ catalogue.' : 'Course saved.');
      await load();
      await openEditor(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const archive = async (row: CourseRow) => {
    if (!(await confirm({ title: 'Archive course', message: `Archive "${row.title}"? Learners keep their history; it disappears from the catalogue.`, confirmLabel: 'Archive', tone: 'danger' }))) return;
    const res = await fetch(`/api/courses/${row.id}`, { method: 'DELETE' });
    if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? 'Archive failed');
    else { setNotice('Course archived.'); await load(); }
  };

  const openAssign = useCallback(async (row: CourseRow) => {
    setAssigning(row);
    setAssignPicked([]);
    setAssignLevels(null);
    if (!row.skillId) return;
    const res = await fetch(`/api/employee-skill-levels?skillId=${row.skillId}`);
    if (!res.ok) return;
    const j = await res.json().catch(() => ({}));
    const list: Array<{ employeeId: number; currentLevel?: { levelNumber: number } | null }> = Array.isArray(j) ? j : j.data ?? [];
    setAssignLevels(new Map(list.filter((x) => x.currentLevel).map((x) => [x.employeeId, x.currentLevel!.levelNumber])));
  }, []);

  const assign = async (values: Record<string, string | number | boolean>) => {
    if (!assigning) return;
    const ids = Array.isArray(values.employeeIds) ? (values.employeeIds as unknown as string[]).map(Number) : [];
    const res = await fetch(`/api/courses/${assigning.id}/assign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ employeeIds: ids, departmentId: values.departmentId ? Number(values.departmentId) : null, dueDate: values.dueDate || null }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw saveError(body, 'Assign failed');
    setAssigning(null);
    setNotice(`Assigned: ${body.created} new enrolment(s), ${body.existing} already enrolled. They see it under Services → My Courses.`);
    await load();
    if (editing) await openEditor(editing);
  };

  const setModule = (i: number, patch: Partial<ModuleDraft>) => setModules((m) => m.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, d: -1 | 1) => setModules((m) => {
    const n = [...m]; const t = i + d; if (t < 0 || t >= n.length) return m; [n[i], n[t]] = [n[t], n[i]]; return n;
  });

  // ── List: period (created date) → dropdowns → status pills; KPIs follow everything but the pill. ──
  const { period, setPeriod, from: periodFrom, to: periodTo, label: periodText } = useReportPeriod();
  const [dateScope, setDateScope] = usePersistedState<'all' | 'period'>('dateScope', 'all');
  const inPeriod = useMemo(
    () => (dateScope === 'all' ? rows : rows.filter((r) => { const d = localDay(r.createdAt); return d >= periodFrom && d <= periodTo; })),
    [rows, dateScope, periodFrom, periodTo],
  );
  const filterDefs = useMemo<FilterDef<CourseRow>[]>(() => [
    { key: 'category', label: 'Categories', get: (r) => r.category },
    { key: 'skill', label: 'Skills', get: (r) => (r.skillId ? skills.find((s) => s.id === r.skillId)?.name ?? '' : 'General (no skill)') },
    { key: 'type', label: 'Course types', width: 'w-40', options: [
      { value: 'mandatory', label: 'Mandatory', test: (r) => r.isMandatory },
      { value: 'optional', label: 'Optional', test: (r) => !r.isMandatory },
      { value: 'certificate', label: 'Issues certificate', test: (r) => r.issueCertificate },
      { value: 'repeat', label: 'Repeating', test: (r) => !!r.repeatEveryMonths },
    ] },
  ], [skills]);
  const tf = useTableFilters(inPeriod, filterDefs);
  const tabs = useStatusTabs(tf.filtered, getCourseStatus, { statuses: COURSE_STATUSES });
  const kpi = useMemo(() => {
    const list = tf.filtered;
    const enrolled = list.reduce((s, r) => s + (r._count?.enrollments ?? 0), 0);
    const done = list.reduce((s, r) => s + (r.completedCount ?? 0), 0);
    return {
      published: list.filter((r) => r.status === 'PUBLISHED').length,
      draft: list.filter((r) => r.status === 'DRAFT').length,
      enrolled,
      done,
      pct: enrolled ? Math.round((done / enrolled) * 100) : 0,
      total: list.length,
    };
  }, [tf.filtered]);

  const columns: Column<CourseRow>[] = [
    { key: 'title', label: 'Course', render: (r) => (
      <div className="leading-tight"><div className="font-medium">{r.title}</div>
        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{[r.code, r.category, skillStep(r)].filter(Boolean).join(' · ')}</div></div>
    ) },
    { key: 'modules', label: 'Modules', render: (r) => r._count?.modules ?? 0 },
    { key: 'minutes', label: 'Minutes', render: (r) => r.estimatedMinutes },
    { key: 'learners', label: 'Enrolled / done', render: (r) => `${r._count?.enrollments ?? 0} / ${r.completedCount ?? 0}` },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge tone={STATUS_TONE[r.status] ?? 'neutral'} dot>{r.status}</StatusBadge> },
  ];

  // Stage pipeline: New course → Add lessons → Upload questions → Publish → Assign.
  const stages: Stage[] = (() => {
    if (!editing) return [];
    const isTest = (m: ModuleDraft) => m.contentType === 'FINAL_TEST' || m.contentType === 'QUIZ' || (m.contentType === 'VIDEO' && m.testGroupId !== '');
    const tests = modules.filter(isTest);
    const questionsOf = (id: number | '') => (id === '' ? 0 : testGroups.find((g) => g.id === id)?._count?.questions ?? 0);
    const missing = tests.filter((m) => (m.contentType === 'QUIZ' && m.testGroupId === '' ? m.quiz.length === 0 : questionsOf(m.testGroupId) === 0));
    const published = editing.status === 'PUBLISHED';
    const raw: Stage[] = [
      { key: 'course', label: 'New course', state: 'done', hint: editing.code },
      {
        key: 'lessons', label: 'Add lessons', state: modules.length ? 'done' : 'todo',
        hint: modules.length ? `${modules.length} lesson${modules.length === 1 ? '' : 's'}` : 'Videos, documents, tests',
        actionLabel: '+ Add lesson', onAction: () => setModules((m) => [...m, emptyModule()]),
      },
      {
        key: 'questions', label: 'Upload questions',
        state: !modules.length ? 'todo' : missing.length ? 'warn' : tests.length ? 'done' : 'todo',
        hint: !tests.length ? 'For lesson tests and the final test (optional)' : missing.length ? `${missing.length} test${missing.length === 1 ? '' : 's'} without questions` : `${tests.length} test${tests.length === 1 ? '' : 's'} ready`,
        actionLabel: 'Upload questions', onAction: () => setUploadFor({ moduleIndex: missing.length ? modules.indexOf(missing[0]!) : null }),
      },
      {
        key: 'publish', label: 'Publish', state: published ? 'done' : 'todo',
        hint: published ? 'Live for employees' : missing.length ? 'Add the missing questions first' : 'Make it live',
        actionLabel: published ? undefined : 'Save & publish', onAction: () => void save('PUBLISHED'),
        disabled: busy || !modules.length || missing.length > 0,
      },
      {
        key: 'assign', label: 'Assign', state: enrollments.length ? 'done' : 'todo',
        hint: enrollments.length ? `${enrollments.length} learner${enrollments.length === 1 ? '' : 's'}` : 'People or a department, with a due date',
        actionLabel: published ? 'Assign…' : undefined, onAction: () => void openAssign(editing),
      },
    ];
    // The first stage not done is where HR is now.
    const now = raw.findIndex((x) => x.state === 'todo');
    if (now >= 0) raw[now] = { ...raw[now]!, state: 'current' };
    return raw;
  })();

  // Assign dialog: for a skill-linked course, show each person's current level and
  // list people who need the course first; those already at the "to" level are marked.
  const assignToLevel = assigning?.skillId ? levelNo(assigning.skillLevelOnCompletionId) : null;
  const assignOptions = (() => {
    const base = employees.map((e) => {
      const cur = assignLevels?.get(e.id) ?? null;
      const name = `${empId(e)} — ${e.firstName} ${e.lastName}`;
      if (assignToLevel == null || assignLevels === null) return { label: name, value: e.id, done: false };
      if (cur != null && cur >= assignToLevel) return { label: `${name} · Already at Level ${cur} — this course goes to Level ${assignToLevel}`, value: e.id, done: true };
      return { label: `${name} · ${cur != null ? `Level ${cur}` : 'No level yet'}`, value: e.id, done: false };
    });
    return [...base.filter((o) => !o.done), ...base.filter((o) => o.done)].map(({ label, value }) => ({ label, value }));
  })();
  const assignAlreadyThere = assignToLevel == null || !assignLevels
    ? []
    : employees.filter((e) => assignPicked.includes(e.id) && (assignLevels.get(e.id) ?? -1) >= assignToLevel);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Courses"
        description="E-learning courses built from video, document, link, text and quiz modules. Publish, then assign to people or a department."
        actions={editing ? (
          <div className="flex flex-wrap items-center gap-2">
            {/* Pluto's course-builder tutorial; the page's Tutorial switch turns it off too. */}
            <PageTour tourId={`${COURSES_TOUR_ID}.editor`} onOffId={COURSES_TOUR_ID} steps={COURSES_EDITOR_TOUR} variant="replay-link" />
            <Button variant="ghost" onClick={() => setEditing(null)}>Back to list</Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <PageTour tourId={COURSES_TOUR_ID} steps={COURSES_PAGE_TOUR} ready={!loading} />
            <span data-tour="add-course"><Button variant="primary" onClick={() => setCreateOpen(true)}>+ New Course</Button></span>
          </div>
        )}
      />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {editing ? (
        <>
          <CoursePipeline stages={stages} />
          <SectionCard
            title={editing.title}
            description={`${[editing.code, skillStep(editing)].filter(Boolean).join(' · ')} · ${editing.estimatedMinutes} min${editing.issueCertificate ? ' · certificate' : ''}${editing.validityMonths ? ` (${editing.validityMonths} months)` : ''}`}
            actions={<StatusBadge tone={STATUS_TONE[editing.status] ?? 'neutral'} dot>{editing.status}</StatusBadge>}
          >
            <div className="space-y-3">
              <div className="flex flex-wrap items-end gap-3 text-xs">
                <label className="block">
                  <span className="mb-1 flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>Skill <InfoTip text={SKILL_TIP} /></span>
                  <select className="form-control w-56" value={editing.skillId ?? 0}
                    onChange={(e) => {
                      const id = Number(e.target.value) || null;
                      setEditing({ ...editing, skillId: id, ...(id ? {} : { skillFromLevelId: null, skillLevelOnCompletionId: null }) });
                    }}>
                    <option value={0}>— None (general course) —</option>
                    {skills.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
                {editing.skillId ? (
                  <>
                    <label className="block">
                      <span className="mb-1 flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>Takes the employee from <InfoTip text='The level the learner is at before this course. "Any level" if it suits everyone.' /></span>
                      <select className="form-control w-48" value={editing.skillFromLevelId ?? 0}
                        onChange={(e) => setEditing({ ...editing, skillFromLevelId: Number(e.target.value) || null })}>
                        <option value={0}>Any level</option>
                        {levels.map((l) => <option key={l.id} value={l.id}>{`${l.levelNumber} · ${l.name}`}</option>)}
                      </select>
                    </label>
                    <label className="block">
                      <span className="mb-1 flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>to <InfoTip text='The level the learner reaches after passing the final test. Must be higher than the "from" level.' /></span>
                      <select className="form-control w-48" value={editing.skillLevelOnCompletionId ?? 0}
                        style={levelStepError(editing.skillFromLevelId, editing.skillLevelOnCompletionId) ? { borderColor: 'var(--color-danger)' } : undefined}
                        onChange={(e) => setEditing({ ...editing, skillLevelOnCompletionId: Number(e.target.value) || null })}>
                        <option value={0}>— Do not change —</option>
                        {levels.map((l) => <option key={l.id} value={l.id}>{`${l.levelNumber} · ${l.name}`}</option>)}
                      </select>
                    </label>
                  </>
                ) : null}
              </div>
              {editing.skillId && levelStepError(editing.skillFromLevelId, editing.skillLevelOnCompletionId) ? (
                <p className="text-xs" style={{ color: 'var(--color-danger)' }}>The &quot;to&quot; level must be higher than the &quot;from&quot; level.</p>
              ) : null}
              <label className="flex flex-wrap items-center gap-2 text-xs" data-tour="course-repeat">
                <span style={{ color: 'var(--text-muted)' }}>Repeat every</span>
                <input type="number" min={1} max={120} className="form-control w-24" placeholder="—" value={editing.repeatEveryMonths ?? ''}
                  onChange={(e) => setEditing({ ...editing, repeatEveryMonths: e.target.value ? Number(e.target.value) : null })} />
                <span style={{ color: 'var(--text-muted)' }}>months after completion (blank = once). A video lesson can use a different video for repeats.</span>
              </label>
              {modules.length === 0 && <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No modules yet — add the first one below.</p>}
              {modules.map((m, i) => (
                <div key={i} className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
                  <div className="grid gap-2 sm:grid-cols-12 sm:items-end">
                    <div className="text-xs font-semibold sm:col-span-1" style={{ color: 'var(--text-muted)' }}>#{i + 1}</div>
                    <label className="block text-xs sm:col-span-5">
                      <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Module title</span>
                      <input className="form-control" value={m.title} onChange={(e) => setModule(i, { title: e.target.value })} />
                    </label>
                    <label className="block text-xs sm:col-span-3">
                      <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Type</span>
                      <select className="form-control" data-tour={i === 0 ? 'module-type' : undefined} value={m.contentType} onChange={(e) => setModule(i, { contentType: e.target.value })}>
                        {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                      </select>
                    </label>
                    <label className="block text-xs sm:col-span-1">
                      <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Min</span>
                      <input type="number" min={0} className="form-control" value={m.durationMinutes} onChange={(e) => setModule(i, { durationMinutes: Number(e.target.value) })} />
                    </label>
                    <div className="flex justify-end gap-1 sm:col-span-2">
                      <Button size="xs" variant="ghost" onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp className="h-3.5 w-3.5" /></Button>
                      <Button size="xs" variant="ghost" onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown className="h-3.5 w-3.5" /></Button>
                      <Button size="xs" variant="ghost" onClick={() => setModules((x) => x.filter((_, j) => j !== i))} aria-label="Remove"><Trash2 className="h-3.5 w-3.5" style={{ color: 'var(--color-danger)' }} /></Button>
                    </div>
                  </div>
                  {(m.contentType === 'VIDEO' || m.contentType === 'DOCUMENT' || m.contentType === 'LINK') && (
                    <div className="mt-2 flex flex-wrap items-end gap-3" data-tour={m.contentType === 'VIDEO' && modules.findIndex((x) => x.contentType === 'VIDEO') === i ? 'module-url' : undefined}>
                      <label className="block min-w-0 flex-1 text-xs">
                        <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>
                          {m.contentType === 'LINK' ? 'URL' : m.contentType === 'VIDEO' ? 'Video link — or upload a video file' : 'Document link — or upload a file'}
                        </span>
                        {m.url.startsWith('/api/uploads/courses/') ? (
                          <div className="form-control flex items-center justify-between gap-2">
                            <span className="truncate">Uploaded file ✓</span>
                            <button type="button" className="text-xs font-semibold" style={{ color: 'var(--primary)' }} onClick={() => setModule(i, { url: '' })}>Use a link instead</button>
                          </div>
                        ) : (
                          <input className="form-control" placeholder={m.contentType === 'VIDEO' ? 'https://www.youtube.com/watch?v=… (Shorts and live links work) or https://…/video.mp4' : 'https://…'} value={m.url} onChange={(e) => setModule(i, { url: e.target.value })} />
                        )}
                      </label>
                      {(m.contentType === 'VIDEO' || m.contentType === 'DOCUMENT') && (
                        <LessonFileUpload
                          courseId={editing.id}
                          kind={m.contentType}
                          onError={setError}
                          onUploaded={(url, name) => setModule(i, { url, ...(m.title.trim() ? {} : { title: name.replace(/\.[^.]+$/, '') }) })}
                        />
                      )}
                      {m.contentType === 'VIDEO' && (
                        <label className="block text-xs">
                          <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Watch required %</span>
                          <input type="number" min={1} max={100} className="form-control w-28" value={m.requiredWatchPct}
                            onChange={(e) => setModule(i, { requiredWatchPct: Number(e.target.value) })} />
                        </label>
                      )}
                    </div>
                  )}
                  {m.contentType === 'VIDEO' && editing.repeatEveryMonths ? (
                    <label className="mt-2 block text-xs">
                      <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Video for repeat rounds (optional)</span>
                      <input className="form-control" placeholder="Blank = the same video" value={m.repeatUrl} onChange={(e) => setModule(i, { repeatUrl: e.target.value })} />
                    </label>
                  ) : null}
                  {m.contentType === 'VIDEO' && (
                    <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Only the parts actually played count — skipping ahead does not, and replays count once. The next lesson opens at this %.
                    </p>
                  )}
                  {(m.contentType === 'TEXT' || m.contentType === 'VIDEO' || m.contentType === 'DOCUMENT' || m.contentType === 'LINK') && (
                    <label className="mt-2 block text-xs">
                      <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>{m.contentType === 'TEXT' ? 'Text the learner reads' : 'Notes for the learner (optional)'}</span>
                      <textarea className="form-control" rows={m.contentType === 'TEXT' ? 6 : 2} value={m.body} onChange={(e) => setModule(i, { body: e.target.value })} />
                    </label>
                  )}
                  {(m.contentType === 'VIDEO' || m.contentType === 'QUIZ' || m.contentType === 'FINAL_TEST') && (
                    <div data-tour={modules.findIndex((x) => x.contentType === 'VIDEO' || x.contentType === 'QUIZ' || x.contentType === 'FINAL_TEST') === i ? 'module-test' : undefined}>
                    <LessonTestEditor
                      contentType={m.contentType}
                      groups={testGroups}
                      groupId={m.testGroupId}
                      settings={m.testSettings}
                      defaults={testDefaults}
                      onChange={(patch) => setModule(i, patch)}
                      onUploadQuestions={() => setUploadFor({ moduleIndex: i })}
                    />
                    </div>
                  )}
                  {m.contentType === 'QUIZ' && m.testGroupId === '' && (
                    <div className="mt-2 space-y-2">
                      <label className="flex items-center gap-2 text-xs">
                        <span style={{ color: 'var(--text-muted)' }}>Pass mark %</span>
                        <input type="number" min={1} max={100} className="form-control w-24" value={m.passMark} onChange={(e) => setModule(i, { passMark: Number(e.target.value) })} />
                      </label>
                      {m.quiz.map((q, qi) => (
                        <div key={qi} className="rounded border p-2" style={{ borderColor: 'var(--border-main)' }}>
                          <div className="flex gap-2">
                            <input className="form-control" placeholder={`Question ${qi + 1}`} value={q.question}
                              onChange={(e) => setModule(i, { quiz: m.quiz.map((x, k) => (k === qi ? { ...x, question: e.target.value } : x)) })} />
                            <Button size="xs" variant="ghost" onClick={() => setModule(i, { quiz: m.quiz.filter((_, k) => k !== qi) })} aria-label="Remove question"><Trash2 className="h-3.5 w-3.5" /></Button>
                          </div>
                          <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
                            {q.options.map((o, oi) => (
                              <label key={oi} className="flex items-center gap-2 text-xs">
                                <input type="radio" name={`m${i}q${qi}`} checked={q.answer === oi} onChange={() => setModule(i, { quiz: m.quiz.map((x, k) => (k === qi ? { ...x, answer: oi } : x)) })} />
                                <input className="form-control" placeholder={`Option ${oi + 1}`} value={o}
                                  onChange={(e) => setModule(i, { quiz: m.quiz.map((x, k) => (k === qi ? { ...x, options: x.options.map((y, z) => (z === oi ? e.target.value : y)) } : x)) })} />
                              </label>
                            ))}
                          </div>
                          <p className="mt-1 text-[10px]" style={{ color: 'var(--text-muted)' }}>Select the radio next to the correct option.</p>
                        </div>
                      ))}
                      <Button size="xs" variant="secondary" onClick={() => setModule(i, { quiz: [...m.quiz, { question: '', options: ['', '', '', ''], answer: 0 }] })}>
                        <Plus className="mr-1 h-3.5 w-3.5" /> Add question
                      </Button>
                    </div>
                  )}
                </div>
              ))}
              <span data-tour="add-module" className="inline-flex"><Button variant="secondary" onClick={() => setModules((m) => [...m, emptyModule()])}><Plus className="mr-1 h-4 w-4" /> Add module</Button></span>
            </div>
            <div className="mt-4 flex flex-wrap gap-2" data-tour="publish">
              <Button variant="secondary" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</Button>
              {editing.status !== 'PUBLISHED' && <Button variant="primary" disabled={busy || modules.length === 0} onClick={() => void save('PUBLISHED')}>Save & publish</Button>}
              {editing.status === 'PUBLISHED' && <Button variant="primary" onClick={() => void openAssign(editing)}>Assign…</Button>}
            </div>
          </SectionCard>

          <SectionCard title="Learners" count={enrollments.length}>
            {enrollments.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Nobody enrolled yet.</p>
            ) : (
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs" style={{ color: 'var(--text-muted)' }}>
                  <th className="px-2 py-1.5 font-medium">Employee</th><th className="px-2 py-1.5 font-medium">How</th><th className="px-2 py-1.5 font-medium">Progress</th><th className="px-2 py-1.5 font-medium">Due</th><th className="px-2 py-1.5 font-medium">Status</th>
                </tr></thead>
                <tbody>
                  {enrollments.map((e) => (
                    <tr key={e.id} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                      <td className="px-2 py-1.5">{e.employee ? `${empId(e.employee)} — ${e.employee.firstName} ${e.employee.lastName}` : '—'}</td>
                      <td className="px-2 py-1.5 text-xs">{e.source.toLowerCase()}</td>
                      <td className="px-2 py-1.5 tabular-nums">{Number(e.progressPct)}%</td>
                      <td className="px-2 py-1.5 text-xs">{e.dueDate ? e.dueDate.slice(0, 10) : '—'}</td>
                      <td className="px-2 py-1.5"><StatusBadge tone={e.status === 'COMPLETED' ? 'success' : e.status === 'IN_PROGRESS' ? 'info' : 'neutral'} dot>{e.status}</StatusBadge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </SectionCard>
        </>
      ) : loading ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : (
        <>
        <KPIGrid columns={4}>
          <KPICard label="Published" value={kpi.published} tone="success" subtitle={`of ${kpi.total} course${kpi.total === 1 ? '' : 's'}`} />
          <KPICard label="Draft" value={kpi.draft} tone="warning" subtitle="Not yet live for employees" />
          <KPICard label="Learners enrolled" value={kpi.enrolled} tone="info" subtitle={`${kpi.done} completed`} />
          <KPICard label="Completion" value={`${kpi.pct}%`} tone="accent" subtitle="Completed ÷ enrolled" />
        </KPIGrid>
        <div className="flex flex-wrap items-center gap-3">
          <StatusPillTabs items={DATE_SCOPES} value={dateScope} onChange={(v) => setDateScope(v as 'all' | 'period')} idPrefix="course-date-scope" />
          <PeriodFilter value={period} onChange={setPeriod} disabled={dateScope === 'all'} />
          {dateScope === 'period' && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Courses created in {periodText}</span>}
        </div>
        <StatusPillTabs items={tabs.items} value={tabs.value} onChange={tabs.setValue} idPrefix="course-status" />
        <div data-tour="course-list">
        <DataTable
          variant="card"
          clientPaging
          columns={columns}
          data={tabs.filtered}
          onRowClick={(r) => void openEditor(r)}
          filters={tf.controls}
          emptyMessage={rows.length === 0 ? 'No courses yet. Click + New Course.' : 'No courses match these filters.'}
          renderRowActions={(r) => (
            <div className="flex gap-1.5">
              <Button size="xs" variant="secondary" onClick={() => void openEditor(r)}>Open</Button>
              {r.status === 'PUBLISHED' && <Button size="xs" variant="primary" onClick={() => void openAssign(r)}>Assign</Button>}
              <Button size="xs" variant="ghost" onClick={() => void archive(r)}>Archive</Button>
            </div>
          )}
        />
        </div>
        </>
      )}

      {uploadFor && editing && (
        <QuestionSheetUpload
          open
          onClose={() => setUploadFor(null)}
          groups={testGroups}
          initialGroupId={uploadFor.moduleIndex != null && modules[uploadFor.moduleIndex]?.testGroupId ? Number(modules[uploadFor.moduleIndex]!.testGroupId) : null}
          newGroupName={`${editing.title} – ${uploadFor.moduleIndex != null ? modules[uploadFor.moduleIndex]?.title || `Lesson ${uploadFor.moduleIndex + 1}` : 'Final test'}`}
          onUploaded={(groupId) => {
            void refreshGroups();
            if (uploadFor.moduleIndex != null) setModule(uploadFor.moduleIndex, { testGroupId: groupId });
            setNotice('Questions uploaded — Save the course to keep the lesson linked to them.');
          }}
        />
      )}
      <FormModal
        title="New course"
        fields={headerFields}
        initialValues={{ estimatedMinutes: 30, skillId: 0, skillFromLevelId: 0 }}
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        onSubmit={createCourse}
        submitLabel="Create"
        layout="two-column"
      >
        {/* Plays the first time the form opens; the page's Tutorial switch turns it off too. */}
        <PageTour tourId={`${COURSES_TOUR_ID}.form`} onOffId={COURSES_TOUR_ID} steps={COURSES_FORM_TOUR} variant="replay-link" />
      </FormModal>
      <FormModal
        title={assigning ? `Assign — ${assigning.title}` : 'Assign'}
        fields={[
          { name: 'employeeIds', label: 'Employees', type: 'multiselect', options: assignOptions, info: assignToLevel != null ? `Each name shows the person's current level of this skill. People already at Level ${assignToLevel} or above are marked; tick them only for a refresher.` : 'Pick one or more people.' },
          { name: 'departmentId', label: 'And / or a whole department', type: 'select', options: [{ label: '— None —', value: 0 }, ...departments.map((d) => ({ label: d.name, value: d.id }))], info: 'Enrols everyone in that department. Anyone already enrolled is skipped.' },
          { name: 'dueDate', label: 'Complete by', type: 'date', info: 'Optional. Learners see this due date, and reminders use it.' },
        ]}
        initialValues={{}}
        isOpen={assigning !== null}
        onClose={() => setAssigning(null)}
        onSubmit={assign}
        submitLabel="Assign"
        onFieldChange={(name, value) => {
          if (name === 'employeeIds') setAssignPicked(Array.isArray(value) ? (value as unknown as string[]).map(Number) : []);
        }}
      >
        <div className="space-y-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
          {assignToLevel != null && (
            <p>
              This course takes people to <strong style={{ color: 'var(--text-primary)' }}>Level {assignToLevel}</strong> of {skills.find((s) => s.id === assigning?.skillId)?.name ?? 'this skill'}.
              {assignLevels === null ? ' Loading current levels…' : ' Names show each person’s current level.'}
            </p>
          )}
          {assignAlreadyThere.length > 0 && (
            <Alert tone="warning">
              Already at or above Level {assignToLevel}: {assignAlreadyThere.map((e) => `${e.firstName} ${e.lastName} (Level ${assignLevels?.get(e.id)})`).join(', ')}. Keep them only if this is a refresher.
            </Alert>
          )}
          {assignToLevel != null && <p>A whole department enrols everyone in it, including people already at this level.</p>}
          <p>People already enrolled are left as they are.</p>
        </div>
      </FormModal>
    </div>
  );
}
