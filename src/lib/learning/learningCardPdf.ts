/**
 * Learning card PDF — one employee's learning on the company letterhead:
 * online courses, classroom training, certificates, skill levels, test
 * scores and open training needs, for a period.
 */

import { generateSectionedPdf } from '@/lib/sectionedPdf';
import type { LearningSummary } from './learningSummary';

const day = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export async function generateLearningCardPdf(input: {
  companyId: number;
  companyName: string;
  employee: { name: string; empId: string; department: string | null; designation: string | null };
  from: Date;
  to: Date;
  summary: LearningSummary;
}): Promise<Uint8Array> {
  const { summary: s } = input;
  const done = s.courses.filter((c) => c.status === 'COMPLETED').length;
  return generateSectionedPdf({
    companyId: input.companyId,
    companyName: input.companyName,
    title: 'Learning Card',
    date: day(new Date()),
    fileTitle: `Learning Card — ${input.employee.empId || input.employee.name}`,
    details: [
      ['Name', input.employee.name],
      ['Emp ID', input.employee.empId],
      ['Department', input.employee.department],
      ['Designation', input.employee.designation],
      ['Period', `${day(input.from)} to ${day(input.to)}`],
      ['Learning KPI', s.learningKpi == null ? 'Nothing due in the period' : `${s.learningKpi}% of due courses finished on time`],
      ['Courses', `${done} completed of ${s.courses.length}`],
      ['Skills short', `${s.skills.filter((k) => k.gap > 0).length} of ${s.skills.length}`],
    ],
    sections: [
      {
        title: 'Online courses',
        columns: [{ label: 'Course', width: 34 }, { label: 'Status', width: 14 }, { label: 'Progress', width: 10, align: 'right' }, { label: 'Due', width: 14 }, { label: 'Completed', width: 14 }, { label: 'Score', width: 8, align: 'right' }],
        rows: s.courses.map((c) => [`${c.title}${c.mandatory ? ' (mandatory)' : ''}`, c.overdue ? 'OVERDUE' : c.status, `${Math.floor(c.progressPct)}%`, day(c.dueDate), day(c.completedAt), c.finalScore == null ? '—' : `${c.finalScore}%`]),
        emptyText: 'No online courses assigned.',
      },
      {
        title: 'Classroom training',
        columns: [{ label: 'Program', width: 38 }, { label: 'Date', width: 14 }, { label: 'Method', width: 14 }, { label: 'Hours', width: 8, align: 'right' }, { label: 'Result', width: 14 }, { label: 'Score', width: 10, align: 'right' }],
        rows: s.classroom.map((h) => [h.program, day(h.date), h.method ?? '—', h.hours == null ? '—' : String(h.hours), h.result ?? h.attendance ?? '—', h.score == null ? '—' : String(h.score)]),
        emptyText: 'No classroom training in the period.',
      },
      {
        title: 'Certificates',
        columns: [{ label: 'Certificate #', width: 18 }, { label: 'For', width: 42 }, { label: 'Issued', width: 14 }, { label: 'Expires', width: 14 }, { label: 'Status', width: 12 }],
        rows: s.certificates.map((c) => [c.number, c.title ?? '—', day(c.issueDate), day(c.expiryDate), c.expired ? 'EXPIRED' : 'VALID']),
        emptyText: 'No certificates.',
      },
      {
        title: 'Skill levels',
        columns: [{ label: 'Skill', width: 28 }, { label: 'Required', width: 16 }, { label: 'Current', width: 16 }, { label: 'Reached', width: 13 }, { label: 'Expires', width: 13 }, { label: 'Status', width: 12 }],
        rows: s.skills.map((k) => [k.skill, `L${k.required} ${k.requiredName}`, k.current ? `L${k.current} ${k.currentName ?? ''}`.trim() : 'Not rated', day(k.reachedOn), day(k.expiresOn), k.expired ? 'EXPIRED' : k.gap > 0 ? `SHORT ${k.gap}` : 'MET']),
        emptyText: 'No skill requirements for this job.',
      },
      {
        title: 'Test scores',
        columns: [{ label: 'Assessment', width: 46 }, { label: 'Attempt', width: 10, align: 'right' }, { label: 'Score', width: 12, align: 'right' }, { label: 'Result', width: 14 }, { label: 'Date', width: 18 }],
        rows: s.tests.map((t) => [t.assessment, String(t.attempt), `${t.scorePct}%`, t.result, day(t.submittedAt)]),
        emptyText: 'No tests in the period.',
      },
      {
        title: 'Open training needs',
        columns: [{ label: 'Source', width: 20 }, { label: 'Status', width: 18 }, { label: 'Reason', width: 62 }],
        rows: s.openNeeds.map((n) => [n.source, n.status, n.reason ?? '—']),
        emptyText: 'No open training needs.',
      },
    ],
  });
}
