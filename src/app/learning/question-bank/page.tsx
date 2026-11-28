'use client';

import { useState, useEffect } from 'react';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, SearchableSelect, SectionCard } from '@/components/ui';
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

export default function QuestionBankPage() {
  const [groups, setGroups] = useState<Group[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [groupFilter, setGroupFilter] = useState<number | ''>('');
  const [courseFilter, setCourseFilter] = useState<number | ''>('');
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

  const groupColumns: Column<Group>[] = [
    { key: 'name', label: 'Group', sortable: true },
    { key: 'description', label: 'Description', render: (r) => r.description ?? '—' },
    {
      key: 'usedIn', label: 'Used in',
      render: (r) => r.usedIn?.length ? (
        <div className="space-y-0.5">
          {r.usedIn.map((u, i) => (
            <div key={i} className="text-xs">
              <span className="font-medium">{u.course}</span>
              <span style={{ color: 'var(--text-muted)' }}> · {u.isFinal ? 'Final test' : u.lesson}</span>
            </div>
          ))}
        </div>
      ) : <span style={{ color: 'var(--text-muted)' }}>—</span>,
    },
    { key: 'questions', label: 'Questions', render: (r) => r._count?.questions ?? 0 },
  ];
  // Course filter for the groups list: the courses any group is used in.
  const groupCourses = [...new Map(groups.flatMap((g) => g.usedIn ?? []).map((u) => [u.courseId, u.course])).entries()];
  const shownGroups = courseFilter === '' ? groups : groups.filter((g) => g.usedIn?.some((u) => u.courseId === courseFilter));

  const qColumns: Column<Question>[] = [
    { key: 'question', label: 'Question', render: (r) => (r.question.length > 80 ? `${r.question.slice(0, 80)}…` : r.question) },
    { key: 'groupId', label: 'Group', render: (r) => groups.find((g) => g.id === r.groupId)?.name ?? '—' },
    { key: 'questionType', label: 'Type' },
    { key: 'correctAnswer', label: 'Answer', render: (r) => answerToLines(r.correctAnswer).split('\n').join(' + ') || '—' },
    { key: 'maxScore', label: 'Marks', render: (r) => Number(r.negativeMarks) > 0 ? `${r.maxScore} / −${Number(r.negativeMarks)}` : r.maxScore },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Masters · Learning"
        title="Question Bank"
        description="Reusable question groups and items that feed assessments and online course tests. Upload a sheet to add a lesson's questions in one go."
        actions={
          <>
            <Button variant="secondary" onClick={() => { setEditGroupId(null); setGroupValues({}); setGroupModal(true); }}>
              + Group
            </Button>
            <Button variant="secondary" disabled={!groups.length} onClick={() => setUploadOpen(true)}>
              Upload sheet
            </Button>
            <Button variant="primary" onClick={() => { setEditQId(null); setQValues({ questionType: 'MCQ', maxScore: 1 }); setQModal(true); }}>
              + Question
            </Button>
          </>
        }
      />

      <KPIGrid columns={3}>
        <KPICard label="Groups" value={groups.length} tone="info" />
        <KPICard label="Questions" value={questions.length} tone="info" />
        <KPICard label="MCQ" value={questions.filter((q) => q.questionType === 'MCQ').length} tone="success" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <SectionCard
        title="Question Groups"
        count={loading ? undefined : shownGroups.length}
        flush
        actions={groupCourses.length > 0 ? (
          <div className="w-56">
            <SearchableSelect value={courseFilter} options={groupCourses.map(([id, title]) => ({ label: title, value: id }))}
              onChange={(v) => setCourseFilter(v === '' ? '' : Number(v))} placeholder="All courses" />
          </div>
        ) : undefined}
      >
        <DataTable
          variant="card"
          columns={groupColumns}
          data={shownGroups}
          loading={loading}
          onRowClick={(r) => setGroupFilter(r.id)}
          onEdit={(r) => { setEditGroupId(r.id); setGroupValues({ name: r.name, description: r.description ?? '', competencyId: r.competencyId ?? 0, skillId: r.skillId ?? 0, proficiencyLevelId: r.proficiencyLevelId ?? 0, trainingProgramId: r.trainingProgramId ?? 0, gradeId: r.gradeId ?? 0, passMark: r.passMark ?? '', durationMinutes: r.durationMinutes ?? '', randomQuestions: r.randomQuestions, negativeMarking: r.negativeMarking }); setGroupModal(true); }}
          onDelete={(r) => setDeleteGroupId(r.id)}
        />
      </SectionCard>

      <SectionCard
        title="Questions"
        count={loading ? undefined : qf.filtered.length}
        flush
        actions={
          <div className="w-56">
            <SearchableSelect
              value={groupFilter}
              options={groups.map((g) => ({ label: g.name, value: g.id }))}
              onChange={(v) => setGroupFilter(v === '' ? '' : Number(v))}
              placeholder="All groups"
            />
          </div>
        }
      >
        <DataTable
          variant="card"
          columns={qColumns}
          data={qf.filtered}
          loading={loading}
          filters={qf.controls}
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
