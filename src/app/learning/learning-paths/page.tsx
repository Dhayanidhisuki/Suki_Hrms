/**
 * Learning Paths — an ordered set of published courses assigned in one go
 * (e.g. "New CNC operator induction", "New developer onboarding"). Assigning a
 * path enrols each person in every course in it.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { saveError, Alert, Button, FormModal, PageHeader, SectionCard, Spinner, StatusBadge, type BadgeTone, useConfirm } from '@/components/ui';
import { empId } from '@/lib/employeeId';

interface PathCourse { courseId: number; sortOrder: number; course: { id: number; code: string; title: string; status: string; estimatedMinutes: number } }
interface Path { id: number; code: string; title: string; description: string | null; audience: string | null; status: string; courses: PathCourse[] }
interface Course { id: number; code: string; title: string; status: string; estimatedMinutes: number }

const TONE: Record<string, BadgeTone> = { DRAFT: 'neutral', PUBLISHED: 'success', ARCHIVED: 'danger' };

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
  const { confirm } = useConfirm();

  const load = useCallback(async () => {
    setLoading(true);
    const [p, c] = await Promise.all([fetch('/api/learning-paths'), fetch('/api/courses')]);
    if (p.ok) setPaths((await p.json()).data ?? []); else setError((await p.json().catch(() => ({}))).error ?? 'Failed to load');
    if (c.ok) setCourses(((await c.json()).data ?? []).filter((x: Course) => x.status !== 'ARCHIVED'));
    setLoading(false);
  }, []);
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
    const res = await fetch('/api/learning-paths', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw saveError(body, 'Create failed');
    setCreateOpen(false);
    await load();
    setEditing(body);
    setOrder([]);
    setNotice('Path created — add its courses in order, then publish.');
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

  const titleOf = (id: number) => courses.find((c) => c.id === id) ?? editing?.courses.find((c) => c.courseId === id)?.course;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Learning Paths"
        description="Ordered sets of courses — e.g. new-joiner induction or role onboarding — assigned in one go."
        actions={editing ? <Button variant="ghost" onClick={() => setEditing(null)}>Back to list</Button> : <Button variant="primary" onClick={() => setCreateOpen(true)}>+ New Path</Button>}
      />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {editing ? (
        <SectionCard title={editing.title} description={[editing.code, editing.audience].filter(Boolean).join(' · ')} actions={<StatusBadge tone={TONE[editing.status] ?? 'neutral'} dot>{editing.status}</StatusBadge>}>
          <div className="space-y-2">
            {order.length === 0 && <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No courses yet.</p>}
            {order.map((cid, i) => {
              const c = titleOf(cid);
              return (
                <div key={cid} className="flex items-center gap-2 rounded-lg border p-2 text-sm" style={{ borderColor: 'var(--border-main)' }}>
                  <span className="w-6 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>{i + 1}</span>
                  <span className="flex-1">{c ? `${c.title} (${c.estimatedMinutes} min)` : `Course #${cid}`}</span>
                  {c && c.status !== 'PUBLISHED' && <StatusBadge tone="warning">Not published</StatusBadge>}
                  <Button size="xs" variant="ghost" aria-label="Up" onClick={() => setOrder((o) => { const n = [...o]; if (i > 0) [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; })}><ArrowUp className="h-3.5 w-3.5" /></Button>
                  <Button size="xs" variant="ghost" aria-label="Down" onClick={() => setOrder((o) => { const n = [...o]; if (i < n.length - 1) [n[i + 1], n[i]] = [n[i], n[i + 1]]; return n; })}><ArrowDown className="h-3.5 w-3.5" /></Button>
                  <Button size="xs" variant="ghost" aria-label="Remove" onClick={() => setOrder((o) => o.filter((x) => x !== cid))}><Trash2 className="h-3.5 w-3.5" style={{ color: 'var(--color-danger)' }} /></Button>
                </div>
              );
            })}
            <div className="flex flex-wrap items-center gap-2">
              <select className="form-control w-80" value={addCourse} onChange={(e) => setAddCourse(e.target.value)}>
                <option value="">— Add a course —</option>
                {courses.filter((c) => !order.includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.title}{c.status !== 'PUBLISHED' ? ' (draft)' : ''}</option>)}
              </select>
              <Button variant="secondary" disabled={!addCourse} onClick={() => { setOrder((o) => [...o, Number(addCourse)]); setAddCourse(''); }}>Add</Button>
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
        <div className="grid gap-3 lg:grid-cols-2">
          {paths.map((p) => (
            <SectionCard key={p.id} title={p.title} description={[p.code, p.audience].filter(Boolean).join(' · ')} actions={<StatusBadge tone={TONE[p.status] ?? 'neutral'} dot>{p.status}</StatusBadge>}>
              <ol className="list-decimal space-y-0.5 pl-5 text-sm">
                {p.courses.map((c) => <li key={c.courseId}>{c.course.title} <span className="text-xs" style={{ color: 'var(--text-muted)' }}>({c.course.estimatedMinutes} min)</span></li>)}
              </ol>
              <div className="mt-3 flex gap-2">
                <Button size="xs" variant="secondary" onClick={() => { setEditing(p); setOrder(p.courses.map((c) => c.courseId)); }}>Open</Button>
                {p.status === 'PUBLISHED' && <Button size="xs" variant="primary" onClick={() => setAssigning(p)}>Assign</Button>}
              </div>
            </SectionCard>
          ))}
        </div>
      )}

      <FormModal
        title="New learning path"
        fields={[
          { name: 'title', label: 'Title', type: 'text', required: true, placeholder: 'e.g. New CNC operator induction' },
          { name: 'code', label: 'Code', type: 'text', helpText: 'Blank = next LP-001' },
          { name: 'audience', label: 'Who it is for', type: 'text', placeholder: 'e.g. New joiners in Production' },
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
          { name: 'employeeIds', label: 'Employees', type: 'multiselect', options: employees.map((e) => ({ label: `${empId(e)} — ${e.firstName} ${e.lastName}`, value: e.id })) },
          { name: 'departmentId', label: 'And / or a whole department', type: 'select', options: [{ label: '— None —', value: 0 }, ...departments.map((d) => ({ label: d.name, value: d.id }))] },
          { name: 'dueDate', label: 'Complete by', type: 'date' },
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
