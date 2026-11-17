/**
 * Courses — e-learning content for HR / L&D.
 *
 * A course is an ordered list of modules: Video (YouTube / file URL), Document
 * or Link (opens a URL), Text (read in the page) and Quiz (multiple choice,
 * graded on the server, pass mark %). Publish, then assign to people or a
 * department. Completion writes training history (learning hours), can issue a
 * certificate, and — if the course has a passed quiz — raises the linked skill.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import {
  saveError, Alert, Button, DataTable, FormModal, PageHeader, SectionCard, Spinner, StatusBadge, type Column, type BadgeTone, useConfirm,
} from '@/components/ui';
import { empId } from '@/lib/employeeId';

interface CourseRow {
  id: number; code: string; title: string; description: string | null; category: string | null; level: string | null;
  skillId: number | null; skillLevelOnCompletionId: number | null; estimatedMinutes: number; isMandatory: boolean;
  validityMonths: number | null; issueCertificate: boolean; status: string;
  _count?: { modules: number; enrollments: number }; completedCount?: number;
}
interface QuizQ { question: string; options: string[]; answer: number }
interface ModuleDraft {
  id: number | null; title: string; contentType: string; url: string; body: string; passMark: number; durationMinutes: number; quiz: QuizQ[];
}
interface Enrollment {
  id: number; status: string; source: string; progressPct: string; dueDate: string | null; completedAt: string | null;
  employee: { id: number; employeeCode: string; oldEmployeeCode: string | null; firstName: string; lastName: string } | null;
}

const STATUS_TONE: Record<string, BadgeTone> = { DRAFT: 'neutral', PUBLISHED: 'success', ARCHIVED: 'danger' };
const TYPES = [
  { value: 'VIDEO', label: 'Video (YouTube or file URL)' },
  { value: 'DOCUMENT', label: 'Document (PDF / slides URL)' },
  { value: 'LINK', label: 'Web link' },
  { value: 'TEXT', label: 'Text to read' },
  { value: 'QUIZ', label: 'Quiz (multiple choice)' },
];
const emptyModule = (): ModuleDraft => ({ id: null, title: '', contentType: 'TEXT', url: '', body: '', passMark: 70, durationMinutes: 5, quiz: [] });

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
      const [s, l, d, e] = await Promise.all([
        fetch('/api/skills?limit=500'), fetch('/api/skill-levels'), fetch('/api/masters/departments?limit=500'), fetch('/api/employees?limit=1000'),
      ]);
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
    setModules((body.modules ?? []).map((m: { id: number; title: string; contentType: string; url: string | null; body: string | null; passMark: number | null; durationMinutes: number; quizJson: string | null }) => ({
      id: m.id, title: m.title, contentType: m.contentType, url: m.url ?? '', body: m.body ?? '', passMark: m.passMark ?? 70,
      durationMinutes: m.durationMinutes, quiz: m.quizJson ? JSON.parse(m.quizJson) : [],
    })));
    const en = await fetch(`/api/courses/${row.id}/enrollments`);
    setEnrollments(en.ok ? (await en.json()).data ?? [] : []);
  };

  const headerFields = useMemo(() => [
    { name: 'title', label: 'Title', type: 'text' as const, required: true, placeholder: 'e.g. FOD prevention — e-learning' },
    { name: 'code', label: 'Code', type: 'text' as const, helpText: 'Blank = next CRS-0001' },
    { name: 'category', label: 'Category', type: 'text' as const, placeholder: 'e.g. Safety, Quality, Compliance, Technical' },
    { name: 'level', label: 'Level', type: 'select' as const, options: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'].map((v) => ({ label: v.charAt(0) + v.slice(1).toLowerCase(), value: v })) },
    { name: 'estimatedMinutes', label: 'Estimated minutes', type: 'number' as const, helpText: 'Counts toward learning hours on completion' },
    { name: 'skillId', label: 'Skill it builds (optional)', type: 'select' as const, options: [{ label: '— None —', value: 0 }, ...skills.map((s) => ({ label: s.name, value: s.id }))], helpText: 'From Learning → Skills (competencies are a separate list)' },
    { name: 'skillLevelOnCompletionId', label: 'Raise skill to (needs a passed quiz)', type: 'select' as const, options: [{ label: '— Do not change —', value: 0 }, ...levels.map((l) => ({ label: `${l.levelNumber} — ${l.name}`, value: l.id }))] },
    { name: 'validityMonths', label: 'Certificate valid for (months)', type: 'number' as const, helpText: 'Blank = no expiry' },
    { name: 'issueCertificate', label: 'Issue a certificate on completion', type: 'checkbox' as const },
    { name: 'isMandatory', label: 'Mandatory', type: 'checkbox' as const },
    { name: 'description', label: 'Description', type: 'textarea' as const },
  ], [skills, levels]);

  const createCourse = async (values: Record<string, string | number | boolean>) => {
    const res = await fetch('/api/courses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw saveError(body, 'Create failed');
    setCreateOpen(false);
    await load();
    await openEditor(body);
    setNotice('Course created — now add its modules and publish it.');
  };

  const save = async (status?: string) => {
    if (!editing) return;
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

  const columns: Column<CourseRow>[] = [
    { key: 'title', label: 'Course', render: (r) => (
      <div className="leading-tight"><div className="font-medium">{r.title}</div>
        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{[r.code, r.category, r.level?.toLowerCase()].filter(Boolean).join(' · ')}</div></div>
    ) },
    { key: 'modules', label: 'Modules', render: (r) => r._count?.modules ?? 0 },
    { key: 'minutes', label: 'Minutes', render: (r) => r.estimatedMinutes },
    { key: 'learners', label: 'Enrolled / done', render: (r) => `${r._count?.enrollments ?? 0} / ${r.completedCount ?? 0}` },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge tone={STATUS_TONE[r.status] ?? 'neutral'} dot>{r.status}</StatusBadge> },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Courses"
        description="E-learning courses built from video, document, link, text and quiz modules. Publish, then assign to people or a department."
        actions={editing
          ? <Button variant="ghost" onClick={() => setEditing(null)}>Back to list</Button>
          : <Button variant="primary" onClick={() => setCreateOpen(true)}>+ New Course</Button>}
      />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {editing ? (
        <>
          <SectionCard
            title={editing.title}
            description={`${editing.code} · ${editing.estimatedMinutes} min${editing.issueCertificate ? ' · certificate' : ''}${editing.validityMonths ? ` (${editing.validityMonths} months)` : ''}`}
            actions={<StatusBadge tone={STATUS_TONE[editing.status] ?? 'neutral'} dot>{editing.status}</StatusBadge>}
          >
            <div className="space-y-3">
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
                      <select className="form-control" value={m.contentType} onChange={(e) => setModule(i, { contentType: e.target.value })}>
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
                    <label className="mt-2 block text-xs">
                      <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>URL</span>
                      <input className="form-control" placeholder={m.contentType === 'VIDEO' ? 'https://www.youtube.com/watch?v=… or https://…/video.mp4' : 'https://…'} value={m.url} onChange={(e) => setModule(i, { url: e.target.value })} />
                    </label>
                  )}
                  {(m.contentType === 'TEXT' || m.contentType === 'VIDEO' || m.contentType === 'DOCUMENT' || m.contentType === 'LINK') && (
                    <label className="mt-2 block text-xs">
                      <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>{m.contentType === 'TEXT' ? 'Text the learner reads' : 'Notes for the learner (optional)'}</span>
                      <textarea className="form-control" rows={m.contentType === 'TEXT' ? 6 : 2} value={m.body} onChange={(e) => setModule(i, { body: e.target.value })} />
                    </label>
                  )}
                  {m.contentType === 'QUIZ' && (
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
              <Button variant="secondary" onClick={() => setModules((m) => [...m, emptyModule()])}><Plus className="mr-1 h-4 w-4" /> Add module</Button>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="secondary" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</Button>
              {editing.status !== 'PUBLISHED' && <Button variant="primary" disabled={busy || modules.length === 0} onClick={() => void save('PUBLISHED')}>Save & publish</Button>}
              {editing.status === 'PUBLISHED' && <Button variant="primary" onClick={() => setAssigning(editing)}>Assign…</Button>}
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
        <DataTable
          variant="card"
          columns={columns}
          data={rows}
          onRowClick={(r) => void openEditor(r)}
          emptyMessage="No courses yet. Click + New Course."
          renderRowActions={(r) => (
            <div className="flex gap-1.5">
              <Button size="xs" variant="secondary" onClick={() => void openEditor(r)}>Open</Button>
              {r.status === 'PUBLISHED' && <Button size="xs" variant="primary" onClick={() => setAssigning(r)}>Assign</Button>}
              <Button size="xs" variant="ghost" onClick={() => void archive(r)}>Archive</Button>
            </div>
          )}
        />
      )}

      <FormModal
        title="New course"
        fields={headerFields}
        initialValues={{ level: 'BEGINNER', estimatedMinutes: 30 }}
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        onSubmit={createCourse}
        submitLabel="Create"
        layout="two-column"
      />
      <FormModal
        title={assigning ? `Assign — ${assigning.title}` : 'Assign'}
        fields={[
          { name: 'employeeIds', label: 'Employees', type: 'multiselect', options: employees.map((e) => ({ label: `${empId(e)} — ${e.firstName} ${e.lastName}`, value: e.id })) },
          { name: 'departmentId', label: 'And / or a whole department', type: 'select', options: [{ label: '— None —', value: 0 }, ...departments.map((d) => ({ label: d.name, value: d.id }))] },
          { name: 'dueDate', label: 'Complete by', type: 'date' },
        ]}
        initialValues={{}}
        isOpen={assigning !== null}
        onClose={() => setAssigning(null)}
        onSubmit={assign}
        submitLabel="Assign"
      >
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>People already enrolled are left as they are.</p>
      </FormModal>
    </div>
  );
}
