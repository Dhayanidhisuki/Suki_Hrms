'use client';

/**
 * Learning card (Learning → Reports): pick one employee and see all their
 * learning on one page — online courses, classroom training, certificates,
 * skill levels against their job, test scores and open training needs — for
 * a period, and download it as a PDF. Data: /api/learning-card.
 */

import { useEffect, useMemo, useState } from 'react';
import { Award, BookOpen, ClipboardCheck, Download, GraduationCap, Layers, Target } from 'lucide-react';
import {
  Alert, Button, DataTable, EmptyState, KPICard, KPIGrid, PageHeader, PeriodFilter, SearchableSelect, SectionCard, StatusBadge, StatusPillTabs,
} from '@/components/ui';
import type { BadgeTone, Column } from '@/components/ui';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useReportPeriod } from '@/hooks/useReportPeriod';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId } from '@/lib/employeeId';
import { downloadFile } from '@/lib/downloadUrl';

interface Card {
  employee: { id: number; employeeCode: string; oldEmployeeCode: string | null; firstName: string; lastName: string; department: string | null; designation: string | null };
  learningKpi: number | null;
  courses: Array<{ enrollmentId: number; title: string; mandatory: boolean; status: string; progressPct: number; dueDate: string | null; completedAt: string | null; finalScore: number | null; overdue: boolean }>;
  classroom: Array<{ program: string; date: string | null; result: string | null; score: number | null; attendance: string | null; method: string | null; hours: number | null; certificateNumber: string | null }>;
  skills: Array<{ skillId: number; skill: string; current: number; currentName: string | null; required: number; requiredName: string; gap: number; expired: boolean; reachedOn: string | null; expiresOn: string | null }>;
  openNeeds: Array<{ id: number; source: string; status: string; reason: string | null }>;
  certificates: Array<{ id: number; number: string; title: string | null; issueDate: string | null; expiryDate: string | null; expired: boolean }>;
  tests: Array<{ assessment: string; attempt: number; scorePct: number; result: string; submittedAt: string | null }>;
}

const SCOPES = [{ value: 'period', label: 'For period' }, { value: 'all', label: 'Last 5 years' }];
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const statusTone = (s: string): BadgeTone => (s === 'COMPLETED' || s === 'PASS' || s === 'MET' || s === 'VALID' ? 'success' : s === 'OVERDUE' || s === 'FAIL' || s === 'EXPIRED' ? 'danger' : s === 'IN_PROGRESS' || s.startsWith('SHORT') ? 'warning' : 'neutral');
const Badge = ({ s }: { s: string }) => <StatusBadge tone={statusTone(s)} size="xs">{s.replace(/_/g, ' ')}</StatusBadge>;

