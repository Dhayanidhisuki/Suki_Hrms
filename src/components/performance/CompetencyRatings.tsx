'use client';

/**
 * Competency / behaviour ratings block shared by the self, manager and
 * reviewer assessment screens. Each competency gets a 1-5 rating and an
 * optional comment for the current stage; ratings already given at earlier
 * stages are shown read-only beneath the name.
 */

import { StatusBadge } from '@/components/ui';

export interface GoalSetCompetencyRow {
  id: number;
  code: string;
  name: string;
  description: string | null;
  weightage: string | number;
  selfRating: string | number | null;
  managerRating: string | number | null;
  reviewerRating: string | number | null;
  selfComments: string | null;
  managerComments: string | null;
  reviewerComments: string | null;
}

export type CompetencyStage = 'self' | 'manager' | 'reviewer';
export type CompetencyDraft = Record<number, { rating: string; comments: string }>;

const RATING_KEY = { self: 'selfRating', manager: 'managerRating', reviewer: 'reviewerRating' } as const;
const COMMENT_KEY = { self: 'selfComments', manager: 'managerComments', reviewer: 'reviewerComments' } as const;

export const RATING_HINT = '1 Poor · 2 Below expectations · 3 Meets · 4 Exceeds · 5 Outstanding';

export function initialCompetencyDraft(rows: GoalSetCompetencyRow[] | undefined, stage: CompetencyStage): CompetencyDraft {
  const d: CompetencyDraft = {};
  for (const r of rows ?? []) {
    const v = r[RATING_KEY[stage]];
    d[r.id] = { rating: v != null ? String(Number(v)) : '', comments: r[COMMENT_KEY[stage]] ?? '' };
  }
  return d;
}

export function competencyPayload(draft: CompetencyDraft) {
  return Object.entries(draft).map(([id, v]) => ({
    id: Number(id),
    rating: v.rating === '' ? null : Number(v.rating),
    comments: v.comments || null,
  }));
}

export function competencyDraftComplete(draft: CompetencyDraft) {
  return Object.values(draft).every((v) => v.rating !== '');
}

export default function CompetencyRatings({
  rows, stage, draft, onChange, weightLabel,
}: {
  rows: GoalSetCompetencyRow[];
  stage: CompetencyStage;
  draft: CompetencyDraft;
  onChange: (next: CompetencyDraft) => void;
  /** e.g. "30% of the final score" */
  weightLabel?: string;
}) {
  if (!rows.length) return null;
  const earlier = (r: GoalSetCompetencyRow) => {
    const parts: string[] = [];
    if (stage !== 'self' && r.selfRating != null) parts.push(`Self ${Number(r.selfRating)}${r.selfComments ? ` — “${r.selfComments}”` : ''}`);
    if (stage === 'reviewer' && r.managerRating != null) parts.push(`Manager ${Number(r.managerRating)}${r.managerComments ? ` — “${r.managerComments}”` : ''}`);
    return parts;
  };
  return (
    <div className="rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b p-2.5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
        <div>
          <div className="font-medium">Competencies &amp; behaviour</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{RATING_HINT}</div>
        </div>
        {weightLabel && <StatusBadge tone="accent">{weightLabel}</StatusBadge>}
      </div>
      <div className="divide-y" style={{ borderColor: 'var(--border-main)' }}>
        {rows.map((r) => (
          <div key={r.id} className="grid gap-2 p-2.5 sm:grid-cols-5">
            <div className="sm:col-span-2">
              <div className="text-sm font-medium">{r.name} <span className="text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>({Number(r.weightage)}%)</span></div>
              {r.description && <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{r.description}</div>}
              {earlier(r).map((t) => (
                <div key={t} className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>{t}</div>
              ))}
            </div>
            <label className="block text-xs">
              <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Rating (1-5)</span>
              <select
                className="form-control"
                value={draft[r.id]?.rating ?? ''}
                onChange={(e) => onChange({ ...draft, [r.id]: { ...draft[r.id], rating: e.target.value } })}
              >
                <option value="">—</option>
                {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label className="block text-xs sm:col-span-2">
              <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Comment</span>
              <input
                className="form-control"
                value={draft[r.id]?.comments ?? ''}
                onChange={(e) => onChange({ ...draft, [r.id]: { ...draft[r.id], comments: e.target.value } })}
              />
            </label>
          </div>
        ))}
      </div>
    </div>
  );
}
