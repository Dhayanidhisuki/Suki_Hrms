/**
 * Evaluation tab — scorecard with weighted scoring (BRD §5.11, §5.12).
 * Reads ?scheduleId= from URL. Shows snapshot criteria, allows scoring,
 * calculates weighted total, submits with Pass/Fail/Hold/Re-interview.
 */

'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useToast } from '@/components/ui';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { useCandidateIdParam } from './useCandidateOptions';
import CandidateSalaryPanel from './CandidateSalaryPanel';

interface CriteriaItem {
  criteriaId: number;
  criteriaName: string;
  maxScore: number;
  minScore: number;
  weightage: number;
  passingScore: number;
  ratingScale: string;
  mandatory?: boolean;
  remarksRequired?: boolean;
}

interface ExistingEval {
  id: number;
  criteriaId: number;
  score: number;
  maxScore: number;
  remarks: string | null;
}

interface ScheduleInfo {
  id: number;
  status: string;
  candidateId: number;
  interviewLevelId: number;
  interviewTypeId: number;
  scheduledDate: string;
  startTime: string;
  candidate: { applicationNo: string; firstName: string; lastName: string; department: { name: string } | null; designation: { name: string } | null };
  interviewLevel: { levelName: string; allowReinterview: boolean };
  interviewType: { typeName: string };
  interviewer: { firstName: string; lastName: string };
}

interface EvalData {
  schedule: ScheduleInfo;
  canSubmit: boolean;
  passingScore: number;
  remarksRequired: boolean;
  criteria: CriteriaItem[];
  existingEvaluations: ExistingEval[];
  summary: { result: string; weightedScore: number; recommendation: string; strengths: string; weaknesses: string; finalRemarks: string; computedResult?: string | null; overrideStatus?: string | null } | null;
}

interface ScheduleOption { id: number; candidate: { firstName: string; lastName: string }; interviewLevel: { levelName: string }; scheduledDate: string; status?: string; evaluationSummary?: { result: string } | null }

