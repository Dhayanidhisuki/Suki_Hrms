/**
 * Course builder: a lesson's test — which Question Bank group it draws from
 * and any settings this lesson changes from Masters → Online Course Settings
 * (Online Learning BRD §3). "Company default" leaves a setting to the master.
 */

'use client';

import Link from 'next/link';

export type LessonTestSettings = Record<string, string | number | boolean | undefined>;

interface Props {
  contentType: 'VIDEO' | 'QUIZ' | 'FINAL_TEST';
  groups: Array<{ id: number; name: string; _count?: { questions: number } }>;
  groupId: number | '';
  settings: LessonTestSettings;
  defaults: Record<string, string | number | boolean | null> | null;
  onChange: (patch: { testGroupId?: number | ''; testSettings?: LessonTestSettings }) => void;
  /** Opens the question upload for this lesson (makes a group and attaches it). */
  onUploadQuestions?: () => void;
}

const D = '__default';
const label = 'mb-1 block';
const muted = { color: 'var(--text-muted)' };

export default function LessonTestEditor({ contentType, groups, groupId, settings, defaults, onChange, onUploadQuestions }: Props) {
  const set = (k: string, v: string | number | boolean | undefined) => {
    const next = { ...settings };
    if (v === undefined || v === D || v === '') delete next[k];
    else next[k] = v;
    onChange({ testSettings: next });
  };
  const def = (k: string, fmt?: (v: string | number | boolean | null) => string) => {
    const v = defaults?.[k];
    return v == null ? 'none' : fmt ? fmt(v) : String(v);
  };
  const group = groups.find((g) => g.id === groupId);

  return (
    <div className="mt-2 rounded-lg border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block min-w-[14rem] flex-1 text-xs">
          <span className={label} style={muted}>{contentType === 'VIDEO' ? 'Test after the video (Question Bank group)' : contentType === 'FINAL_TEST' ? 'Final test questions (opens when every lesson is passed)' : 'Questions from the Question Bank'}</span>
          <select className="form-control" value={groupId} onChange={(e) => onChange({ testGroupId: e.target.value ? Number(e.target.value) : '' })}>
            <option value="">{contentType === 'VIDEO' ? '— No test —' : contentType === 'FINAL_TEST' ? '— Choose the question group —' : '— Type questions here instead —'}</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}{g._count ? ` (${g._count.questions})` : ''}</option>)}
          </select>
        </label>
        {onUploadQuestions ? (
          <button type="button" onClick={onUploadQuestions} className="pb-2 text-xs font-semibold" style={{ color: 'var(--primary)' }}>
            {groupId === '' ? 'Upload questions…' : 'Upload more questions…'}
          </button>
        ) : (
          <Link href="/masters/learning/question-bank" target="_blank" className="pb-2 text-xs font-semibold" style={{ color: 'var(--primary)' }}>
            Upload questions…
          </Link>
        )}
      </div>
      {group && group._count?.questions === 0 && (
        <p className="mt-1 text-[11px]" style={{ color: 'var(--color-warning)' }}>This group has no questions yet — upload its sheet before publishing.</p>
      )}
      {groupId !== '' && (
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <label className="block text-xs">
            <span className={label} style={muted}>Questions asked</span>
            <select className="form-control" value={String(settings.questionsMode ?? D)} onChange={(e) => set('questionsMode', e.target.value)}>
              <option value={D}>Company default ({def('questionsMode', (v) => (v === 'RANDOM' ? `random ${defaults?.randomCount ?? ''}` : 'all'))})</option>
              <option value="ALL">All</option>
              <option value="RANDOM">A random number</option>
            </select>
          </label>
          {settings.questionsMode === 'RANDOM' && (
            <label className="block text-xs">
              <span className={label} style={muted}>How many at random</span>
              <input type="number" min={1} className="form-control" value={String(settings.randomCount ?? '')} onChange={(e) => set('randomCount', e.target.value ? Number(e.target.value) : undefined)} />
            </label>
          )}
          <label className="block text-xs">
            <span className={label} style={muted}>Pass mark %</span>
            <input type="number" min={1} max={100} className="form-control" placeholder={`Default ${def('passMarkPct')}`} value={String(settings.passMarkPct ?? '')}
              onChange={(e) => set('passMarkPct', e.target.value ? Number(e.target.value) : undefined)} />
          </label>
          <label className="block text-xs">
            <span className={label} style={muted}>Attempts allowed</span>
            <input type="number" min={1} max={20} className="form-control" placeholder={`Default ${def('attemptsAllowed')}`} value={String(settings.attemptsAllowed ?? '')}
              onChange={(e) => set('attemptsAllowed', e.target.value ? Number(e.target.value) : undefined)} />
          </label>
          <label className="block text-xs">
            <span className={label} style={muted}>Time limit (minutes)</span>
            <input type="number" min={1} max={600} className="form-control" placeholder={`Default ${def('timeLimitMinutes')}`} value={String(settings.timeLimitMinutes ?? '')}
              onChange={(e) => set('timeLimitMinutes', e.target.value ? Number(e.target.value) : undefined)} />
          </label>
          <label className="block text-xs">
            <span className={label} style={muted}>Show correct answers</span>
            <select className="form-control" value={String(settings.showAnswers ?? D)} onChange={(e) => set('showAnswers', e.target.value)}>
              <option value={D}>Company default ({def('showAnswers', (v) => String(v).toLowerCase().replace('_', ' '))})</option>
              <option value="NEVER">Never</option>
              <option value="AFTER_PASS">After passing</option>
              <option value="AFTER_EACH">After each attempt</option>
            </select>
          </label>
          <label className="block text-xs">
            <span className={label} style={muted}>Shuffle questions and options</span>
            <select className="form-control" value={settings.shuffle === undefined ? D : settings.shuffle ? 'on' : 'off'}
              onChange={(e) => set('shuffle', e.target.value === D ? undefined : e.target.value === 'on')}>
              <option value={D}>Company default ({defaults?.shuffle ? 'on' : 'off'})</option>
              <option value="on">On</option>
              <option value="off">Off</option>
            </select>
          </label>
        </div>
      )}
    </div>
  );
}