export default function LearningCardPage() {
  const dir = useEmployeeDirectory();
  const [employeeId, setEmployeeId] = usePersistedState('employeeId', '');
  const [scope, setScope] = usePersistedState<'period' | 'all'>('scope', 'all');
  const { period, setPeriod, from, to, label: periodText } = useReportPeriod();
  const [card, setCard] = useState<Card | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const options = useMemo(() => [...dir.byId.values()]
    .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name))
    .map((e) => ({ value: String(e.id), label: `${e.name} (${empId(e)})${e.isActive ? '' : ' — left'}` })), [dir.byId]);

  const query = useMemo(() => {
    const q = new URLSearchParams({ employeeId });
    if (scope === 'period') { q.set('from', from); q.set('to', to); } else {
      const start = new Date(); start.setFullYear(start.getFullYear() - 5);
      q.set('from', start.toISOString().slice(0, 10));
    }
    return q;
  }, [employeeId, scope, from, to]);

  // Same fetch-in-effect shape the list screens use.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!employeeId) { setCard(null); return; }
    let live = true;
    setLoading(true);
    setError(null);
    fetch(`/api/learning-card?${query}`)
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? 'Could not load the learning card'); return j; })
      .then((j) => { if (live) setCard(j); })
      .catch((e) => { if (live) { setError(e instanceof Error ? e.message : 'Could not load the learning card'); setCard(null); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [employeeId, query]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const pdf = async () => {
    setDownloading(true);
    try {
      const q = new URLSearchParams(query);
      q.set('format', 'pdf');
      await downloadFile(`/api/learning-card?${q}`, 'Learning-Card.pdf');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not download the PDF');
    } finally {
      setDownloading(false);
    }
  };

  const courseCols: Column<Card['courses'][number]>[] = [
    { key: 'title', label: 'Course', render: (c) => <span>{c.title}{c.mandatory && <span className="ml-2"><StatusBadge tone="info" size="xs">Mandatory</StatusBadge></span>}</span> },
    { key: 'status', label: 'Status', render: (c) => <Badge s={c.overdue ? 'OVERDUE' : c.status} /> },
    { key: 'progressPct', label: 'Progress', render: (c) => `${Math.floor(c.progressPct)}%` },
    { key: 'dueDate', label: 'Due', render: (c) => day(c.dueDate) },
    { key: 'completedAt', label: 'Completed', render: (c) => day(c.completedAt) },
    { key: 'finalScore', label: 'Score', render: (c) => (c.finalScore == null ? '—' : `${c.finalScore}%`) },
  ];
  const classCols: Column<Card['classroom'][number]>[] = [
    { key: 'program', label: 'Program', render: (h) => h.program },
    { key: 'date', label: 'Date', render: (h) => day(h.date) },
    { key: 'method', label: 'Method', render: (h) => h.method ?? '—' },
    { key: 'hours', label: 'Hours', render: (h) => (h.hours == null ? '—' : h.hours) },
    { key: 'result', label: 'Result', render: (h) => (h.result || h.attendance ? <Badge s={h.result ?? h.attendance ?? ''} /> : '—') },
    { key: 'score', label: 'Score', render: (h) => (h.score == null ? '—' : h.score) },
  ];
  const certCols: Column<Card['certificates'][number]>[] = [
    { key: 'number', label: 'Certificate #', render: (c) => c.number },
    { key: 'title', label: 'For', render: (c) => c.title ?? '—' },
    { key: 'issueDate', label: 'Issued', render: (c) => day(c.issueDate) },
    { key: 'expiryDate', label: 'Expires', render: (c) => day(c.expiryDate) },
    { key: 'status', label: 'Status', render: (c) => <Badge s={c.expired ? 'EXPIRED' : 'VALID'} /> },
    {
      key: 'download', label: '', render: (c) => (
        <Button size="sm" variant="ghost" leftIcon={<Download size={16} />} onClick={() => void downloadFile(`/api/training-certificates/pdf?id=${c.id}`, `Certificate-${c.number}.pdf`).catch((e) => setError(e instanceof Error ? e.message : 'Download failed'))}>
          PDF
        </Button>
      ),
    },
  ];
  const skillCols: Column<Card['skills'][number]>[] = [
    { key: 'skill', label: 'Skill', render: (k) => k.skill },
    { key: 'required', label: 'Required', render: (k) => `L${k.required} ${k.requiredName}` },
    { key: 'current', label: 'Current', render: (k) => (k.current ? `L${k.current} ${k.currentName ?? ''}` : 'Not rated') },
    { key: 'reachedOn', label: 'Reached', render: (k) => day(k.reachedOn) },
    { key: 'expiresOn', label: 'Expires', render: (k) => day(k.expiresOn) },
    { key: 'status', label: 'Status', render: (k) => <Badge s={k.expired ? 'EXPIRED' : k.gap > 0 ? `SHORT ${k.gap}` : 'MET'} /> },
  ];
  const testCols: Column<Card['tests'][number]>[] = [
    { key: 'assessment', label: 'Assessment', render: (t) => t.assessment },
    { key: 'attempt', label: 'Attempt', render: (t) => t.attempt },
    { key: 'scorePct', label: 'Score', render: (t) => `${t.scorePct}%` },
    { key: 'result', label: 'Result', render: (t) => <Badge s={t.result} /> },
    { key: 'submittedAt', label: 'Date', render: (t) => day(t.submittedAt) },
  ];
  const needCols: Column<Card['openNeeds'][number]>[] = [
    { key: 'source', label: 'Source', render: (n) => n.source },
    { key: 'status', label: 'Status', render: (n) => <Badge s={n.status} /> },
    { key: 'reason', label: 'Reason', render: (n) => n.reason ?? '—' },
  ];

  const done = card?.courses.filter((c) => c.status === 'COMPLETED').length ?? 0;
  const overdue = card?.courses.filter((c) => c.overdue).length ?? 0;
  const short = card?.skills.filter((k) => k.gap > 0 || k.expired).length ?? 0;
  const emp = card?.employee;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Learning Card"
        description="One employee's learning on one page: courses, classroom training, certificates, skill levels and test scores. Download it as a PDF."
        actions={card && <Button variant="primary" leftIcon={<Download size={16} />} onClick={() => void pdf()} loading={downloading}>Download PDF</Button>}
      />

      <SectionCard title="Employee">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex w-80 flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Employee</label>
            <SearchableSelect value={employeeId} options={options} onChange={(v) => setEmployeeId(String(v ?? ''))} placeholder={dir.loading ? 'Loading employees…' : 'Pick an employee'} />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Period</label>
            <div className="flex flex-wrap items-center gap-2">
              <StatusPillTabs items={SCOPES} value={scope} onChange={(v) => setScope(v as 'period' | 'all')} idPrefix="card-scope" />
              <PeriodFilter value={period} onChange={setPeriod} disabled={scope === 'all'} />
            </div>
          </div>
        </div>
        <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
          The period limits classroom training, test scores and the learning KPI. Courses, certificates and skill levels are shown in full.
        </p>
      </SectionCard>

      {error && <Alert tone="danger">{error}</Alert>}

      {!employeeId && <EmptyState title="Pick an employee" description="Their learning card opens here." icon={<GraduationCap size={28} />} />}

      {emp && card && (
        <>
          <SectionCard
            title={`${[emp.firstName, emp.lastName].filter(Boolean).join(' ')} (${empId(emp)})`}
            description={[emp.designation, emp.department, scope === 'period' ? periodText : 'Last 5 years'].filter(Boolean).join(' · ')}
          >
            <KPIGrid columns={4}>
              <KPICard label="Learning KPI" value={card.learningKpi == null ? '—' : `${card.learningKpi}%`} tone="accent" subtitle={card.learningKpi == null ? 'Nothing due in the period' : 'Due courses finished on time'} />
              <KPICard label="Courses" value={`${done}/${card.courses.length}`} tone="success" subtitle={overdue ? `${overdue} overdue` : 'Completed'} />
              <KPICard label="Certificates" value={card.certificates.length} tone="info" subtitle={`${card.certificates.filter((c) => c.expired).length} expired`} />
              <KPICard label="Skills short" value={`${short}/${card.skills.length}`} tone={short ? 'warning' : 'success'} subtitle="Below the job's level or expired" />
            </KPIGrid>
          </SectionCard>

          <SectionCard title={<span className="inline-flex items-center gap-2"><BookOpen size={16} />Online courses</span>} count={card.courses.length} flush>
            <DataTable variant="card" columns={courseCols} data={card.courses} rowKey={(c) => c.enrollmentId} loading={loading} emptyMessage="No online courses assigned." />
          </SectionCard>
          <SectionCard title={<span className="inline-flex items-center gap-2"><GraduationCap size={16} />Classroom training</span>} count={card.classroom.length} flush>
            <DataTable variant="card" columns={classCols} data={card.classroom} rowKey={(h) => `${h.program}|${h.date}|${h.certificateNumber}`} loading={loading} emptyMessage="No classroom training in this period." />
          </SectionCard>
          <SectionCard title={<span className="inline-flex items-center gap-2"><Award size={16} />Certificates</span>} count={card.certificates.length} flush>
            <DataTable variant="card" columns={certCols} data={card.certificates} rowKey={(c) => c.id} loading={loading} emptyMessage="No certificates." />
          </SectionCard>
          <SectionCard title={<span className="inline-flex items-center gap-2"><Layers size={16} />Skill levels</span>} count={card.skills.length} flush>
            <DataTable variant="card" columns={skillCols} data={card.skills} rowKey={(k) => k.skillId} loading={loading} emptyMessage="No skill requirements for this job." />
          </SectionCard>
          <SectionCard title={<span className="inline-flex items-center gap-2"><ClipboardCheck size={16} />Test scores</span>} count={card.tests.length} flush>
            <DataTable variant="card" columns={testCols} data={card.tests} rowKey={(t) => `${t.assessment}|${t.attempt}|${t.submittedAt}`} loading={loading} emptyMessage="No tests in this period." />
          </SectionCard>
          <SectionCard title={<span className="inline-flex items-center gap-2"><Target size={16} />Open training needs</span>} count={card.openNeeds.length} flush>
            <DataTable variant="card" columns={needCols} data={card.openNeeds} rowKey={(n) => n.id} loading={loading} emptyMessage="No open training needs." />
          </SectionCard>
        </>
      )}
    </div>
  );
}
