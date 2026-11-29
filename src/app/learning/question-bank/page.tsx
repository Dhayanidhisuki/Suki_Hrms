'use client';

import { useState, useEffect, type ReactNode } from 'react';
import { ChevronRight, Download, FolderOpen, FolderPlus, Plus, Search, SlidersHorizontal, Upload } from 'lucide-react';
import { saveError, Alert, Button, DataTable, EmptyState, FormModal, ConfirmDialog, PageHeader, RowIconButton, SearchableSelect, SectionCard, TableSkeleton } from '@/components/ui';
import type { Column, FieldDef } from '@/components/ui';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import QuestionSheetUpload from '@/components/learning/QuestionSheetUpload';

interface Group {
  id: number;
  name: string;
  description: string | null;
  isActive: boolean;
  competencyId: number | null;
  skillId: number | null;
  proficiencyLevelId: number | null;
  trainingProgramId: number | null;
  gradeId: number | null;
  passMark: number | null;
  durationMinutes: number | null;
  randomQuestions: boolean;
  negativeMarking: boolean;
  _count?: { questions: number };
  /** Online course lessons whose test draws from this group. */
  usedIn?: Array<{ courseId: number; course: string; lesson: string; isFinal: boolean }>;
}

interface Question {
  id: number;
  groupId: number | null;
  question: string;
  questionType: string;
  options: string | null;
  correctAnswer: string | null;
  maxScore: number;
  negativeMarks: string | number;
  explanation: string | null;
  competencyId: number | null;
  skillId: number | null;
  proficiencyLevelId: number | null;
  category: string | null;
  topic: string | null;
  isActive: boolean;
}

const QUESTION_TYPES = [
  { label: 'Multiple Choice', value: 'MCQ' },
  { label: 'Several correct answers', value: 'MULTI_SELECT' },
  { label: 'True / False', value: 'TRUE_FALSE' },
  { label: 'Short Answer', value: 'SHORT_ANSWER' },
  { label: 'Rating', value: 'RATING' },
];

interface Opt { id: number; name: string }

// The group select refetches from the API; these slice the questions already loaded.
const QUESTION_FILTERS: FilterDef<Question>[] = [
  { key: 'type', label: 'Types', get: (q) => q.questionType, format: (v) => QUESTION_TYPES.find((t) => t.value === v)?.label ?? v },
  { key: 'category', label: 'Categories', get: (q) => q.category },
];

const GROUP_TAG_INFO = 'Optional tag for what this group tests, to find and sort groups. It does not change scoring — leave as None if not needed.';

const baseGroupFields: FieldDef[] = [
  { name: 'name', label: 'Group Name', type: 'text', required: true },
  { name: 'description', label: 'Description', type: 'textarea' },
];

function optionsToLines(options: string | null): string {
  if (!options) return '';
  try {
    const arr = JSON.parse(options);
    return Array.isArray(arr) ? arr.join('\n') : options;
  } catch {
    return options;
  }
}

/** Stored correct answer (option text, or JSON array of texts) ↔ one per line in the form. */
function answerToLines(stored: string | null): string {
  if (!stored) return '';
  if (stored.trim().startsWith('[')) {
    try { const v = JSON.parse(stored); if (Array.isArray(v)) return v.join('\n'); } catch { /* plain text */ }
  }
  return stored;
}
function answerToStored(text: string): string | null {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return null;
  return lines.length === 1 ? lines[0]! : JSON.stringify(lines);
}

function linesToOptions(text: string): string | undefined {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.length ? JSON.stringify(lines) : undefined;
}

/** Options stored as a JSON array (or one plain string) → list of option texts. */
function parseOptions(options: string | null): string[] {
  const text = optionsToLines(options);
  return text ? text.split('\n').map((l) => l.trim()).filter(Boolean) : [];
}

const TYPE_TONE: Record<string, { bg: string; fg: string }> = {
  MCQ: { bg: 'var(--color-info-bg)', fg: 'var(--color-info-text)' },
  MULTI_SELECT: { bg: 'var(--primary-light)', fg: 'var(--primary)' },
  TRUE_FALSE: { bg: 'var(--color-success-bg)', fg: 'var(--color-success-text)' },
  SHORT_ANSWER: { bg: 'var(--color-warning-bg)', fg: 'var(--color-warning-text)' },
};

