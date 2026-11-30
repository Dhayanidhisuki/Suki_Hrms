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

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Archive, ArrowLeft, ArrowRight, Award, BookOpen, Check, ChevronDown, ChevronUp, CircleCheck, Clock, FilePen, FileText, Flag, Info, Link2,
  ListChecks, Lock, Pencil, PlayCircle, Plus, RotateCw, Save, Search, Send, Trash2, TrendingUp, TriangleAlert, UserPlus, Users, type LucideIcon,
} from 'lucide-react';
import {
  saveError, Alert, Button, Checkbox, DataTable, DateInput, EmptyState, FormModal, FormSubmitError, InfoTip, KPICard, KPIGrid, OverlayModal, PageHeader, PeriodFilter,
  SearchableSelect, SectionCard, Spinner, StatusBadge, StatusPillTabs, toneColors, type Column, type BadgeTone, useConfirm,
} from '@/components/ui';
import { useReportPeriod } from '@/hooks/useReportPeriod';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { empId } from '@/lib/employeeId';
import LessonTestEditor, { type LessonTestSettings } from '@/components/learning/LessonTestEditor';
import PageTour from '@/components/tour/PageTour';
import LessonFileUpload from '@/components/learning/LessonFileUpload';
import YouTubeLinkCheck from '@/components/learning/YouTubeLinkCheck';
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
/** /api/employees row — only what the assign dialog shows (its current job: department and designation). */
interface EmployeeLite {
  id: number; employeeCode: string; oldEmployeeCode: string | null; firstName: string; lastName: string;
  jobInfos?: Array<{ department?: { id: number; name: string } | null; designation?: { id: number; name: string } | null }>;
}

const STATUS_TONE: Record<string, BadgeTone> = { DRAFT: 'neutral', PUBLISHED: 'success', ARCHIVED: 'danger' };
const STATUS_LABEL: Record<string, string> = { DRAFT: 'Draft', PUBLISHED: 'Published', ARCHIVED: 'Archived' };
const TYPES = [
  { value: 'VIDEO', label: 'Video (upload or YouTube / file link)' },
  { value: 'DOCUMENT', label: 'Document (upload or link: PDF / slides)' },
  { value: 'LINK', label: 'Web link' },
  { value: 'TEXT', label: 'Text to read' },
  { value: 'QUIZ', label: 'Test (Question Bank or typed questions)' },
  { value: 'FINAL_TEST', label: 'Final test (last module)' },
];
/** Short chip label, colour and icon per lesson type (builder rows). */
const LESSON_TYPE: Record<string, { short: string; tone: BadgeTone; Icon: LucideIcon }> = {
  VIDEO: { short: 'Video', tone: 'info', Icon: PlayCircle },
  DOCUMENT: { short: 'Document', tone: 'warning', Icon: FileText },
  LINK: { short: 'Web link', tone: 'neutral', Icon: Link2 },
  TEXT: { short: 'Reading', tone: 'success', Icon: BookOpen },
  QUIZ: { short: 'Test', tone: 'accent', Icon: ListChecks },
  FINAL_TEST: { short: 'Final test', tone: 'danger', Icon: Flag },
};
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