const inputClass = 'w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]';
const inputStyle = { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' } as const;
const labelClass = 'block text-sm font-medium mb-1';

export default function EvaluationTab() {
  return (
    <Suspense fallback={<div className="p-4 text-sm" style={{ color: 'var(--text-muted)' }}>Loading...</div>}>
      <EvaluationInner />
    </Suspense>
  );
}

function EvaluationInner() {
  const searchParams = useSearchParams();
  const toast = useToast();
  const scheduleIdParam = searchParams.get('scheduleId') ?? '';
  // Hand-off from the pipeline grid: ?candidateId= narrows the picker to that
  // candidate's interviews and auto-selects the latest one still unscored.
  const candidateIdParam = useCandidateIdParam();

  const [scheduleId, setScheduleId] = useState(scheduleIdParam);
  const [schedules, setSchedules] = useState<ScheduleOption[]>([]);
  const [data, setData] = useState<EvalData | null>(null);
  const [loading, setLoading] = useState(false);

  const [scores, setScores] = useState<Record<number, number>>({});
  const [remarks, setRemarks] = useState<Record<number, string>>({});
  const [recommendation, setRecommendation] = useState('');
  const [strengths, setStrengths] = useState('');
  const [weaknesses, setWeaknesses] = useState('');
  const [finalRemarks, setFinalRemarks] = useState('');
  const [overrideRemarks, setOverrideRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [salaryOpen, setSalaryOpen] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams({ limit: '50' });
    if (candidateIdParam) params.set('candidateId', candidateIdParam);
    // An interviewer sees only their own interviews; a login with no linked
    // employee (an admin) falls back to the full list, read-only.
    fetch(`/api/recruitment/interview-schedules?${params}&mine=1`)
      .then((r) => r.json())
      .then((j) => (j.notLinked ? fetch(`/api/recruitment/interview-schedules?${params}`).then((r) => r.json()) : j))
      .then((j) => {
        const list: ScheduleOption[] = j.data ?? [];
        setSchedules(list);
        if (candidateIdParam && !scheduleIdParam && list.length) {
          const pending = list.find((s) => !s.evaluationSummary && s.status !== 'Cancelled');
          setScheduleId(String((pending ?? list[0]).id));
        }
      });
  }, [candidateIdParam, scheduleIdParam]);

  const fetchData = async (id: string) => {
    if (!id) { setData(null); return; }
    setLoading(true);
    try {
      const res = await fetch(`/api/recruitment/interview-schedules/${id}/evaluate`);
      const json = await res.json();
      if (json.criteria) {
        setData(json);
        // Pre-fill from existing evaluations
        const sMap: Record<number, number> = {};
        const rMap: Record<number, string> = {};
        for (const ev of json.existingEvaluations ?? []) {
          sMap[ev.criteriaId] = ev.score;
          if (ev.remarks) rMap[ev.criteriaId] = ev.remarks;
        }
        setScores(sMap);
        setRemarks(rMap);
        setRecommendation('');
        setStrengths('');
        setWeaknesses('');
        setFinalRemarks('');
        setOverrideRemarks('');
        if (json.summary) {
          setRecommendation(json.summary.recommendation ?? '');
          setStrengths(json.summary.strengths ?? '');
          setWeaknesses(json.summary.weaknesses ?? '');
          setFinalRemarks(json.summary.finalRemarks ?? '');
        }
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (scheduleIdParam && !scheduleId) setScheduleId(scheduleIdParam);
  }, [scheduleIdParam]);

  useEffect(() => {
    fetchData(scheduleId);
  }, [scheduleId]);

  // Live weighted score calculation
  const liveCalc = (() => {
    if (!data?.criteria.length) return { weighted: 0, passing: 70, result: '—', belowMin: [] as string[] };
    let weighted = 0;
    let totalWeight = 0;
    const belowMin: string[] = [];
    for (const c of data.criteria) {
      const score = scores[c.criteriaId] ?? 0;
      const weight = c.weightage ?? 0;
      weighted += (score / c.maxScore) * weight;
      totalWeight += weight;
      if (scores[c.criteriaId] != null && c.minScore > 0 && score < c.minScore) belowMin.push(c.criteriaName);
    }
    // No weightages configured → plain average, matching the API's fallback.
    const normalized =
      totalWeight > 0
        ? (weighted / totalWeight) * 100
        : (data.criteria.reduce((sum, c) => sum + (scores[c.criteriaId] ?? 0) / (c.maxScore || 1), 0) / data.criteria.length) * 100;
    const passing = data.passingScore ?? data.criteria[0]?.passingScore ?? 70;
    const result = normalized >= passing && belowMin.length === 0 ? 'Pass' : 'Fail';
    return { weighted: normalized, passing, result, belowMin };
  })();

  // Pass / Fail the recommendation implies, to know when an override is needed.
  const recPasses = recommendation === 'Select' || recommendation === 'Next Level';
  const needsOverride = (recPasses && liveCalc.result === 'Fail') || (recommendation === 'Reject' && liveCalc.result === 'Pass');
  const readOnly = !data?.canSubmit || (data?.schedule.status !== 'Scheduled' && data?.schedule.status !== 'Pending');

  const submit = async () => {
    if (!scheduleId || !data) return;
    if (data.criteria.some((c) => c.mandatory !== false && scores[c.criteriaId] == null)) {
      toast.error('Please score all mandatory criteria');
      return;
    }
    const missingRemark = data.criteria.find((c) => c.remarksRequired && !remarks[c.criteriaId]?.trim());
    if (missingRemark) {
      toast.error(`Remarks are required for ${missingRemark.criteriaName}`);
      return;
    }
    if (data.remarksRequired && !finalRemarks.trim()) {
      toast.error('Final remarks are required for this interview type');
      return;
    }
    if (needsOverride && !overrideRemarks.trim()) {
      toast.error('Enter override remarks to record a recommendation that differs from the calculated result');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        evaluations: data.criteria
          .filter((c) => scores[c.criteriaId] != null)
          .map((c) => ({
            criteriaId: c.criteriaId,
            score: scores[c.criteriaId],
            maxScore: c.maxScore,
            remarks: remarks[c.criteriaId] ?? null,
          })),
        recommendation: recommendation || null,
        overrideRemarks: needsOverride ? overrideRemarks.trim() : null,
        strengths: strengths || null,
        weaknesses: weaknesses || null,
        finalRemarks: finalRemarks || null,
      };
      const res = await fetch(`/api/recruitment/interview-schedules/${scheduleId}/evaluate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Submission failed');
      toast.success(`Evaluation submitted — ${json.evaluationSummary?.result} (${Number(json.evaluationSummary?.weightedScore).toFixed(1)}%)`);
      setSchedules((list) => list.map((s) => (s.id === Number(scheduleId) ? { ...s, status: 'Completed', evaluationSummary: json.evaluationSummary } : s)));
      fetchData(scheduleId);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  const scheduleOptions = schedules.map((s) => ({
    label: `#${s.id} — ${s.candidate?.firstName} ${s.candidate?.lastName} (${s.interviewLevel?.levelName ?? ''}, ${new Date(s.scheduledDate).toLocaleDateString()})${s.evaluationSummary ? ` · ${s.evaluationSummary.result}` : ''}`,
    value: s.id,
  }));

  return (
    <div className="space-y-4">
      <div className="max-w-md">
        <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Select Interview Schedule</label>
        <SearchableSelect value={scheduleId} options={scheduleOptions} onChange={(v) => setScheduleId(String(v))} placeholder="Search by candidate or schedule..." />
        {candidateIdParam && schedules.length === 0 && (
          <p className="mt-2 text-sm" style={{ color: 'var(--text-muted)' }}>
            No interview is scheduled for this candidate yet — schedule one first.
          </p>
        )}
      </div>

      {loading && <div className="p-4 text-sm" style={{ color: 'var(--text-muted)' }}>Loading scorecard...</div>}

      {data && !loading && (
        <>
          {/* Candidate / interview header */}
          <div className="card grid grid-cols-2 gap-3 p-4 text-sm md:grid-cols-3" style={{ color: 'var(--text-primary)' }}>
            <div><span className="block text-xs" style={{ color: 'var(--text-muted)' }}>Candidate</span>{data.schedule.candidate.firstName} {data.schedule.candidate.lastName} ({data.schedule.candidate.applicationNo})</div>
            <div><span className="block text-xs" style={{ color: 'var(--text-muted)' }}>Department / Designation</span>{data.schedule.candidate.department?.name ?? '—'} / {data.schedule.candidate.designation?.name ?? '—'}</div>
            <div><span className="block text-xs" style={{ color: 'var(--text-muted)' }}>Interview Level</span>{data.schedule.interviewLevel.levelName} · {data.schedule.interviewType.typeName}</div>
            <div><span className="block text-xs" style={{ color: 'var(--text-muted)' }}>Interviewer</span>{data.schedule.interviewer.firstName} {data.schedule.interviewer.lastName}</div>
            <div><span className="block text-xs" style={{ color: 'var(--text-muted)' }}>Interview Date</span>{new Date(data.schedule.scheduledDate).toLocaleDateString()} {data.schedule.startTime}</div>
          </div>
          {!data.canSubmit && !data.summary && (
            <div className="card p-3 text-sm" style={{ color: 'var(--text-muted)' }}>
              Only the assigned interviewer can submit this evaluation. You are viewing it read-only.
            </div>
          )}
          {/* Salary negotiation — editable only on rounds whose process level allows it (Masters → Interview Process). */}
          <div className="card p-4">
            <button type="button" onClick={() => setSalaryOpen((o) => !o)} className="text-sm font-medium hover:underline" style={{ color: 'var(--primary)' }}>
              {salaryOpen ? 'Hide salary negotiation' : 'Salary negotiation'}
            </button>
            {salaryOpen && (
              <div className="mt-3">
                <CandidateSalaryPanel key={data.schedule.id} candidateId={data.schedule.candidateId} interviewScheduleId={data.schedule.id} />
              </div>
            )}
          </div>
          {/* Live score summary */}
          <div className="card p-4">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Weighted Score</span>
                <p className="text-2xl font-bold" style={{ color: liveCalc.result === 'Pass' ? 'var(--color-success)' : 'var(--color-danger)' }}>
                  {liveCalc.weighted.toFixed(1)}%
                </p>
              </div>
              <div className="text-right">
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Passing Score</span>
                <p className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>{liveCalc.passing}%</p>
              </div>
              <div className="text-right">
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Result</span>
                <p className="text-lg font-semibold" style={{ color: liveCalc.result === 'Pass' ? 'var(--color-success)' : 'var(--color-danger)' }}>
                  {liveCalc.result}
                </p>
              </div>
            </div>
            {liveCalc.belowMin.length > 0 && (
              <p className="mt-2 text-xs" style={{ color: 'var(--color-danger)' }}>
                Below the minimum on: {liveCalc.belowMin.join(', ')} — this fails the interview even if the overall score passes.
              </p>
            )}
          </div>

          {data.summary && (
            <div className="card p-4" style={{ backgroundColor: 'var(--color-success-bg)' }}>
              <p className="text-sm font-semibold" style={{ color: 'var(--color-success)' }}>
                Evaluated — {data.summary.result} ({Number(data.summary.weightedScore).toFixed(1)}%) · {data.summary.recommendation}. An evaluation is final; schedule a re-interview if another round is needed.
                {data.summary.overrideStatus === 'Pending' && ' The recommendation overrides the calculated result and is awaiting approval — the candidate has not moved yet.'}
                {data.summary.overrideStatus === 'Approved' && ' The override was approved.'}
                {data.summary.overrideStatus === 'Rejected' && ' The override was rejected — the calculated result stands.'}
              </p>
            </div>
          )}

          {/* Scorecard */}
          <div className="card p-5 space-y-4">
            <h3 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>Scorecard</h3>
            <div className="space-y-3">
              {data.criteria.map((c) => (
                <div key={c.criteriaId} className="grid grid-cols-12 gap-3 items-start rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
                  <div className="col-span-4">
                    <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{c.criteriaName}</p>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Max: {c.maxScore} · Weight: {c.weightage}%{c.minScore > 0 ? ` · Min: ${c.minScore}` : ''}{c.mandatory === false ? '' : ' · Mandatory'}
                    </p>
                  </div>
                  <div className="col-span-2">
                    <label className="text-xs" style={{ color: 'var(--text-muted)' }}>Score (0-{c.maxScore})</label>
                    <input
                      type="number"
                      min={0}
                      max={c.maxScore}
                      step="0.5"
                      className={inputClass}
                      style={inputStyle}
                      value={scores[c.criteriaId] ?? ''}
                      disabled={readOnly}
                      onChange={(e) => setScores({ ...scores, [c.criteriaId]: Number(e.target.value) })}
                    />
                  </div>
                  <div className="col-span-6">
                    <label className="text-xs" style={{ color: 'var(--text-muted)' }}>Remarks{c.remarksRequired ? ' *' : ''}</label>
                    <input
                      className={inputClass}
                      style={inputStyle}
                      value={remarks[c.criteriaId] ?? ''}
                      disabled={readOnly}
                      onChange={(e) => setRemarks({ ...remarks, [c.criteriaId]: e.target.value })}
                      placeholder={c.remarksRequired ? 'Required' : 'Optional'}
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* Summary fields */}
            <div className="space-y-3 border-t pt-4" style={{ borderColor: 'var(--border-main)' }}>
              <div>
                <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Recommendation</label>
                <select className={inputClass} style={inputStyle} value={recommendation} disabled={readOnly} onChange={(e) => setRecommendation(e.target.value)}>
                  <option value="">Auto (based on score)</option>
                  <option value="Select">Select</option>
                  <option value="Reject">Reject</option>
                  <option value="Hold">Hold</option>
                  <option value="Next Level">Next Level</option>
                  <option value="Re-interview">Re-interview</option>
                </select>
              </div>
              {needsOverride && !readOnly && (
                <div>
                  <label className={labelClass} style={{ color: 'var(--color-warning)' }}>
                    Override remarks * — the calculated result is {liveCalc.result.toUpperCase()}, but you chose “{recommendation}”
                  </label>
                  <textarea className={inputClass} style={inputStyle} rows={2} value={overrideRemarks} onChange={(e) => setOverrideRemarks(e.target.value)} placeholder="Why is the calculated result being overridden?" />
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Strengths</label>
                  <textarea className={inputClass} style={inputStyle} rows={2} value={strengths} disabled={readOnly} onChange={(e) => setStrengths(e.target.value)} />
                </div>
                <div>
                  <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Weaknesses</label>
                  <textarea className={inputClass} style={inputStyle} rows={2} value={weaknesses} disabled={readOnly} onChange={(e) => setWeaknesses(e.target.value)} />
                </div>
              </div>
              <div>
                <label className={labelClass} style={{ color: 'var(--text-primary)' }}>Final Remarks{data.remarksRequired ? ' *' : ''}</label>
                <textarea className={inputClass} style={inputStyle} rows={2} value={finalRemarks} disabled={readOnly} onChange={(e) => setFinalRemarks(e.target.value)} />
              </div>
            </div>

            {!readOnly && (
              <div className="flex justify-end">
                <button onClick={submit} disabled={submitting} className="rounded-lg px-6 py-2 text-sm font-medium text-white" style={{ backgroundColor: 'var(--primary)', opacity: submitting ? 0.6 : 1 }}>
                  {submitting ? 'Submitting...' : 'Submit Evaluation'}
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