function TypePill({ type }: { type: string }) {
  const tone = TYPE_TONE[type] ?? { bg: 'var(--bg-subtle)', fg: 'var(--text-muted)' };
  return (
    <span className="inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: tone.bg, color: tone.fg }}>
      {QUESTION_TYPES.find((t) => t.value === type)?.label ?? type}
    </span>
  );
}

/** The correct answer as option letters (A, C) when it matches an option, else its text. */
function AnswerKey({ options, stored }: { options: string | null; stored: string | null }) {
  const answers = answerToLines(stored).split('\n').map((l) => l.trim()).filter(Boolean);
  if (!answers.length) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
  const opts = parseOptions(options).map((o) => o.toLowerCase());
  const keys = answers.map((a) => {
    const i = opts.indexOf(a.toLowerCase());
    return i >= 0 && i < 26 ? String.fromCharCode(65 + i) : a.length > 24 ? `${a.slice(0, 24)}…` : a;
  });
  return (
    <span className="inline-flex max-w-[12rem] truncate rounded-md px-2 py-0.5 font-mono text-xs font-semibold"
      style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' }} title={answers.join(' + ')}>
      {keys.join(', ')}
    </span>
  );
}

function Meta({ children, strong, tone }: { children: ReactNode; strong?: boolean; tone?: 'info' }) {
  return (
    <span className="rounded px-1.5 py-0.5 text-[11px]"
      style={tone === 'info'
        ? { backgroundColor: 'var(--color-info-bg)', color: 'var(--color-info-text)' }
        : { backgroundColor: 'var(--bg-subtle)', color: strong ? 'var(--text-primary)' : 'var(--text-muted)', fontWeight: strong ? 600 : 400 }}>
      {children}
    </span>
  );
}

/** One entry in the groups list: the name selects it; edit / delete sit beside it. */
function GroupItem({ title, meta, active, onSelect, actions }: { title: string; meta: ReactNode; active: boolean; onSelect: () => void; actions?: ReactNode }) {
  return (
    <div className="group flex items-start gap-1 rounded-xl border p-1 transition-colors"
      style={{ borderColor: active ? 'var(--primary)' : 'transparent', backgroundColor: active ? 'var(--primary-light)' : undefined }}>
      <button type="button" onClick={onSelect} aria-pressed={active}
        className="min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]">
        <span className="flex items-start justify-between gap-2">
          <span className="text-sm font-semibold leading-snug" style={{ color: active ? 'var(--primary)' : 'var(--text-primary)' }}>{title}</span>
          {!actions && <ChevronRight className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />}
        </span>
        <span className="mt-1.5 flex flex-wrap gap-1">{meta}</span>
      </button>
      {actions && <div className="flex shrink-0 flex-col items-center gap-0.5 pt-0.5">{actions}</div>}
    </div>
  );
}