// ── Presentation helpers (colours are tokens only — 4 themes × light/dark) ──
const TILE_TONES: BadgeTone[] = ['info', 'warning', 'accent', 'danger', 'success'];
const SOLID: Record<BadgeTone, string> = {
  info: 'var(--color-info)', warning: 'var(--color-warning)', accent: 'var(--primary)', danger: 'var(--color-danger)', success: 'var(--color-success)', neutral: 'var(--text-muted)',
};
/** A stable colour per key (category, skill, person) so the same thing always reads the same. */
const toneFor = (key: string | number | null | undefined): BadgeTone => {
  let h = 0;
  for (const c of String(key ?? '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TILE_TONES[h % TILE_TONES.length] ?? 'info';
};
/** "SAFE" / "CNC" from the category (or title) for the cover tile. */
const coverAbbr = (r: CourseRow) => ((r.category || r.title || 'Course').trim().split(/[\s&/,.-]+/).find(Boolean) ?? 'CRS').slice(0, 4).toUpperCase();
/** "01" from CRS-0001 — the course's running number. */
const coverNo = (r: CourseRow) => {
  const m = /(\d+)\s*$/.exec(r.code ?? '');
  return String(m ? Number(m[1]) : r.id).padStart(2, '0');
};
const initials = (first: string, last: string) => `${first.trim()[0] ?? ''}${last.trim()[0] ?? ''}`.toUpperCase() || '?';
const muted = { color: 'var(--text-muted)' } as const;
const fieldLabel = 'mb-1 flex items-center gap-1 text-xs font-medium';

function CoverTile({ row }: { row: CourseRow }) {
  const tone = toneFor(row.category || row.title);
  return (
    <span
      aria-hidden
      className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl leading-none shadow-sm"
      style={{ backgroundColor: SOLID[tone], color: 'var(--primary-foreground)' }}
    >
      <span className="text-[8px] font-bold tracking-wider opacity-90">{coverAbbr(row)}</span>
      <span className="mt-0.5 text-sm font-bold tabular-nums">{coverNo(row)}</span>
    </span>
  );
}

function Bar({ pct, color, className = 'w-24' }: { pct: number; color: string; className?: string }) {
  return (
    <span className={`relative inline-block h-1.5 shrink-0 overflow-hidden rounded-full ${className}`} style={{ backgroundColor: 'var(--border-main)' }} aria-hidden>
      <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max(0, Math.min(100, pct))}%`, backgroundColor: color }} />
    </span>
  );
}

function Avatar({ id, first, last }: { id: number; first: string; last: string }) {
  const c = toneColors(toneFor(id));
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold" style={{ backgroundColor: c.bg, color: c.fg }} aria-hidden>
      {initials(first, last)}
    </span>
  );
}

/** On/off switch for a course setting. */
function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
      style={{ backgroundColor: checked ? 'var(--primary)' : 'var(--border-strong)' }}
    >
      <span className="inline-block h-5 w-5 rounded-full shadow transition-transform" style={{ backgroundColor: 'var(--primary-foreground)', transform: checked ? 'translateX(22px)' : 'translateX(2px)' }} />
    </button>
  );
}

function ToggleRow({ title, hint, checked, onChange, children }: { title: string; hint: string; checked: boolean; onChange: (v: boolean) => void; children?: ReactNode }) {
  return (
    <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</p>
          <p className="mt-0.5 text-xs" style={muted}>{hint}</p>
        </div>
        <Toggle checked={checked} onChange={onChange} label={title} />
      </div>
      {children}
    </div>
  );
}

/** A number box with its unit inside ("14 days", "12 months"). */
function UnitInput({ value, onChange, unit, placeholder, min, max }: { value: number | string; onChange: (v: string) => void; unit: string; placeholder?: string; min?: number; max?: number }) {
  return (
    <div className="relative">
      <input type="number" min={min} max={max} className="form-control" style={{ paddingRight: '4.25rem' }} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs" style={muted}>{unit}</span>
    </div>
  );
}

export default function CoursesPage() {
  const [rows, setRows] = useState<CourseRow[]>([]);
  const [skills, setSkills] = useState<Array<{ id: number; name: string }>>([]);
  const [levels, setLevels] = useState<Array<{ id: number; levelNumber: number; name: string }>>([]);
  const [departments, setDepartments] = useState<Array<{ id: number; name: string }>>([]);
  const [employees, setEmployees] = useState<EmployeeLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<CourseRow | null>(null);
  const [modules, setModules] = useState<ModuleDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [assigning, setAssigning] = useState<CourseRow | null>(null);
  // Bulk assign (2026-11-30, Suresh): ticked course rows → one dialog → every ticked course.
  const [selectedCourses, setSelectedCourses] = useState<Set<number>>(() => new Set());
  const [assignBulk, setAssignBulk] = useState<CourseRow[] | null>(null);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  /** Assign dialog, skill-linked course: each employee's current level of that skill (employeeId → level number). */
  const [assignLevels, setAssignLevels] = useState<Map<number, number> | null>(null);
  const [assignPicked, setAssignPicked] = useState<number[]>([]);
  // Assign dialog: list filters, the whole-department pick, the due date, and the send state.
  const [assignQuery, setAssignQuery] = useState('');
  const [assignDeptFilter, setAssignDeptFilter] = useState('');
  const [assignDesigFilter, setAssignDesigFilter] = useState('');
  const [assignTab, setAssignTab] = useState<'all' | 'eligible' | 'at'>('all');
  const [assignDept, setAssignDept] = useState<number | ''>('');
  const [assignDue, setAssignDue] = useState('');
  const [assignBusy, setAssignBusy] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);
  /** Builder: the lesson whose editor is open (one at a time), for the course it belongs to. */
  const [openLesson, setOpenLesson] = useState<{ courseId: number; index: number } | null>(null);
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
  const levelNameOf = (n: number) => levels.find((l) => l.levelNumber === n)?.name ?? '';
  const skillName = (id: number | null | undefined) => (id ? skills.find((s) => s.id === id)?.name ?? 'Skill' : '');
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

  const resetAssignPicker = () => {
    setAssignPicked([]);
    setAssignLevels(null);
    setAssignQuery('');
    setAssignDeptFilter('');
    setAssignDesigFilter('');
    setAssignTab('all');
    setAssignDept('');
    setAssignDue('');
    setAssignError(null);
  };
  const openBulkAssign = (list: CourseRow[]) => {
    setAssigning(null);
    resetAssignPicker();
    setAssignBulk(list);
  };
  const closeAssign = () => { setAssigning(null); setAssignBulk(null); };

  const openAssign = useCallback(async (row: CourseRow) => {
    setAssignBulk(null);
    setAssigning(row);
    setAssignPicked([]);
    setAssignLevels(null);
    setAssignQuery('');
    setAssignDeptFilter('');
    setAssignDesigFilter('');
    setAssignTab('all');
    setAssignDept('');
    setAssignDue('');
    setAssignError(null);
    if (!row.skillId) return;
    const res = await fetch(`/api/employee-skill-levels?skillId=${row.skillId}`);
    if (!res.ok) return;
    const j = await res.json().catch(() => ({}));
    const list: Array<{ employeeId: number; currentLevel?: { levelNumber: number } | null }> = Array.isArray(j) ? j : j.data ?? [];
    setAssignLevels(new Map(list.filter((x) => x.currentLevel).map((x) => [x.employeeId, x.currentLevel!.levelNumber])));
  }, []);

  const assign = async (values: { employeeIds: number[]; departmentId: number | null; dueDate: string }) => {
    const targets = assignBulk ?? (assigning ? [assigning] : []);
    if (!targets.length) return;
    const payload = JSON.stringify({ employeeIds: values.employeeIds, departmentId: values.departmentId ? Number(values.departmentId) : null, dueDate: values.dueDate || null });
    // One call per course (the single-course assign, unchanged); a failed course doesn't stop the rest.
    let created = 0;
    let existing = 0;
    const failed: string[] = [];
    for (const c of targets) {
      const res = await fetch(`/api/courses/${c.id}/assign`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (targets.length === 1) throw saveError(body, 'Assign failed');
        failed.push(`${c.title}: ${body.error ?? 'failed'}`);
        continue;
      }
      created += body.created ?? 0;
      existing += body.existing ?? 0;
    }
    if (failed.length === targets.length) throw new Error(failed.join(' · '));
    const bulk = assignBulk !== null;
    closeAssign();
    if (bulk) setSelectedCourses(new Set());
    setNotice(`${bulk ? `Assigned ${targets.length - failed.length} course(s)` : 'Assigned'}: ${created} new enrolment(s), ${existing} already enrolled. They see it under Services → My Courses.`);
    if (failed.length) setError(`Not assigned — ${failed.join(' · ')}`);
    await load();
    if (editing) await openEditor(editing);
  };
  const submitAssign = async () => {
    setAssignBusy(true);
    setAssignError(null);
    try {
      await assign({ employeeIds: assignPicked, departmentId: assignDept === '' ? null : assignDept, dueDate: assignDue });
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : 'Assign failed');
    } finally {
      setAssignBusy(false);
    }
  };

  const setModule = (i: number, patch: Partial<ModuleDraft>) => setModules((m) => m.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, d: -1 | 1) => setModules((m) => {
    const n = [...m]; const t = i + d; if (t < 0 || t >= n.length) return m; [n[i], n[t]] = [n[t], n[i]]; return n;
  });

  // Builder: one lesson editor open at a time; it follows its lesson when lessons move or go.
  const openIdx = editing && openLesson?.courseId === editing.id ? openLesson.index : null;
  const setOpenIdx = (i: number | null) => setOpenLesson(editing && i != null ? { courseId: editing.id, index: i } : null);
  const addLesson = () => {
    setModules((m) => [...m, emptyModule()]);
    setOpenIdx(modules.length);
  };
  const moveLesson = (i: number, d: -1 | 1) => {
    const t = i + d;
    if (t < 0 || t >= modules.length) return;
    move(i, d);
    if (openIdx === i) setOpenIdx(t);
    else if (openIdx === t) setOpenIdx(i);
  };
  const removeLesson = (i: number) => {
    setModules((x) => x.filter((_, j) => j !== i));
    if (openIdx === i) setOpenIdx(null);
    else if (openIdx != null && openIdx > i) setOpenIdx(openIdx - 1);
  };

  // ── List: period (created date) → dropdowns → status; KPIs follow everything but the status pick. ──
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
  const categories = useMemo(() => [...new Set(rows.map((r) => r.category?.trim()).filter((c): c is string => !!c))].sort(), [rows]);

  const columns: Column<CourseRow>[] = [
    {
      key: 'title', label: 'Course', sortable: true,
      sortValue: (r) => [r.title, r.code, r.category, r.description].filter(Boolean).join(' '),
      render: (r) => (
        <div className="flex min-w-[16rem] max-w-[22rem] items-start gap-3 py-1">
          <CoverTile row={r} />
          <div className="min-w-0 leading-tight">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{r.title}</span>
              {r.isMandatory && <StatusBadge tone="danger">Mandatory</StatusBadge>}
              {r.issueCertificate && <span title="Issues a certificate" className="inline-flex"><Award className="h-3.5 w-3.5" style={{ color: 'var(--color-warning)' }} aria-label="Issues a certificate" /></span>}
            </div>
            <div className="mt-0.5 line-clamp-2 text-[11px]" style={muted}>
              {[r.code, r.category, r.description].filter(Boolean).join(' · ')}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'skill', label: 'Target skill & level', sortable: true,
      sortValue: (r) => skillStep(r) ?? 'General',
      render: (r) => {
        const step = skillStep(r);
        return step
          ? <StatusBadge tone={toneFor(r.skillId)} dot>{step}</StatusBadge>
          : <span className="text-xs" style={muted}>General course</span>;
      },
    },
    {
      key: 'content', label: 'Content', sortable: true,
      sortValue: (r) => r.estimatedMinutes,
      render: (r) => {
        const n = r._count?.modules ?? 0;
        return (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs" style={{ color: 'var(--text-secondary)' }}>
            <Clock className="h-3.5 w-3.5" style={muted} aria-hidden />
            {n} lesson{n === 1 ? '' : 's'} · {r.estimatedMinutes} min
          </span>
        );
      },
    },
    {
      key: 'repeat', label: 'Repeat / refresher', sortable: true,
      sortValue: (r) => r.repeatEveryMonths ?? null,
      render: (r) => (r.repeatEveryMonths ? (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs" style={{ color: 'var(--text-secondary)' }}>
          <RotateCw className="h-3.5 w-3.5" style={muted} aria-hidden /> Every {r.repeatEveryMonths} month{r.repeatEveryMonths === 1 ? '' : 's'}
        </span>
      ) : <span style={muted}>—</span>),
    },
    {
      key: 'learners', label: 'Enrolled & completion', sortable: true,
      sortValue: (r) => { const e = r._count?.enrollments ?? 0; return e ? (r.completedCount ?? 0) / e : null; },
      render: (r) => {
        const enrolled = r._count?.enrollments ?? 0;
        if (!enrolled) return <span className="text-xs" style={muted}>No learners yet</span>;
        const pct = Math.round(((r.completedCount ?? 0) / enrolled) * 100);
        const color = pct >= 70 ? 'var(--color-success)' : pct >= 40 ? 'var(--color-warning)' : 'var(--text-muted)';
        return (
          <span className="inline-flex items-center gap-2 whitespace-nowrap text-xs" title={`${r.completedCount ?? 0} of ${enrolled} completed`}>
            <Bar pct={pct} color={color} />
            <span className="font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{pct}%</span>
            <span className="tabular-nums" style={muted}>({enrolled})</span>
          </span>
        );
      },
    },
    {
      key: 'status', label: 'Status', sortable: true,
      sortValue: (r) => r.status,
      render: (r) => <StatusBadge tone={STATUS_TONE[r.status] ?? 'neutral'} dot>{STATUS_LABEL[r.status] ?? r.status}</StatusBadge>,
    },
  ];

  // ── Builder: lesson checks shared by the stage pipeline and the lesson rows. ──
  const questionsOf = (id: number | '') => (id === '' ? 0 : testGroups.find((g) => g.id === id)?._count?.questions ?? 0);
  const isTest = (m: ModuleDraft) => m.contentType === 'FINAL_TEST' || m.contentType === 'QUIZ' || (m.contentType === 'VIDEO' && m.testGroupId !== '');
  const lacksQuestions = (m: ModuleDraft) => (m.contentType === 'QUIZ' && m.testGroupId === '' ? m.quiz.length === 0 : questionsOf(m.testGroupId) === 0);
  /** What a lesson asks of the learner, or what it still lacks — the chips on its row. */
  const lessonChips = (m: ModuleDraft): Array<{ text: string; tone: BadgeTone; warn?: boolean }> => {
    const chips: Array<{ text: string; tone: BadgeTone; warn?: boolean }> = [];
    if (m.contentType === 'VIDEO') chips.push(m.url ? { text: `Watch ${m.requiredWatchPct}% required`, tone: 'info' } : { text: 'No video yet', tone: 'warning', warn: true });
    if (m.contentType === 'DOCUMENT') chips.push(m.url ? { text: 'Read the document', tone: 'neutral' } : { text: 'No file yet', tone: 'warning', warn: true });
    if (m.contentType === 'LINK') chips.push(m.url ? { text: 'Open the link', tone: 'neutral' } : { text: 'No link yet', tone: 'warning', warn: true });
    if (m.contentType === 'TEXT') chips.push(m.body.trim() ? { text: 'Read the text', tone: 'neutral' } : { text: 'No text yet', tone: 'warning', warn: true });
    if (isTest(m)) {
      const prefix = m.contentType === 'VIDEO' ? 'Test · ' : '';
      const tone: BadgeTone = m.contentType === 'FINAL_TEST' ? 'danger' : 'accent';
      if (lacksQuestions(m)) chips.push({ text: 'No questions added yet', tone: 'warning', warn: true });
      else if (m.contentType === 'QUIZ' && m.testGroupId === '') chips.push({ text: `${m.quiz.length} question${m.quiz.length === 1 ? '' : 's'} · pass ${m.passMark}%`, tone });
      else { const q = questionsOf(m.testGroupId); chips.push({ text: `${prefix}${q} question${q === 1 ? '' : 's'}`, tone }); }
    }
    return chips;
  };

  // Stage pipeline: New course → Add lessons → Upload questions → Publish → Assign.
  const stages: Stage[] = (() => {
    if (!editing) return [];
    const tests = modules.filter(isTest);
    const missing = tests.filter(lacksQuestions);
    const published = editing.status === 'PUBLISHED';
    const raw: Stage[] = [
      { key: 'course', label: 'New course', state: 'done', hint: editing.code },
      {
        key: 'lessons', label: 'Add lessons', state: modules.length ? 'done' : 'todo',
        hint: modules.length ? `${modules.length} lesson${modules.length === 1 ? '' : 's'}` : 'Videos, documents, tests',
        actionLabel: '+ Add lesson', onAction: addLesson,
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
  const assignFromLevel = assigning?.skillId ? levelNo(assigning.skillFromLevelId) : null;
  const assignPeople = (() => {
    const base = employees.map((e) => {
      const cur = assignLevels?.get(e.id) ?? null;
      const job = e.jobInfos?.[0];
      const at = assignToLevel != null && assignLevels !== null && cur != null && cur >= assignToLevel;
      return { e, cur, at, dept: job?.department?.name ?? '', desig: job?.designation?.name ?? '' };
    });
    return [...base.filter((p) => !p.at), ...base.filter((p) => p.at)];
  })();
  const assignDeptNames = [...new Set(assignPeople.map((p) => p.dept).filter(Boolean))].sort();
  const assignDesigNames = [...new Set(assignPeople.map((p) => p.desig).filter(Boolean))].sort();
  const assignQ = assignQuery.trim().toLowerCase();
  const assignFiltered = assignPeople.filter((p) => (!assignDeptFilter || p.dept === assignDeptFilter)
    && (!assignDesigFilter || p.desig === assignDesigFilter)
    && (!assignQ || `${empId(p.e)} ${p.e.employeeCode} ${p.e.firstName} ${p.e.lastName}`.toLowerCase().includes(assignQ)));
  const assignEligible = assignFiltered.filter((p) => !p.at);
  const assignShown = assignTab === 'eligible' ? assignEligible : assignTab === 'at' ? assignFiltered.filter((p) => p.at) : assignFiltered;
  const assignShownPicked = assignShown.filter((p) => assignPicked.includes(p.e.id)).length;
  const togglePick = (id: number, on: boolean) => setAssignPicked((s) => (on ? (s.includes(id) ? s : [...s, id]) : s.filter((x) => x !== id)));
  const pickMany = (ids: number[], on: boolean) => setAssignPicked((s) => (on ? [...new Set([...s, ...ids])] : s.filter((x) => !ids.includes(x))));
  /** "Target match" / "Already at L3 — refresher only" … for one person, from their current level. */
  const assignFit = (cur: number | null, at: boolean): { text: string; tone: BadgeTone; warn?: boolean } | null => {
    if (assignToLevel == null) return null;
    if (assignLevels === null) return { text: 'Loading…', tone: 'neutral' };
    if (at) return { text: `Already at L${cur} — refresher only`, tone: 'warning', warn: true };
    if (cur == null) return { text: 'No level yet', tone: 'neutral' };
    if (assignFromLevel != null && cur < assignFromLevel) return { text: `Below L${assignFromLevel} — check the pre-requisite`, tone: 'info' };
    return { text: `Target match (L${cur} → L${assignToLevel})`, tone: 'success' };
  };
  const levelTone = (n: number): BadgeTone => (n <= 1 ? 'info' : n === 2 ? 'warning' : n === 3 ? 'success' : 'accent');
  const assignAlreadyThere = assignToLevel == null || !assignLevels
    ? []
    : employees.filter((e) => assignPicked.includes(e.id) && (assignLevels.get(e.id) ?? -1) >= assignToLevel);

  // Builder lesson totals (the "calculated curriculum" line).
  const lessonMinutes = modules.reduce((s, m) => s + (Number(m.durationMinutes) || 0), 0);
  const firstVideo = modules.findIndex((x) => x.contentType === 'VIDEO');
  const firstTestable = modules.findIndex((x) => x.contentType === 'VIDEO' || x.contentType === 'QUIZ' || x.contentType === 'FINAL_TEST');
  const stepErr = editing?.skillId ? levelStepError(editing.skillFromLevelId, editing.skillLevelOnCompletionId) : null;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={editing ? 'Learning · Online courses · Course builder' : 'Learning'}
        title={editing ? `Course builder — ${editing.title || 'Untitled course'}` : 'Online Courses'}
        description={editing
          ? 'Course details, the skill step it teaches, and the lessons in the order learners take them.'
          : 'Build courses from videos, documents, reading and tests, link them to a skill step, then assign them to people or a department.'}
        actions={editing ? (
          <div className="flex flex-wrap items-center gap-2">
            {/* Pluto's course-builder tutorial; the page's Tutorial switch turns it off too. */}
            <PageTour tourId={`${COURSES_TOUR_ID}.editor`} onOffId={COURSES_TOUR_ID} steps={COURSES_EDITOR_TOUR} variant="replay-link" />
            <Button variant="ghost" onClick={() => setEditing(null)} leftIcon={<ArrowLeft className="h-4 w-4" />}>Back to courses</Button>
            <span className="flex flex-wrap items-center gap-2" data-tour="publish">
              <Button variant="secondary" disabled={busy} onClick={() => void save()} leftIcon={<Save className="h-4 w-4" />}>{busy ? 'Saving…' : 'Save'}</Button>
              {editing.status !== 'PUBLISHED' && (
                <Button variant="primary" disabled={busy || modules.length === 0} onClick={() => void save('PUBLISHED')} leftIcon={<Send className="h-4 w-4" />}>Save & publish</Button>
              )}
              {editing.status === 'PUBLISHED' && (
                <Button variant="primary" onClick={() => void openAssign(editing)} leftIcon={<UserPlus className="h-4 w-4" />}>Assign…</Button>
              )}
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <PageTour tourId={COURSES_TOUR_ID} steps={COURSES_PAGE_TOUR} ready={!loading} />
            <span data-tour="add-course"><Button variant="primary" onClick={() => setCreateOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>New course</Button></span>
          </div>
        )}
      />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {editing ? (
        <>
          <CoursePipeline stages={stages} />

          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            {/* ── Course details ── */}
            <SectionCard
              title="Course details"
              description={`${editing.code} · basic details and the skill it builds`}
              actions={<StatusBadge tone={STATUS_TONE[editing.status] ?? 'neutral'} dot size="sm">{STATUS_LABEL[editing.status] ?? editing.status}</StatusBadge>}
            >
              <div className="space-y-4">
                <label className="block">
                  <span className={fieldLabel} style={muted}>Course title <span style={{ color: 'var(--color-danger)' }}>*</span></span>
                  <input className="form-control" value={editing.title} placeholder="e.g. Fire safety basics" onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
                </label>
                <label className="block">
                  <span className={fieldLabel} style={muted}>Category</span>
                  <input className="form-control" list="course-categories" value={editing.category ?? ''} placeholder="e.g. Safety, Quality, Technical"
                    onChange={(e) => setEditing({ ...editing, category: e.target.value || null })} />
                  <datalist id="course-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
                </label>

                {/* Target skill progression */}
                <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <p className="flex items-center gap-1 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Target skill progression <InfoTip text={SKILL_TIP} /></p>
                    {editing.skillId
                      ? <StatusBadge tone={toneFor(editing.skillId)} dot>{skillName(editing.skillId)}</StatusBadge>
                      : <StatusBadge tone="neutral">General course</StatusBadge>}
                  </div>
                  <label className="block">
                    <span className={fieldLabel} style={muted}>Associated skill</span>
                    <select className="form-control" value={editing.skillId ?? 0}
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
                      <p className="mb-1 mt-3 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Level step</p>
                      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2">
                        <label className="block">
                          <span className={fieldLabel} style={muted}>Takes the employee from <InfoTip text='The level the learner is at before this course. "Any level" if it suits everyone.' /></span>
                          <select className="form-control" value={editing.skillFromLevelId ?? 0}
                            onChange={(e) => setEditing({ ...editing, skillFromLevelId: Number(e.target.value) || null })}>
                            <option value={0}>Any level</option>
                            {levels.map((l) => <option key={l.id} value={l.id}>{`${l.levelNumber} · ${l.name}`}</option>)}
                          </select>
                        </label>
                        <ArrowRight className="mb-3 h-4 w-4" style={muted} aria-hidden />
                        <label className="block">
                          <span className={fieldLabel} style={muted}>to <InfoTip text='The level the learner reaches after passing the final test. Must be higher than the "from" level.' /></span>
                          <select className="form-control" value={editing.skillLevelOnCompletionId ?? 0}
                            style={stepErr ? { borderColor: 'var(--color-danger)' } : undefined}
                            onChange={(e) => setEditing({ ...editing, skillLevelOnCompletionId: Number(e.target.value) || null })}>
                            <option value={0}>— Do not change —</option>
                            {levels.map((l) => <option key={l.id} value={l.id}>{`${l.levelNumber} · ${l.name}`}</option>)}
                          </select>
                        </label>
                      </div>
                      <p className="mt-2 flex items-center gap-1 text-[11px] italic" style={{ color: stepErr ? 'var(--color-danger)' : 'var(--text-muted)' }}>
                        <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        {stepErr ? 'The "to" level must be higher than the "from" level.' : '"to" must be a higher level than "from".'}
                      </p>
                    </>
                  ) : (
                    <p className="mt-2 text-[11px]" style={muted}>No skill — a general course (safety, policy, induction).</p>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className={fieldLabel} style={muted}>Length <InfoTip text="About how long the whole course takes. Counted as learning hours when completed." /></span>
                    <UnitInput min={0} unit="minutes" value={editing.estimatedMinutes ?? 0} onChange={(v) => setEditing({ ...editing, estimatedMinutes: Number(v) || 0 })} />
                  </label>
                  <label className="block" data-tour="course-repeat">
                    <span className={fieldLabel} style={muted}>Repeat every <InfoTip text="For refreshers: the course opens again this many months after the employee completes it. Blank = once. A video lesson can use a different video for repeats." /></span>
                    <UnitInput min={1} max={120} unit="months" placeholder="—" value={editing.repeatEveryMonths ?? ''}
                      onChange={(v) => setEditing({ ...editing, repeatEveryMonths: v ? Number(v) : null })} />
                  </label>
                </div>

                <ToggleRow title="Mandatory course" hint="Everyone it is assigned to must finish it. Shows as mandatory in their course list."
                  checked={!!editing.isMandatory} onChange={(v) => setEditing({ ...editing, isMandatory: v })} />
                <ToggleRow title="Issue a certificate on completion" hint="Given when the learner finishes every lesson and passes its tests."
                  checked={!!editing.issueCertificate} onChange={(v) => setEditing({ ...editing, issueCertificate: v })}>
                  {editing.issueCertificate && (
                    <label className="mt-3 block max-w-[14rem]">
                      <span className={fieldLabel} style={muted}>Certificate valid for</span>
                      <UnitInput min={1} unit="months" placeholder="No expiry" value={editing.validityMonths ?? ''}
                        onChange={(v) => setEditing({ ...editing, validityMonths: v ? Number(v) : null })} />
                    </label>
                  )}
                </ToggleRow>

                <label className="block">
                  <span className={fieldLabel} style={muted}>What the employee will learn</span>
                  <textarea className="form-control" rows={4} value={editing.description ?? ''} placeholder="One or two lines shown on the course card."
                    onChange={(e) => setEditing({ ...editing, description: e.target.value || null })} />
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5" style={{ borderColor: 'color-mix(in srgb, var(--primary) 30%, var(--border-main))', backgroundColor: 'var(--primary-light)' }}>
                  <span className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                    <Clock className="h-4 w-4" style={{ color: 'var(--primary)' }} aria-hidden /> Lessons add up to
                  </span>
                  <span className="rounded-lg px-2.5 py-1 text-sm font-bold tabular-nums" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--primary)' }}>
                    {modules.length} lesson{modules.length === 1 ? '' : 's'} · {lessonMinutes} min
                  </span>
                </div>
              </div>
            </SectionCard>

            {/* ── Course lessons ── */}
            <SectionCard
              title="Course lessons"
              count={modules.length}
              description="Learners take them in this order — use the arrows to move a lesson."
              actions={<span data-tour="add-module" className="inline-flex"><Button variant="primary" size="sm" onClick={addLesson} leftIcon={<Plus className="h-4 w-4" />}>Add lesson</Button></span>}
            >
              <div className="space-y-3">
                {modules.length === 0 && (
                  <EmptyState compact icon={<BookOpen className="h-6 w-6" />} title="No lessons yet" description="Add the first one — a video, a document, some reading or a test." />
                )}
                {modules.map((m, i) => {
                  const meta = LESSON_TYPE[m.contentType] ?? LESSON_TYPE.TEXT!;
                  const tc = toneColors(meta.tone);
                  const open = openIdx === i;
                  const chips = lessonChips(m);
                  const warn = chips.some((c) => c.warn);
                  const final = m.contentType === 'FINAL_TEST';
                  const finalNotLast = final && i !== modules.length - 1;
                  const look = open
                    ? { bg: 'var(--bg-card)', border: 'var(--primary)' }
                    : final
                      ? { bg: 'color-mix(in srgb, var(--color-danger) 6%, var(--bg-card))', border: 'color-mix(in srgb, var(--color-danger) 40%, var(--border-main))' }
                      : warn
                        ? { bg: 'var(--color-warning-bg)', border: 'color-mix(in srgb, var(--color-warning) 45%, var(--border-main))' }
                        : { bg: 'var(--bg-card)', border: 'var(--border-main)' };
                  return (
                    <div key={i} className={`rounded-xl border p-3 transition-shadow ${open ? 'shadow-md ring-2 ring-[var(--primary-light)]' : ''}`} style={{ backgroundColor: look.bg, borderColor: look.border }}>
                      {/* Row: order · number · type · title · minutes · requirement · edit / delete */}
                      <div className="flex flex-wrap items-center gap-2" data-tour={i === firstVideo && !open ? 'module-url' : undefined}>
                        <div className="flex shrink-0 flex-col">
                          <button type="button" className="rounded p-0.5 hover:bg-[var(--bg-hover)] disabled:opacity-30" disabled={i === 0} onClick={() => moveLesson(i, -1)} aria-label="Move up" style={muted}>
                            <ChevronUp className="h-3.5 w-3.5" />
                          </button>
                          <button type="button" className="rounded p-0.5 hover:bg-[var(--bg-hover)] disabled:opacity-30" disabled={i === modules.length - 1} onClick={() => moveLesson(i, 1)} aria-label="Move down" style={muted}>
                            <ChevronDown className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <span
                          className="flex h-7 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold tabular-nums"
                          style={open || final
                            ? { backgroundColor: final ? 'var(--color-danger)' : 'var(--primary)', color: 'var(--primary-foreground)' }
                            : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
                        >
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        {/* Type chip — the select sits invisibly on top, so the chip stays short while the list keeps the full descriptions. */}
                        <label
                          className="relative inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold focus-within:ring-2 focus-within:ring-[var(--primary)]"
                          style={{ backgroundColor: tc.bg, color: tc.fg, borderColor: `color-mix(in srgb, ${tc.fg} 30%, transparent)` }}
                          data-tour={i === 0 ? 'module-type' : undefined}
                          title={TYPES.find((t) => t.value === m.contentType)?.label}
                        >
                          <meta.Icon className="h-3.5 w-3.5" aria-hidden />
                          {meta.short}
                          <ChevronDown className="h-3 w-3 opacity-70" aria-hidden />
                          <select aria-label={`Lesson ${i + 1} type`} className="absolute inset-0 cursor-pointer opacity-0" value={m.contentType} onChange={(e) => setModule(i, { contentType: e.target.value })}>
                            {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                          </select>
                        </label>
                        <button type="button" onClick={() => setOpenIdx(open ? null : i)} className="min-w-0 flex-1 truncate text-left text-sm font-semibold" style={{ color: m.title.trim() ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                          {m.title.trim() || 'Untitled lesson'}
                        </button>
                        <span className="shrink-0 text-xs tabular-nums" style={muted}>{m.durationMinutes || 0} min</span>
                        <span className="flex flex-wrap items-center gap-1" data-tour={i === firstTestable && !open ? 'module-test' : undefined}>
                          {chips.map((c) => (
                            <StatusBadge key={c.text} tone={c.tone}>
                              {c.warn && <TriangleAlert className="h-3 w-3" aria-hidden />}
                              {c.text}
                            </StatusBadge>
                          ))}
                        </span>
                        <span className="ml-auto flex shrink-0 items-center gap-0.5">
                          <Button size="xs" variant="ghost" onClick={() => setOpenIdx(open ? null : i)} aria-label={open ? 'Close lesson' : 'Edit lesson'} aria-expanded={open}>
                            {open ? <ChevronUp className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                          </Button>
                          <Button size="xs" variant="ghost" onClick={() => removeLesson(i)} aria-label="Remove"><Trash2 className="h-3.5 w-3.5" style={{ color: 'var(--color-danger)' }} /></Button>
                        </span>
                      </div>

                      {final && (
                        <p className="mt-2 flex items-center gap-1.5 border-t pt-2 text-xs font-medium" style={{ borderColor: 'color-mix(in srgb, var(--color-danger) 25%, transparent)', color: 'var(--color-danger)' }}>
                          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />
                          {finalNotLast ? 'The final test must be the last lesson — move it to the end before saving.' : 'Must remain the last lesson.'}
                        </p>
                      )}

                      {open && (
                        <div className="learn-enter mt-3 space-y-3 border-t pt-3" style={{ borderColor: 'var(--border-main)' }}>
                          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
                            <label className="block">
                              <span className={fieldLabel} style={muted}>Lesson title</span>
                              <input className="form-control" value={m.title} onChange={(e) => setModule(i, { title: e.target.value })} />
                            </label>
                            <label className="block">
                              <span className={fieldLabel} style={muted}>Length</span>
                              <UnitInput min={0} unit="min" value={m.durationMinutes} onChange={(v) => setModule(i, { durationMinutes: Number(v) })} />
                            </label>
                          </div>

                          {(m.contentType === 'VIDEO' || m.contentType === 'DOCUMENT' || m.contentType === 'LINK') && (
                            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}
                              data-tour={i === firstVideo ? 'module-url' : undefined}>
                              <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                                    {m.contentType === 'VIDEO' ? 'Video content' : m.contentType === 'DOCUMENT' ? 'Document' : 'Web link'}
                                  </p>
                                  <p className="text-xs" style={muted}>
                                    {m.contentType === 'VIDEO' ? 'A YouTube link, a video-file link, or upload MP4 / WebM up to 500 MB'
                                      : m.contentType === 'DOCUMENT' ? 'A link, or upload a PDF, PowerPoint or Word file up to 50 MB'
                                        : 'The page the learner opens'}
                                  </p>
                                </div>
                                <span className="text-[10px] font-semibold uppercase tracking-wider" style={muted}>Lesson media</span>
                              </div>
                              <div className="flex flex-wrap items-end gap-3">
                                <label className="block min-w-0 flex-1 text-xs">
                                  <span className={fieldLabel} style={muted}>
                                    {m.contentType === 'LINK' ? 'URL' : m.contentType === 'VIDEO' ? 'Video link — or upload a video file' : 'Document link — or upload a file'}
                                  </span>
                                  {m.url.startsWith('/api/uploads/courses/') ? (
                                    <div className="form-control flex items-center justify-between gap-2">
                                      <span className="flex min-w-0 items-center gap-1.5 truncate" style={{ color: 'var(--color-success-text)' }}><Check className="h-4 w-4 shrink-0" aria-hidden /> Uploaded file</span>
                                      <button type="button" className="shrink-0 text-xs font-semibold" style={{ color: 'var(--primary)' }} onClick={() => setModule(i, { url: '' })}>Use a link instead</button>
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
                                  <label className="block w-36 text-xs">
                                    <span className={fieldLabel} style={muted}>Watch required</span>
                                    <UnitInput min={1} max={100} unit="%" value={m.requiredWatchPct} onChange={(v) => setModule(i, { requiredWatchPct: Number(v) })} />
                                  </label>
                                )}
                              </div>
                              {m.contentType === 'VIDEO' && <YouTubeLinkCheck url={m.url} />}
                              {m.contentType === 'VIDEO' && (
                                <p className="mt-2 text-[11px]" style={muted}>
                                  Only the parts actually played count — skipping ahead does not, and replays count once. The next lesson opens at this %.
                                </p>
                              )}
                            </div>
                          )}
                          {m.contentType === 'VIDEO' && editing.repeatEveryMonths ? (
                            <label className="block">
                              <span className={fieldLabel} style={muted}><RotateCw className="h-3 w-3" aria-hidden /> Video for repeat rounds (optional)</span>
                              <input className="form-control" placeholder="Blank = the same video" value={m.repeatUrl} onChange={(e) => setModule(i, { repeatUrl: e.target.value })} />
                              <YouTubeLinkCheck url={m.repeatUrl} />
                            </label>
                          ) : null}
                          {(m.contentType === 'TEXT' || m.contentType === 'VIDEO' || m.contentType === 'DOCUMENT' || m.contentType === 'LINK') && (
                            <label className="block">
                              <span className={fieldLabel} style={muted}>{m.contentType === 'TEXT' ? 'Text the learner reads' : 'Notes for the learner (optional)'}</span>
                              <textarea className="form-control" rows={m.contentType === 'TEXT' ? 6 : 2} value={m.body} onChange={(e) => setModule(i, { body: e.target.value })} />
                            </label>
                          )}
                          {(m.contentType === 'VIDEO' || m.contentType === 'QUIZ' || m.contentType === 'FINAL_TEST') && (
                            <div data-tour={i === firstTestable ? 'module-test' : undefined}>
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
                            <div className="space-y-2">
                              <label className="flex items-center gap-2 text-xs">
                                <span style={muted}>Pass mark</span>
                                <div className="w-28"><UnitInput min={1} max={100} unit="%" value={m.passMark} onChange={(v) => setModule(i, { passMark: Number(v) })} /></div>
                              </label>
                              {m.quiz.map((q, qi) => (
                                <div key={qi} className="rounded-xl border p-2.5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                                  <div className="flex gap-2">
                                    <input className="form-control" placeholder={`Question ${qi + 1}`} value={q.question}
                                      onChange={(e) => setModule(i, { quiz: m.quiz.map((x, k) => (k === qi ? { ...x, question: e.target.value } : x)) })} />
                                    <Button size="xs" variant="ghost" onClick={() => setModule(i, { quiz: m.quiz.filter((_, k) => k !== qi) })} aria-label="Remove question"><Trash2 className="h-3.5 w-3.5" /></Button>
                                  </div>
                                  <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
                                    {q.options.map((o, oi) => (
                                      <label key={oi} className="flex items-center gap-2 text-xs">
                                        <input type="radio" name={`m${i}q${qi}`} checked={q.answer === oi} style={{ accentColor: 'var(--primary)' }}
                                          onChange={() => setModule(i, { quiz: m.quiz.map((x, k) => (k === qi ? { ...x, answer: oi } : x)) })} />
                                        <input className="form-control" placeholder={`Option ${oi + 1}`} value={o}
                                          onChange={(e) => setModule(i, { quiz: m.quiz.map((x, k) => (k === qi ? { ...x, options: x.options.map((y, z) => (z === oi ? e.target.value : y)) } : x)) })} />
                                      </label>
                                    ))}
                                  </div>
                                  <p className="mt-1 text-[10px]" style={muted}>Select the radio next to the correct option.</p>
                                </div>
                              ))}
                              <Button size="xs" variant="secondary" onClick={() => setModule(i, { quiz: [...m.quiz, { question: '', options: ['', '', '', ''], answer: 0 }] })} leftIcon={<Plus className="h-3.5 w-3.5" />}>
                                Add question
                              </Button>
                            </div>
                          )}
                          <div className="flex justify-end">
                            <button type="button" className="text-xs font-semibold" style={{ color: 'var(--primary)' }} onClick={() => setOpenIdx(null)}>Done editing</button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
                {modules.length > 0 && (
                  <p className="border-t pt-3 text-xs" style={{ ...muted, borderColor: 'var(--border-main)' }}>
                    Tip: lessons open one after another for the learner. Click a lesson’s title or the pencil to edit it.
                  </p>
                )}
              </div>
            </SectionCard>
          </div>

          <SectionCard title="Learners" count={enrollments.length} flush={enrollments.length > 0}>
            {enrollments.length === 0 ? (
              <EmptyState compact icon={<Users className="h-6 w-6" />} title="Nobody enrolled yet" description={editing.status === 'PUBLISHED' ? 'Use Assign… to enrol people or a whole department.' : 'Publish the course, then assign it.'} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wider" style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-subtle)' }}>
                      <th className="px-4 py-2.5 font-semibold">Employee</th>
                      <th className="px-4 py-2.5 font-semibold">How</th>
                      <th className="px-4 py-2.5 font-semibold">Progress</th>
                      <th className="px-4 py-2.5 font-semibold">Due</th>
                      <th className="px-4 py-2.5 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {enrollments.map((e) => {
                      const pct = Number(e.progressPct);
                      return (
                        <tr key={e.id} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                          <td className="px-4 py-2.5">
                            {e.employee ? (
                              <span className="flex items-center gap-2.5">
                                <Avatar id={e.employee.id} first={e.employee.firstName} last={e.employee.lastName} />
                                <span className="leading-tight">
                                  <span className="block font-medium" style={{ color: 'var(--text-primary)' }}>{e.employee.firstName} {e.employee.lastName}</span>
                                  <span className="block text-[11px]" style={muted}>{empId(e.employee)}</span>
                                </span>
                              </span>
                            ) : '—'}
                          </td>
                          <td className="px-4 py-2.5 text-xs capitalize" style={{ color: 'var(--text-secondary)' }}>{e.source.toLowerCase()}</td>
                          <td className="px-4 py-2.5">
                            <span className="inline-flex items-center gap-2 text-xs">
                              <Bar pct={pct} color={e.status === 'COMPLETED' ? 'var(--color-success)' : 'var(--primary)'} className="w-20" />
                              <span className="tabular-nums">{pct}%</span>
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{e.dueDate ? e.dueDate.slice(0, 10) : '—'}</td>
                          <td className="px-4 py-2.5"><StatusBadge tone={e.status === 'COMPLETED' ? 'success' : e.status === 'IN_PROGRESS' ? 'info' : 'neutral'} dot>{e.status}</StatusBadge></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </>
      ) : loading ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : (
        <>
          <KPIGrid columns={4}>
            <KPICard label="Published" value={kpi.published} tone="success" icon={<CircleCheck />} subtitle={`Live for employees · of ${kpi.total} course${kpi.total === 1 ? '' : 's'}`} />
            <KPICard label="Draft" value={kpi.draft} tone="warning" icon={<FilePen />} subtitle="Not yet live for employees" />
            <KPICard label="Learners enrolled" value={kpi.enrolled} tone="info" icon={<Users />} subtitle={`${kpi.done} completed`} />
            <KPICard
              label="Avg completion"
              value={`${kpi.pct}%`}
              count={kpi.pct}
              format={(n) => `${Math.round(n)}%`}
              tone="accent"
              icon={<TrendingUp />}
              subtitle={<><Bar pct={kpi.pct} color="var(--primary)" className="w-16" /> completed ÷ enrolled</>}
            />
          </KPIGrid>
          <div className="flex flex-wrap items-center gap-3">
            <StatusPillTabs items={DATE_SCOPES} value={dateScope} onChange={(v) => setDateScope(v as 'all' | 'period')} idPrefix="course-date-scope" />
            <PeriodFilter value={period} onChange={setPeriod} disabled={dateScope === 'all'} />
            {dateScope === 'period' && <span className="text-xs" style={muted}>Courses created in {periodText}</span>}
          </div>
          <div data-tour="course-list" className="space-y-2">
            {selectedCourses.size > 0 && (() => {
              const picked = rows.filter((r) => selectedCourses.has(r.id));
              const ready = picked.filter((r) => r.status === 'PUBLISHED');
              return (
                <div className="flex flex-wrap items-center gap-3 rounded-xl border px-4 py-2.5" style={{ borderColor: 'var(--primary)', backgroundColor: 'var(--primary-light)' }}>
                  <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{picked.length} course{picked.length === 1 ? '' : 's'} selected</span>
                  {ready.length < picked.length && <span className="text-xs" style={muted}>{picked.length - ready.length} not published — skipped</span>}
                  <span className="ml-auto flex items-center gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setSelectedCourses(new Set())}>Clear</Button>
                    <Button size="sm" variant="primary" disabled={ready.length === 0} onClick={() => openBulkAssign(ready)} leftIcon={<UserPlus className="h-4 w-4" />}>
                      Assign selected ({ready.length})
                    </Button>
                  </span>
                </div>
              );
            })()}
            <DataTable
              variant="card"
              clientPaging
              columns={columns}
              data={tabs.filtered}
              selectedKeys={selectedCourses}
              onToggleRow={(r) => setSelectedCourses((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })}
              onToggleAll={(checked) => setSelectedCourses(checked ? new Set(tabs.filtered.map((r) => r.id)) : new Set())}
              onRowClick={(r) => void openEditor(r)}
              searchPlaceholder="Search courses by title, code, skill or category…"
              filters={(
                <>
                  <div className="w-44">
                    <SearchableSelect
                      value={tabs.value}
                      options={tabs.items.map((it) => ({ value: it.value, label: `${it.value ? it.label : 'All statuses'}${it.count != null ? ` (${it.count})` : ''}` }))}
                      onChange={(v) => tabs.setValue(String(v))}
                      placeholder="All statuses"
                    />
                  </div>
                  {tf.controls}
                </>
              )}
              emptyMessage={rows.length === 0 ? 'No courses yet. Click New course.' : 'No courses match these filters.'}
              renderRowActions={(r) => (
                <div className="flex items-center gap-1.5">
                  <Button size="xs" variant="secondary" onClick={() => void openEditor(r)} leftIcon={<Pencil className="h-3 w-3" />}>Open</Button>
                  {r.status === 'PUBLISHED' && <Button size="xs" variant="primary" onClick={() => void openAssign(r)} leftIcon={<UserPlus className="h-3 w-3" />}>Assign</Button>}
                  <Button size="xs" variant="ghost" onClick={() => void archive(r)} leftIcon={<Archive className="h-3 w-3" />}>Archive</Button>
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

      {/* ── Assign dialog ── */}
      <OverlayModal
        open={assigning !== null || assignBulk !== null}
        onClose={() => { if (!assignBusy) closeAssign(); }}
        size="xl"
        title={assignBulk
          ? `Assign ${assignBulk.length} course${assignBulk.length === 1 ? '' : 's'}`
          : assigning ? `Assign — ${assigning.title}${assignToLevel != null ? ` (${assignFromLevel != null ? `L${assignFromLevel}` : 'Any'} → L${assignToLevel})` : ''}` : 'Assign'}
        subtitle={assignBulk
          ? 'Everyone you pick is enrolled in every course listed. Pick people, a whole department, or both.'
          : assignToLevel != null
            ? 'Pick who should take this course. Passing it raises their skill level.'
            : 'Pick people, a whole department, or both.'}
        footer={(
          <div className="w-full space-y-3">
            <div className="flex flex-wrap items-end gap-3">
              <label className="block w-44">
                <span className={fieldLabel} style={muted}>Complete by <InfoTip text="Optional. Learners see this due date, and reminders use it." /></span>
                <DateInput className="form-control" value={assignDue} onChange={(e) => setAssignDue(e.target.value)} />
              </label>
              <label className="block min-w-[14rem] flex-1">
                <span className={fieldLabel} style={muted}>And / or a whole department <InfoTip text="Enrols everyone in that department. Anyone already enrolled is skipped." /></span>
                <select className="form-control" value={assignDept} onChange={(e) => setAssignDept(e.target.value ? Number(e.target.value) : '')}>
                  <option value="">— None —</option>
                  {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </label>
            </div>
            {assignError && <Alert tone="danger" onDismiss={() => setAssignError(null)}>{assignError}</Alert>}
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: assignPicked.length ? 'var(--primary)' : 'var(--border-strong)' }} aria-hidden />
                {assignPicked.length} employee{assignPicked.length === 1 ? '' : 's'} selected
              </span>
              {assignPicked.length > 0 && (
                <button type="button" className="text-xs font-medium" style={muted} onClick={() => setAssignPicked([])}>· Clear all</button>
              )}
              <span className="ml-auto flex items-center gap-2">
                <Button variant="secondary" disabled={assignBusy} onClick={closeAssign}>Cancel</Button>
                <Button variant="primary" loading={assignBusy} disabled={assignPicked.length === 0 && assignDept === ''} onClick={() => void submitAssign()} leftIcon={<Send className="h-4 w-4" />}>
                  {assignPicked.length > 0 ? `Assign ${assignPicked.length} employee${assignPicked.length === 1 ? '' : 's'}` : 'Assign'}
                </Button>
              </span>
            </div>
            <p className="flex items-start gap-1.5 text-[11px]" style={muted}>
              <Info className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>
                People already enrolled are left as they are.
                {assignToLevel != null && ' A whole department enrols everyone in it, including people already at this level.'}
              </span>
            </p>
          </div>
        )}
      >
        {(assigning || assignBulk) && (
          <div className="space-y-3 pb-3">
            {assignBulk ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge tone="accent" dot>Bulk assignment</StatusBadge>
                {assignBulk.map((c) => {
                  const to = c.skillId ? levelNo(c.skillLevelOnCompletionId) : null;
                  const from = c.skillId ? levelNo(c.skillFromLevelId) : null;
                  return (
                    <StatusBadge key={c.id} tone="neutral">
                      {c.title}{to != null ? ` · ${skillName(c.skillId)} ${from != null ? `L${from}` : 'Any'} → L${to}` : ''}
                    </StatusBadge>
                  );
                })}
              </div>
            ) : assigning && (
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge tone="accent" dot>Course assignment</StatusBadge>
                {assignToLevel != null && (
                  <StatusBadge tone="warning">Target: {skillName(assigning.skillId)} {assignFromLevel != null ? `L${assignFromLevel}` : 'Any'} → L{assignToLevel}</StatusBadge>
                )}
                {assigning.isMandatory && <StatusBadge tone="danger">Mandatory</StatusBadge>}
                <span className="text-[11px] font-medium tracking-wide" style={muted}>{assigning.code}</span>
              </div>
            )}
            {assigning && assignToLevel != null && (
              <p className="text-xs" style={muted}>
                This course takes people to <strong style={{ color: 'var(--text-primary)' }}>Level {assignToLevel}</strong> of {skillName(assigning.skillId) || 'this skill'}.
                {assignLevels === null ? ' Loading current levels…' : ' Each row shows the person’s current level.'}
              </p>
            )}

            {/* Filters */}
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex min-w-[14rem] flex-1 items-center gap-2 rounded-xl border px-3 py-2 text-sm focus-within:ring-1" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
                <Search className="h-4 w-4 shrink-0" aria-hidden />
                <input type="text" value={assignQuery} onChange={(e) => setAssignQuery(e.target.value)} placeholder="Search employee name or code…"
                  className="w-full bg-transparent focus:outline-none" style={{ color: 'var(--text-primary)' }} />
              </label>
              <div className="w-48">
                <SearchableSelect value={assignDeptFilter} options={[{ value: '', label: 'Dept: All' }, ...assignDeptNames.map((d) => ({ value: d, label: d }))]} onChange={(v) => setAssignDeptFilter(String(v))} placeholder="Dept: All" />
              </div>
              <div className="w-48">
                <SearchableSelect value={assignDesigFilter} options={[{ value: '', label: 'Designation: All' }, ...assignDesigNames.map((d) => ({ value: d, label: d }))]} onChange={(v) => setAssignDesigFilter(String(v))} placeholder="Designation: All" />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              {assignToLevel != null ? (
                <div className="inline-flex flex-wrap gap-1 rounded-xl p-1" role="tablist" aria-label="Show" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                  {([
                    ['all', 'All', assignFiltered.length],
                    ['eligible', 'Eligible', assignEligible.length],
                    ['at', `Already at L${assignToLevel}+`, assignFiltered.length - assignEligible.length],
                  ] as const).map(([key, label, n]) => {
                    const active = assignTab === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setAssignTab(key)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${active ? 'shadow-sm' : ''}`}
                        style={active ? { backgroundColor: 'var(--bg-card)', color: 'var(--primary)' } : { color: 'var(--text-secondary)' }}
                      >
                        {label}
                        <span className="rounded px-1.5 text-[10px] tabular-nums" style={{ backgroundColor: active ? 'var(--primary-light)' : 'var(--bg-card)', color: active ? 'var(--primary)' : 'var(--text-muted)' }}>{n}</span>
                      </button>
                    );
                  })}
                </div>
              ) : <span className="text-xs" style={muted}>{assignFiltered.length} employee{assignFiltered.length === 1 ? '' : 's'}</span>}
              <button
                type="button"
                className="inline-flex items-center gap-1.5 text-xs font-semibold disabled:opacity-40"
                style={{ color: 'var(--primary)' }}
                disabled={assignEligible.length === 0}
                onClick={() => pickMany(assignEligible.map((p) => p.e.id), true)}
              >
                <ListChecks className="h-4 w-4" aria-hidden />
                {assignToLevel != null ? `Select all eligible (${assignEligible.length})` : `Select all shown (${assignEligible.length})`}
              </button>
            </div>

            {assignAlreadyThere.length > 0 && (
              <Alert tone="warning">
                Already at or above Level {assignToLevel}: {assignAlreadyThere.map((e) => `${e.firstName} ${e.lastName} (Level ${assignLevels?.get(e.id)})`).join(', ')}. Keep them only if this is a refresher.
              </Alert>
            )}

            <div className="overflow-hidden rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
              <div className="max-h-[22rem] overflow-y-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-[1]" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                    <tr className="text-left text-[11px] uppercase tracking-wider" style={muted}>
                      <th className="w-10 px-3 py-2.5">
                        <Checkbox
                          aria-label="Select all shown"
                          checked={assignShown.length > 0 && assignShownPicked === assignShown.length}
                          indeterminate={assignShownPicked > 0}
                          disabled={assignShown.length === 0}
                          onChange={(on) => pickMany(assignShown.map((p) => p.e.id), on)}
                        />
                      </th>
                      <th className="px-3 py-2.5 font-semibold">Employee</th>
                      <th className="px-3 py-2.5 font-semibold">Role & department</th>
                      {assignToLevel != null && <th className="px-3 py-2.5 font-semibold">Current level</th>}
                      {assignToLevel != null && <th className="px-3 py-2.5 font-semibold">Suitability</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {assignShown.length === 0 ? (
                      <tr><td colSpan={assignToLevel != null ? 5 : 3} className="px-3 py-8 text-center text-xs" style={muted}>No employees match these filters.</td></tr>
                    ) : assignShown.map((p) => {
                      const picked = assignPicked.includes(p.e.id);
                      const fit = assignFit(p.cur, p.at);
                      return (
                        <tr
                          key={p.e.id}
                          className="cursor-pointer border-t transition-colors hover:bg-[var(--bg-hover)]"
                          style={{ borderColor: 'var(--border-main)', backgroundColor: picked ? 'var(--primary-light)' : p.at ? 'var(--color-warning-bg)' : undefined }}
                          onClick={() => togglePick(p.e.id, !picked)}
                        >
                          <td className="px-3 py-2" onClick={(ev) => ev.stopPropagation()}>
                            <Checkbox aria-label={`Select ${p.e.firstName} ${p.e.lastName}`} checked={picked} onChange={(on) => togglePick(p.e.id, on)} />
                          </td>
                          <td className="px-3 py-2">
                            <span className="flex items-center gap-2.5">
                              <Avatar id={p.e.id} first={p.e.firstName} last={p.e.lastName} />
                              <span className="min-w-0 leading-tight">
                                <span className="block truncate font-medium" style={{ color: 'var(--text-primary)' }}>{p.e.firstName} {p.e.lastName}</span>
                                <span className="block text-[11px] tabular-nums" style={muted}>{empId(p.e)}</span>
                              </span>
                            </span>
                          </td>
                          <td className="px-3 py-2 leading-tight">
                            <span className="block text-sm" style={{ color: 'var(--text-primary)' }}>{p.desig || '—'}</span>
                            <span className="block text-[11px]" style={muted}>{p.dept || '—'}</span>
                          </td>
                          {assignToLevel != null && (
                            <td className="px-3 py-2">
                              {p.cur != null
                                ? <StatusBadge tone={levelTone(p.cur)}>L{p.cur}{levelNameOf(p.cur) ? ` ${levelNameOf(p.cur)}` : ''}</StatusBadge>
                                : <span className="text-xs" style={muted}>{assignLevels === null ? '…' : '—'}</span>}
                            </td>
                          )}
                          {assignToLevel != null && (
                            <td className="px-3 py-2">
                              {fit && (
                                <StatusBadge tone={fit.tone} dot={!fit.warn}>
                                  {fit.warn && <TriangleAlert className="h-3 w-3" aria-hidden />}
                                  {fit.text}
                                </StatusBadge>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </OverlayModal>
    </div>
  );
}
