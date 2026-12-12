/**
 * One employee's appraisal as a PDF (2026-12-12): letterhead, employee and
 * cycle details, the KRA / KPI table, competencies, the score parts with the
 * final score and rating, and a Learning section — the learning score's pieces
 * (when the cycle weighs it), courses and certificates in the cycle, and
 * skills below the job's level. Drawn by the shared sectioned PDF.
 */

import { generateSectionedPdf, type PdfSection } from '@/lib/sectionedPdf';
import type { LearningSummary } from '@/lib/learning/learningSummary';

export interface AppraisalPdfInput {
  companyId: number;
  companyName: string;
  employee: { name: string; empId: string; department: string | null; designation: string | null };
  cycle: { code: string; name: string; from: Date; to: Date };
  status: string;
  finalizedOn: Date | null;
  kras: Array<{ name: string; weightage: number; kpis: Array<{ description: string; unit: string; target: number; actual: number | null; achievementPct: number | null; weightage: number; rating: number | null }> }>;
  competencies: Array<{ name: string; weightage: number; self: number | null; manager: number | null; reviewer: number | null }>;
  parts: Array<{ label: string; weightPct: number; score: number | null }>;
  final: number | null;
  rating: string | null;
  learningLines: Array<{ label: string; detail: string; score: number | null; weight: number }> | null;
  learning: LearningSummary | null;
}

const d = (x: Date | string | null | undefined) => (x ? new Date(x).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const n = (v: number | null | undefined, suffix = '') => (v == null ? '—' : `${Number(v.toFixed(2))}${suffix}`);
const titleCase = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

export async function generateAppraisalPdf(input: AppraisalPdfInput): Promise<Uint8Array> {
  const { employee: e, cycle, learning } = input;
  const inCycle = (x: Date | string | null) => !!x && new Date(x) >= cycle.from && new Date(x) <= cycle.to;

  const sections: PdfSection[] = [
    {
      title: 'Score',
      columns: [{ label: 'Part', width: 4 }, { label: 'Weight', width: 1.2, align: 'right' }, { label: 'Score', width: 1.2, align: 'right' }],
      rows: [
        ...input.parts.filter((p) => p.weightPct > 0).map((p) => [p.label, `${p.weightPct}%`, p.score == null ? 'left out' : n(p.score, '%')]),
        ['Final score', '', n(input.final, '%')],
        ['Rating', '', input.rating ?? '—'],
      ],
    },
    {
      title: 'Goals (KRA / KPI)',
      columns: [
        { label: 'KPI', width: 4.5 }, { label: 'Weight', width: 1, align: 'right' }, { label: 'Target', width: 1.3, align: 'right' },
        { label: 'Actual', width: 1.3, align: 'right' }, { label: 'Achieved', width: 1.2, align: 'right' }, { label: 'Rating', width: 1, align: 'right' },
      ],
      rows: input.kras.flatMap((k) => [
        [`${k.name} (${k.weightage}%)`, '', '', '', '', ''],
        ...k.kpis.map((p) => [`   ${p.description}`, `${p.weightage}%`, `${n(p.target)} ${p.unit}`.trim(), p.actual == null ? '—' : `${n(p.actual)} ${p.unit}`.trim(), n(p.achievementPct, '%'), n(p.rating)]),
      ]),
      emptyText: 'No goals on this appraisal.',
    },
  ];
  if (input.competencies.length) {
    sections.push({
      title: 'Competencies (rated 1–5)',
      columns: [{ label: 'Competency', width: 4.5 }, { label: 'Weight', width: 1, align: 'right' }, { label: 'Self', width: 1, align: 'right' }, { label: 'Manager', width: 1.2, align: 'right' }, { label: 'Reviewer', width: 1.2, align: 'right' }],
      rows: input.competencies.map((c) => [c.name, `${c.weightage}%`, n(c.self), n(c.manager), n(c.reviewer)]),
    });
  }
  if (input.learningLines) {
    sections.push({
      title: 'Learning score',
      note: 'Worked out from the Learning module for the cycle period. A piece with nothing to measure is left out.',
      columns: [{ label: 'Piece', width: 3 }, { label: 'Detail', width: 4 }, { label: 'Share', width: 1, align: 'right' }, { label: 'Score', width: 1, align: 'right' }],
      rows: input.learningLines.map((l) => [l.label, l.detail, String(l.weight), l.score == null ? 'left out' : n(l.score)]),
    });
  }
  if (learning) {
    sections.push(
      {
        title: 'Courses in the cycle',
        columns: [{ label: 'Course', width: 4.5 }, { label: 'Status', width: 1.5 }, { label: 'Due', width: 1.5 }, { label: 'Completed', width: 1.5 }, { label: 'Score', width: 1, align: 'right' }],
        rows: learning.courses.filter((c) => inCycle(c.dueDate) || inCycle(c.completedAt)).map((c) => [
          `${c.title}${c.mandatory ? ' (mandatory)' : ''}`, titleCase(c.status), d(c.dueDate), d(c.completedAt), n(c.finalScore, '%'),
        ]),
        emptyText: 'No course was due or completed in the cycle.',
      },
      {
        title: 'Certificates issued in the cycle',
        columns: [{ label: 'Certificate #', width: 2 }, { label: 'For', width: 4.5 }, { label: 'Issued', width: 1.5 }, { label: 'Expires', width: 1.5 }],
        rows: learning.certificates.filter((c) => inCycle(c.issueDate)).map((c) => [c.number, c.title ?? '—', d(c.issueDate), d(c.expiryDate)]),
        emptyText: 'No certificate issued in the cycle.',
      },
      {
        title: 'Skills below the job level',
        columns: [{ label: 'Skill', width: 4 }, { label: 'Current', width: 2 }, { label: 'Required', width: 2 }, { label: 'Status', width: 1.5 }],
        rows: learning.skills.filter((s) => s.gap > 0 || s.expired).map((s) => [
          s.skill, s.current ? `L${s.current}${s.currentName ? ` ${s.currentName}` : ''}` : 'Not rated', `L${s.required} ${s.requiredName}`, s.expired ? 'Expired' : `Short by ${s.gap}`,
        ]),
        emptyText: learning.skills.length ? 'Every skill the job needs is at the required level.' : 'No skill requirement for the job.',
      },
    );
  }

  return generateSectionedPdf({
    companyId: input.companyId,
    companyName: input.companyName,
    title: 'Performance Appraisal',
    date: d(new Date()),
    details: [
      ['Employee', e.name],
      ['Emp ID', e.empId],
      ['Department', e.department],
      ['Designation', e.designation],
      ['Cycle', `${cycle.code} — ${cycle.name}`],
      ['Period', `${d(cycle.from)} – ${d(cycle.to)}`],
      ['Status', titleCase(input.status)],
      ['Finalised on', input.finalizedOn ? d(input.finalizedOn) : '—'],
    ],
    sections,
    fileTitle: `Appraisal ${e.empId} ${cycle.code}`,
  });
}