export default function QuestionBankPage() {
  const [groups, setGroups] = useState<Group[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [groupFilter, setGroupFilter] = useState<number | ''>('');
  const [courseFilter, setCourseFilter] = useState<number | ''>('');
  const [groupSearch, setGroupSearch] = useState('');
  const qf = useTableFilters(questions, QUESTION_FILTERS);

  const [groupModal, setGroupModal] = useState(false);
  const [editGroupId, setEditGroupId] = useState<number | null>(null);
  const [groupValues, setGroupValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteGroupId, setDeleteGroupId] = useState<number | null>(null);

  const [qModal, setQModal] = useState(false);
  const [editQId, setEditQId] = useState<number | null>(null);
  const [qValues, setQValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteQId, setDeleteQId] = useState<number | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);

  // §25: group link options — competency, skill, proficiency level, program, grade.
  const [comps, setComps] = useState<Opt[]>([]);
  const [skills, setSkills] = useState<Opt[]>([]);
  const [levels, setLevels] = useState<Opt[]>([]);
  const [programs, setPrograms] = useState<Opt[]>([]);
  const [grades, setGrades] = useState<Opt[]>([]);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const [gRes, qRes, cRes, sRes, lRes, pRes, grRes] = await Promise.all([
          fetch('/api/question-bank-groups'),
          fetch(`/api/question-bank${groupFilter ? `?groupId=${groupFilter}` : ''}`),
          fetch('/api/competencies').catch(() => null),
          fetch('/api/skills').catch(() => null),
          fetch('/api/skill-levels').catch(() => null),
          fetch('/api/training-programs').catch(() => null),
          fetch('/api/masters/grades').catch(() => null),
        ]);
        if (!gRes.ok || !qRes.ok) throw new Error('Failed to fetch');
        const gJson = await gRes.json();
        const qJson = await qRes.json();
        if (!mounted) return;
        setGroups(Array.isArray(gJson) ? gJson : gJson.data ?? []);
        setQuestions(Array.isArray(qJson) ? qJson : qJson.data ?? []);
        const list = async (r: Response | null) => {
          if (!r?.ok) return [];
          const j = await r.json();
          return Array.isArray(j) ? j : j.data ?? [];
        };
        const [cl, sl, ll, pl, gl] = await Promise.all([list(cRes), list(sRes), list(lRes), list(pRes), list(grRes)]);
        setComps(cl.map((x: { id: number; name: string }) => ({ id: x.id, name: x.name })));
        setSkills(sl.map((x: { id: number; name: string }) => ({ id: x.id, name: x.name })));
        setLevels(ll.map((x: { id: number; name: string }) => ({ id: x.id, name: x.name })));
        setPrograms(pl.map((x: { id: number; name: string }) => ({ id: x.id, name: x.name })));
        setGrades(gl.map((x: { id: number; name: string }) => ({ id: x.id, name: x.name })));
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [refresh, groupFilter]);

  const opt = (list: Opt[]) => [{ label: '— None —', value: 0 }, ...list.map((x) => ({ label: x.name, value: x.id }))];
  const groupFields: FieldDef[] = [
    ...baseGroupFields,
    { name: 'competencyId', label: 'Competency', type: 'select', options: opt(comps), info: GROUP_TAG_INFO },
    { name: 'skillId', label: 'Skill', type: 'select', options: opt(skills), info: `${GROUP_TAG_INFO} Example: CNC Turning.` },
    { name: 'proficiencyLevelId', label: 'Proficiency Level', type: 'select', options: opt(levels), info: `${GROUP_TAG_INFO} Example: Level 2 questions.` },
    { name: 'trainingProgramId', label: 'Training Program', type: 'select', options: opt(programs), info: GROUP_TAG_INFO },
    { name: 'gradeId', label: 'Grade', type: 'select', options: opt(grades), info: GROUP_TAG_INFO },
    { name: 'passMark', label: 'Pass Mark %', type: 'number', min: 0, max: 100, info: 'The pass mark noted for this group. Online course tests use the pass mark from Online Course Settings or the lesson instead. Leave empty if not needed.' },
    { name: 'durationMinutes', label: 'Duration (min)', type: 'number', info: 'How long a test from this group should take, for planning. Example: 20. Leave empty if there is no set time.' },
    { name: 'randomQuestions', label: 'Randomize Questions', type: 'checkbox', helpText: 'Shuffle question order per attempt', info: 'For classroom assessments that use this group: each attempt gets the questions in a different order. Online course tests follow Online Course Settings.' },
    { name: 'negativeMarking', label: 'Negative Marking', type: 'checkbox', helpText: 'Deduct 25% of max score for wrong answers', info: 'For classroom assessments that use this group: a wrong objective answer takes off a quarter of that question\'s marks. Example: a 4-mark question answered wrong gives −1.' },
  ];

  const questionFields: FieldDef[] = [
    {
      name: 'groupId', label: 'Group', type: 'select',
      options: groups.map((g) => ({ label: g.name, value: g.id })),
      info: 'The group this question belongs to. A lesson test draws its questions from one group, so keep one group per lesson or topic. Example: "Forklift safety — Lesson 2".',
    },
    { name: 'question', label: 'Question', type: 'textarea', required: true },
    { name: 'questionType', label: 'Type', type: 'select', options: QUESTION_TYPES, required: true, info: 'Multiple Choice = one right option. Several correct answers = the employee must pick all the right ones. Short Answer and Rating are not marked automatically.' },
    {
      name: 'optionsText', label: 'Options (one per line)', type: 'textarea',
      helpText: 'For MCQ only — each line becomes one option.',
      info: 'The choices the employee picks from, one per line. Example: "Stop the machine", "Call the supervisor", "Keep working". Leave empty for True / False or Short Answer.',
    },
    { name: 'correctAnswer', label: 'Correct Answer', type: 'textarea', helpText: 'Must match an option exactly for auto-scoring. Several correct answers: one per line.', info: 'Copy the right option exactly as typed above, so the test can mark it. Example: Stop the machine. For True / False type True or False.' },
    { name: 'maxScore', label: 'Marks', type: 'number', required: true, defaultValue: 1, info: 'Marks given for a right answer. Give more to important questions. Example: 2 for a safety question, 1 for the rest.' },
    { name: 'negativeMarks', label: 'Negative marks', type: 'number', min: 0, defaultValue: 0, helpText: 'Taken off for a wrong answer in online course tests. Unanswered = 0.', info: 'Marks taken off for a wrong answer, to stop guessing. Example: 0.5. Leave 0 if a wrong answer should simply score nothing.' },
    { name: 'explanation', label: 'Explanation', type: 'textarea', helpText: 'Shown with the correct answer when the test settings allow it.', info: 'Why the answer is right, in one line. Example: "Always stop the machine before clearing a jam." Leave empty if not needed.' },
    // §24 question-level links — Category, Topic, Skill, Competency, Proficiency Level.
    { name: 'category', label: 'Category', type: 'text', info: 'Optional label to filter questions in this list. Example: Safety.' },
    { name: 'topic', label: 'Topic', type: 'text', info: 'Optional, narrower than category. Example: Lockout / tagout.' },
    { name: 'competencyId', label: 'Competency', type: 'select', options: opt(comps) },
    { name: 'skillId', label: 'Skill', type: 'select', options: opt(skills) },
    { name: 'proficiencyLevelId', label: 'Proficiency Level', type: 'select', options: opt(levels) },
  ];

  const submitGroup = async (values: Record<string, string | number | boolean>) => {
    const payload: Record<string, string | number | boolean | null> = { ...values };
    for (const key of ['competencyId', 'skillId', 'proficiencyLevelId', 'trainingProgramId', 'gradeId']) {
      payload[key] = payload[key] ? Number(payload[key]) : null;
    }
    const url = editGroupId ? `/api/question-bank-groups/${editGroupId}` : '/api/question-bank-groups';
    const res = await fetch(url, {
      method: editGroupId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setRefresh((n) => n + 1);
  };

  const submitQuestion = async (values: Record<string, string | number | boolean>) => {
    const { optionsText, ...rest } = values;
    const payload: Record<string, string | number | boolean | null | undefined> = {
      ...rest,
      options: linesToOptions(String(optionsText ?? '')),
      correctAnswer: answerToStored(String(values.correctAnswer ?? '')),
    };
    for (const key of ['groupId', 'competencyId', 'skillId', 'proficiencyLevelId']) {
      payload[key] = payload[key] ? Number(payload[key]) : null;
    }
    const url = editQId ? `/api/question-bank/${editQId}` : '/api/question-bank';
    const res = await fetch(url, {
      method: editQId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setRefresh((n) => n + 1);
  };

  const doDelete = async (kind: 'group' | 'question', id: number) => {
    const res = await fetch(`/api/${kind === 'group' ? 'question-bank-groups' : 'question-bank'}/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      setError((await res.json()).error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  // Course filter for the groups list: the courses any group is used in.
  const groupCourses = [...new Map(groups.flatMap((g) => g.usedIn ?? []).map((u) => [u.courseId, u.course])).entries()];
  const byCourse = courseFilter === '' ? groups : groups.filter((g) => g.usedIn?.some((u) => u.courseId === courseFilter));
  const groupQuery = groupSearch.trim().toLowerCase();
  const shownGroups = groupQuery
    ? byCourse.filter((g) => g.name.toLowerCase().includes(groupQuery) || (g.description ?? '').toLowerCase().includes(groupQuery))
    : byCourse;
  const activeGroup = groupFilter === '' ? undefined : groups.find((g) => g.id === groupFilter);
  const nameIn = (list: Opt[], id: number | null) => (id ? list.find((x) => x.id === id)?.name : undefined);
  const totalMarks = questions.reduce((sum, q) => sum + (Number(q.maxScore) || 0), 0);

  const editGroup = (r: Group) => { setEditGroupId(r.id); setGroupValues({ name: r.name, description: r.description ?? '', competencyId: r.competencyId ?? 0, skillId: r.skillId ?? 0, proficiencyLevelId: r.proficiencyLevelId ?? 0, trainingProgramId: r.trainingProgramId ?? 0, gradeId: r.gradeId ?? 0, passMark: r.passMark ?? '', durationMinutes: r.durationMinutes ?? '', randomQuestions: r.randomQuestions, negativeMarking: r.negativeMarking }); setGroupModal(true); };
  const addGroup = () => { setEditGroupId(null); setGroupValues({}); setGroupModal(true); };

  const qColumns: Column<Question>[] = [
    {
      key: 'question', label: 'Question', sortable: true,
      sortValue: (r) => [r.question, r.category, r.topic].filter(Boolean).join(' '),
      render: (r) => {
        const sub = [r.category, r.topic].filter(Boolean).join(' · ');
        return (
          <div className="min-w-[14rem] max-w-xl">
            <p className="line-clamp-2 font-medium" style={{ color: 'var(--text-primary)' }} title={r.question}>{r.question}</p>
            {sub && <p className="mt-0.5 truncate text-xs" style={{ color: 'var(--text-muted)' }}>{sub}</p>}
          </div>
        );
      },
    },
    ...(groupFilter === '' ? [{
      key: 'groupId', label: 'Group', sortable: true,
      sortValue: (r: Question) => groups.find((g) => g.id === r.groupId)?.name ?? '',
      render: (r: Question) => <span className="text-xs">{groups.find((g) => g.id === r.groupId)?.name ?? '—'}</span>,
    } satisfies Column<Question>] : []),
    {
      key: 'questionType', label: 'Type', sortable: true,
      sortValue: (r) => QUESTION_TYPES.find((t) => t.value === r.questionType)?.label ?? r.questionType,
      render: (r) => <TypePill type={r.questionType} />,
    },
    {
      key: 'options', label: 'Options', numeric: true,
      numericValue: (r) => parseOptions(r.options).length,
      render: (r) => { const n = parseOptions(r.options).length; return n ? `${n} opts` : <span style={{ color: 'var(--text-muted)' }}>—</span>; },
    },
    {
      key: 'correctAnswer', label: 'Key',
      sortValue: (r) => answerToLines(r.correctAnswer).split('\n').join(' '),
      render: (r) => <AnswerKey options={r.options} stored={r.correctAnswer} />,
    },
    { key: 'maxScore', label: 'Marks', sortable: true, numeric: true, numericValue: (r) => Number(r.maxScore) || 0, render: (r) => `+${Number(r.maxScore)}` },
    {
      key: 'negativeMarks', label: 'Neg.', sortable: true, numeric: true, numericValue: (r) => Number(r.negativeMarks) || 0,
      render: (r) => (Number(r.negativeMarks) > 0 ? <span style={{ color: 'var(--color-danger-text)' }}>−{Number(r.negativeMarks)}</span> : 0),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Masters · Learning"
        title="Question Bank"
        description="Reusable question groups and items that feed assessments and online course tests. Upload a sheet to add a lesson's questions in one go."
        actions={
          <>
            <Button variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={() => { window.open('/api/question-bank-groups/template', '_blank', 'noopener'); }}>
              Download template
            </Button>
            <Button variant="secondary" leftIcon={<Upload className="h-4 w-4" />} disabled={!groups.length} onClick={() => setUploadOpen(true)}>
              Upload sheet
            </Button>
            <Button variant="primary" leftIcon={<Plus className="h-4 w-4" />} onClick={() => { setEditQId(null); setQValues({ questionType: 'MCQ', maxScore: 1 }); setQModal(true); }}>
              Add question
            </Button>
          </>
        }
      />

      {error && <Alert tone="danger">{error}</Alert>}

      <div className="grid items-start gap-4 lg:grid-cols-12">
        {/* Question groups */}
        <aside className="card flex flex-col p-4 lg:col-span-4 xl:col-span-3">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              <FolderOpen className="h-4 w-4" style={{ color: 'var(--primary)' }} /> Question groups
            </h2>
            {!loading && (
              <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>
                {shownGroups.length === groups.length ? groups.length : `${shownGroups.length} of ${groups.length}`}
              </span>
            )}
          </div>

          <div className="space-y-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
              <input className="form-control form-control-icon" value={groupSearch} onChange={(e) => setGroupSearch(e.target.value)}
                placeholder="Find a group" aria-label="Find a group" />
            </div>
            {groupCourses.length > 0 && (
              <SearchableSelect value={courseFilter} options={groupCourses.map(([id, title]) => ({ label: title, value: id }))}
                onChange={(v) => setCourseFilter(v === '' ? '' : Number(v))} placeholder="All courses" />
            )}
          </div>

          <div className="mt-3 max-h-[36rem] space-y-1.5 overflow-y-auto pr-0.5">
            {loading ? (
              <TableSkeleton rows={4} />
            ) : (
              <>
                <GroupItem active={groupFilter === ''} title="All questions" onSelect={() => setGroupFilter('')}
                  meta={<Meta>{groups.length} group{groups.length === 1 ? '' : 's'}</Meta>} />
                {shownGroups.map((g) => {
                  const level = nameIn(levels, g.proficiencyLevelId);
                  const skill = nameIn(skills, g.skillId);
                  return (
                    <GroupItem key={g.id} active={groupFilter === g.id} title={g.name} onSelect={() => setGroupFilter(g.id)}
                      meta={
                        <>
                          <Meta strong>{g._count?.questions ?? 0} question{(g._count?.questions ?? 0) === 1 ? '' : 's'}</Meta>
                          {level && <Meta>{level}</Meta>}
                          {skill && <Meta>{skill}</Meta>}
                          {g.durationMinutes ? <Meta>{g.durationMinutes} min</Meta> : null}
                          {g.usedIn?.length ? <Meta tone="info">Used in {g.usedIn.length} test{g.usedIn.length === 1 ? '' : 's'}</Meta> : null}
                        </>
                      }
                      actions={
                        <>
                          <RowIconButton kind="edit" label={`Edit group ${g.name}`} onClick={() => editGroup(g)} />
                          <RowIconButton kind="delete" label={`Delete group ${g.name}`} onClick={() => setDeleteGroupId(g.id)} />
                        </>
                      } />
                  );
                })}
                {shownGroups.length === 0 && (
                  <EmptyState compact title={groups.length ? 'No group matches' : 'No question groups yet'}
                    description={groups.length ? 'Try another name or course.' : 'A group holds the questions for one lesson test or final test.'} />
                )}
              </>
            )}
          </div>

          <button type="button" onClick={addGroup}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed py-2.5 text-sm font-semibold transition-colors hover:bg-[var(--bg-hover)]"
            style={{ borderColor: 'var(--border-strong)', color: 'var(--primary)' }}>
            <FolderPlus className="h-4 w-4" /> New question group
          </button>
        </aside>

        {/* Questions */}
        <section className="min-w-0 space-y-4 lg:col-span-8 xl:col-span-9">
          <div className="card flex flex-wrap items-start justify-between gap-4 p-5">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--primary)' }}>
                {activeGroup ? 'Group' : 'All groups'}
              </p>
              <h2 className="mt-0.5 text-lg font-semibold leading-snug" style={{ color: 'var(--text-primary)' }}>
                {activeGroup ? activeGroup.name : 'Every question in the bank'}
              </h2>
              {activeGroup?.description && <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>{activeGroup.description}</p>}
              {activeGroup?.usedIn?.length ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {activeGroup.usedIn.map((u, i) => (
                    <span key={i} className="rounded-md px-2 py-0.5 text-xs" style={{ backgroundColor: 'var(--color-info-bg)', color: 'var(--color-info-text)' }}>
                      <span className="font-semibold">{u.course}</span> · {u.isFinal ? 'Final test' : u.lesson}
                    </span>
                  ))}
                </div>
              ) : activeGroup ? (
                <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>Not used by any online course test yet.</p>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <div className="flex divide-x rounded-xl border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                {(activeGroup
                  ? [
                      { label: 'Questions', value: loading ? '…' : String(questions.length) },
                      { label: 'Marks', value: loading ? '…' : String(Math.round(totalMarks * 100) / 100) },
                      ...(activeGroup.passMark != null ? [{ label: 'Pass mark', value: `${activeGroup.passMark}%` }] : []),
                      ...(activeGroup.durationMinutes ? [{ label: 'Minutes', value: String(activeGroup.durationMinutes) }] : []),
                    ]
                  : [
                      { label: 'Groups', value: loading ? '…' : String(groups.length) },
                      { label: 'Questions', value: loading ? '…' : String(questions.length) },
                      { label: 'MCQ', value: loading ? '…' : String(questions.filter((q) => q.questionType === 'MCQ').length) },
                    ]
                ).map((s) => (
                  <div key={s.label} className="px-4 py-2 text-center" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="text-lg font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{s.value}</div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{s.label}</div>
                  </div>
                ))}
              </div>
              {activeGroup && (
                <Button variant="secondary" size="sm" aria-label="Group settings" title="Group settings" onClick={() => editGroup(activeGroup)}>
                  <SlidersHorizontal className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>

          <SectionCard title="Questions" count={loading ? undefined : qf.filtered.length} flush>
            <DataTable
              variant="card"
              columns={qColumns}
              data={qf.filtered}
              loading={loading}
              filters={qf.controls}
              clientPaging
              searchPlaceholder="Search questions"
              emptyMessage={activeGroup ? 'No questions in this group yet — add one or upload a sheet.' : 'No questions yet — add one or upload a sheet.'}
              onEdit={(r) => {
                setEditQId(r.id);
                setQValues({
                  groupId: r.groupId ?? undefined,
                  question: r.question,
                  questionType: r.questionType,
                  optionsText: optionsToLines(r.options),
                  correctAnswer: answerToLines(r.correctAnswer),
                  maxScore: r.maxScore,
                  negativeMarks: Number(r.negativeMarks ?? 0),
                  explanation: r.explanation ?? '',
                  category: r.category ?? '',
                  topic: r.topic ?? '',
                  competencyId: r.competencyId ?? 0,
                  skillId: r.skillId ?? 0,
                  proficiencyLevelId: r.proficiencyLevelId ?? 0,
                });
                setQModal(true);
              }}
              onDelete={(r) => setDeleteQId(r.id)}
            />
          </SectionCard>
        </section>
      </div>

      <FormModal title={editGroupId ? 'Edit Group' : 'Add Group'} fields={groupFields} initialValues={groupValues}
        isOpen={groupModal} onClose={() => setGroupModal(false)} onSubmit={submitGroup}
        submitLabel={editGroupId ? 'Update' : 'Create'} />

      <FormModal title={editQId ? 'Edit Question' : 'Add Question'} fields={questionFields} initialValues={qValues}
        isOpen={qModal} onClose={() => setQModal(false)} onSubmit={submitQuestion}
        submitLabel={editQId ? 'Update' : 'Create'} />

      <QuestionSheetUpload key={String(groupFilter)} open={uploadOpen} onClose={() => setUploadOpen(false)} groups={groups}
        initialGroupId={groupFilter === '' ? null : groupFilter} onUploaded={() => setRefresh((n) => n + 1)} />

      <ConfirmDialog title="Delete Group" message="Delete this group? Its questions will become ungrouped."
        isOpen={deleteGroupId !== null} onConfirm={() => deleteGroupId && doDelete('group', deleteGroupId)} onClose={() => setDeleteGroupId(null)} />
      <ConfirmDialog title="Delete Question" message="Delete this question?"
        isOpen={deleteQId !== null} onConfirm={() => deleteQId && doDelete('question', deleteQId)} onClose={() => setDeleteQId(null)} />
    </div>
  );
}
