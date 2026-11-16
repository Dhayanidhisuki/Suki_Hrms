'use client';

/**
 * Workforce › Attendance › Face Enrollment (workforce.face.manage)
 *
 *  - To check: face photos employees set up themselves — in use already.
 *    HR compares them with the profile photo and recent punch selfies, then
 *    confirms or rejects (deleted; the employee takes them again, sees why).
 *  - Requests: employees asking to replace their photos. Allow once (open
 *    7 days, closed when they save new photos) or decline.
 *  - Enrolled: photos in use. View, allow an update, retake in person, remove.
 *  - Not enrolled: capture the five photos in person.
 *
 * Punch selfies are compared with the photos in use (src/lib/faceMatch.ts);
 * employees without them are compared with the profile photo.
 *
 * Fingerprint (switch at the top): fingerprints set up from the mobile app —
 * a punch needs face OR fingerprint. See FingerprintEnrollmentPanel.
 */

import { useCallback, useEffect, useState } from 'react';
import { ScanFace, Check, X, Trash2, Camera, Unlock, Lock } from 'lucide-react';
import { Button, Checkbox, EmptyState, MasterSearchInput, OverlayModal, PageHeader, SectionCard, Spinner, StatusBadge, Tabs, useConfirm, useToast } from '@/components/ui';
import FaceEnrollCapture, { type SubmitOutcome } from '@/components/face/FaceEnrollCapture';
import FingerprintEnrollmentPanel from '@/components/face/FingerprintEnrollmentPanel';
import { POSE_LABEL, UPDATE_ALLOW_DAYS, type EnrollPose } from '@/lib/faceScoring';

type View = 'check' | 'requests' | 'enrolled' | 'none';

interface Row {
  employeeId: number; code: string; name: string; department: string | null; designation: string | null;
  consented: boolean; hasProfilePhoto: boolean;
  allowedUntil: string | null;
  request: { at: string; note: string | null } | null;
  enrollment: { id: number; origin: string; consistency: number | null; galleryScore: number | null; isUpdate: boolean; since: string; hrChecked: boolean; poses: number; learned: number } | null;
}
interface Detail {
  id: number; status: string; origin: string; consistency: number | null; galleryScore: number | null;
  submittedAt: string; hrChecked: boolean; reviewNote: string | null;
  samples: { pose: string; photo: string | null }[];
  employee: { id: number; code: string; name: string; consented: boolean; profilePhoto: string | null } | null;
  recentPunches: { date: string; photo: string | null; check: string | null; score: number | null }[];
}

const pct = (v: number | null) => (v == null ? '—' : `${Math.round(v * 100)}%`);
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

/** Same pass mark the server uses by default (FACE_MATCH_THRESHOLD). Only colours the score here. */
const PASS = 0.6;
function ScorePill({ label, value, hint }: { label: string; value: number | null; hint: string }) {
  const tone = value == null ? 'neutral' : value >= PASS ? 'success' : 'warning';
  return (
    <div className="rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border-main)' }} title={hint}>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">{label}</p>
      <StatusBadge tone={tone} size="sm">{pct(value)}</StatusBadge>
    </div>
  );
}

function PhotoTile({ src, caption, mirrored }: { src: string | null; caption: string; mirrored?: boolean }) {
  return (
    <figure className="flex flex-col items-center gap-1">
      <div className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg border bg-[var(--bg-subtle)]" style={{ borderColor: 'var(--border-main)' }}>
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={caption} className="h-full w-full object-cover" style={mirrored ? { transform: 'scaleX(-1)' } : undefined} />
        ) : (
          <span className="text-[11px] text-[var(--text-muted)]">No photo</span>
        )}
      </div>
      <figcaption className="text-center text-[11px] leading-tight text-[var(--text-muted)]">{caption}</figcaption>
    </figure>
  );
}

export default function FaceEnrollmentPage() {
  const toast = useToast();
  const { confirm, prompt } = useConfirm();
  const [mode, setMode] = useState<'face' | 'fingerprint'>('face');
  const [view, setView] = useState<View>('check');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [counts, setCounts] = useState<Record<View, number>>({ check: 0, requests: 0, enrolled: 0, none: 0 });
  const [denied, setDenied] = useState(false);

  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [deciding, setDeciding] = useState(false);

  const [captureFor, setCaptureFor] = useState<Row | null>(null);
  const [captureConsent, setCaptureConsent] = useState(false);
  const [captureStarted, setCaptureStarted] = useState(false);

  const load = useCallback(async (v: View, s: string) => {
    const res = await fetch(`/api/workforce/face-enrollment?view=${v}&search=${encodeURIComponent(s)}`);
    if (res.status === 403) { setDenied(true); setRows([]); return; }
    const json = await res.json().catch(() => ({ data: [] }));
    setRows(json.data ?? []);
    if (json.counts) setCounts(json.counts);
  }, []);
  const reload = () => void load(view, search);

  useEffect(() => {
    const t = setTimeout(() => void load(view, search), search ? 300 : 0);
    return () => clearTimeout(t);
  }, [view, search, load]);

  const openDetail = async (enrollmentId: number) => {
    setDetailLoading(true);
    setDetail(null);
    try {
      const res = await fetch(`/api/workforce/face-enrollment/${enrollmentId}`);
      const json = await res.json();
      if (!res.ok) { toast.error(json.error ?? 'Could not load the photos'); return; }
      setDetail(json as Detail);
    } finally {
      setDetailLoading(false);
    }
  };

  const decide = async (action: 'confirm' | 'reject') => {
    if (!detail) return;
    let note: string | null = null;
    if (action === 'reject') {
      note = await prompt({ title: 'Reject face photos', message: 'The photos are deleted and the employee takes them again. Tell them what to fix — they see this note.', placeholder: 'e.g. Too dark, or someone else is in the photos', confirmLabel: 'Reject', required: true, multiline: true });
      if (note == null) return;
    }
    setDeciding(true);
    try {
      const res = await fetch(`/api/workforce/face-enrollment/${detail.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, note }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(json.error ?? 'Could not save'); return; }
      toast.success(action === 'confirm' ? 'Marked as checked.' : 'Face photos rejected and deleted.');
      setDetail(null);
      reload();
    } finally {
      setDeciding(false);
    }
  };

  const setAllow = async (row: Row, allowUpdate: boolean) => {
    const res = await fetch(`/api/workforce/face-enrollment/employees/${row.employeeId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ allowUpdate }) });
    if (!res.ok) { toast.error('Could not save'); return; }
    toast.success(allowUpdate ? `${row.name} can update their face photos once (open ${UPDATE_ALLOW_DAYS} days).` : row.request ? 'Request declined.' : 'Update taken back.');
    reload();
  };

  const remove = async (row: Row) => {
    const ok = await confirm({
      title: `Remove ${row.name}'s face photos?`,
      message: 'All their face photos are deleted. Their punches are compared with the profile photo until they set up new ones.',
      confirmLabel: 'Remove photos',
      tone: 'danger',
    });
    if (!ok) return;
    const res = await fetch(`/api/workforce/face-enrollment/employees/${row.employeeId}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (!res.ok) { toast.error('Could not remove the photos'); return; }
    toast.success('Face photos removed.');
    reload();
  };

  const openCapture = (row: Row) => { setCaptureFor(row); setCaptureConsent(row.consented); setCaptureStarted(false); };
  const closeCapture = () => { setCaptureFor(null); setCaptureStarted(false); };

  const submitCapture = async (photos: { pose: EnrollPose; photo: string }[]): Promise<SubmitOutcome> => {
    if (!captureFor) return { ok: false, error: 'No employee selected' };
    const res = await fetch(`/api/workforce/face-enrollment/employees/${captureFor.employeeId}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ photos, consentConfirmed: true }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: json.error, problems: json.problems };
    toast.success(`Face photos saved for ${captureFor.name}.`);
    closeCapture();
    reload();
    return { ok: true };
  };

  if (denied) {
    return (
      <div className="space-y-4">
        <PageHeader eyebrow="Workforce" title="Face Enrollment" />
        <EmptyState title="No access" description="Your role needs the Face Enrollment permission (Admin › Roles)." />
      </div>
    );
  }

  const emptyText: Record<View, { title: string; description: string }> = {
    check: { title: 'Nothing to check', description: 'Face photos employees set up from Self Service › Attendance Punch appear here for a quick look.' },
    requests: { title: 'No requests', description: 'Employees who ask to update their face photos appear here.' },
    enrolled: { title: 'Nobody enrolled yet', description: 'Employees set up their own photos, or capture them in person from Not enrolled.' },
    none: { title: 'Everyone is enrolled', description: 'Every active employee has face photos in use.' },
  };

  const allowButtons = (r: Row) => (r.allowedUntil ? (
    <>
      <StatusBadge tone="success" size="xs"><Unlock className="h-3 w-3" /> Allowed until {day(r.allowedUntil)}</StatusBadge>
      <Button variant="ghost" size="sm" onClick={() => void setAllow(r, false)}><Lock className="mr-1 h-3.5 w-3.5" /> Take back</Button>
    </>
  ) : (
    <Button variant={r.request ? 'primary' : 'secondary'} size="sm" onClick={() => void setAllow(r, true)}><Unlock className="mr-1 h-3.5 w-3.5" /> Allow once</Button>
  ));

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Workforce"
        title="Face Enrollment"
        description="Face photos each in-app punch selfie is compared with — five angles per employee instead of a single profile photo. Fingerprints set up from the mobile app are an alternative: a punch needs face or fingerprint."
      />

      <Tabs<'face' | 'fingerprint'>
        variant="segmented"
        tabs={[{ key: 'face', label: 'Face photos' }, { key: 'fingerprint', label: 'Fingerprint' }]}
        active={mode}
        onChange={setMode}
      />

      {mode === 'fingerprint' ? <FingerprintEnrollmentPanel /> : (<>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs<View>
          tabs={[
            { key: 'check', label: 'To check', count: counts.check },
            { key: 'requests', label: 'Requests', count: counts.requests },
            { key: 'enrolled', label: 'Enrolled', count: counts.enrolled },
            { key: 'none', label: 'Not enrolled', count: counts.none },
          ]}
          active={view}
          onChange={(v) => { setRows(null); setView(v); }}
        />
        <MasterSearchInput value={search} onChange={setSearch} placeholder="Search name or code" widthClass="w-56" />
      </div>

      <SectionCard flush>
        {rows === null ? (
          <div className="flex justify-center p-8"><Spinner /></div>
        ) : rows.length === 0 ? (
          <EmptyState compact title={emptyText[view].title} description={emptyText[view].description} />
        ) : (
          <ul className="divide-y divide-[var(--border-main)]">
            {rows.map((r) => (
              <li key={r.employeeId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{r.name} <span className="font-normal text-[var(--text-muted)]">· {r.code}</span></p>
                  <p className="truncate text-xs text-[var(--text-muted)]">{[r.designation, r.department].filter(Boolean).join(' · ') || '—'}</p>
                  {view === 'requests' && r.request && (
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">Asked {day(r.request.at)}{r.request.note ? ` — “${r.request.note}”` : ''}</p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {view === 'check' && r.enrollment && (
                    <>
                      <StatusBadge tone={r.enrollment.isUpdate ? 'info' : 'neutral'} size="xs">{r.enrollment.isUpdate ? 'Update' : 'First set'}</StatusBadge>
                      <span className="text-xs text-[var(--text-muted)]">In use since {day(r.enrollment.since)}</span>
                      <Button size="sm" onClick={() => void openDetail(r.enrollment!.id)}>Check</Button>
                    </>
                  )}
                  {view === 'requests' && (
                    <>
                      {allowButtons(r)}
                      {r.request && !r.allowedUntil && (
                        <Button variant="ghost" size="sm" onClick={() => void setAllow(r, false)}><X className="mr-1 h-3.5 w-3.5" /> Decline</Button>
                      )}
                    </>
                  )}
                  {view === 'enrolled' && r.enrollment && (
                    <>
                      <span className="text-xs text-[var(--text-muted)]">
                        {r.enrollment.poses} photos{r.enrollment.learned ? ` + ${r.enrollment.learned} learned` : ''} · {r.enrollment.origin === 'hr' ? 'taken by HR' : 'by employee'} {day(r.enrollment.since)}
                      </span>
                      {!r.enrollment.hrChecked && <StatusBadge tone="warning" size="xs">To check</StatusBadge>}
                      <Button variant="secondary" size="sm" onClick={() => void openDetail(r.enrollment!.id)}>View</Button>
                      {allowButtons(r)}
                      <Button variant="secondary" size="sm" onClick={() => openCapture(r)}><Camera className="mr-1 h-3.5 w-3.5" /> Retake</Button>
                      <Button variant="ghost" size="sm" onClick={() => void remove(r)} aria-label={`Remove ${r.name}'s face photos`}><Trash2 className="h-3.5 w-3.5" /></Button>
                    </>
                  )}
                  {view === 'none' && (
                    <>
                      {!r.hasProfilePhoto && <StatusBadge tone="warning" size="xs">No profile photo</StatusBadge>}
                      <Button variant="secondary" size="sm" onClick={() => openCapture(r)}><ScanFace className="mr-1 h-3.5 w-3.5" /> Capture in person</Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
      </>)}

      {/* Check / view one set */}
      <OverlayModal
        open={detailLoading || detail !== null}
        onClose={() => setDetail(null)}
        title={detail && !detail.hrChecked ? 'Check face photos' : 'Face photos'}
        subtitle={detail?.employee ? `${detail.employee.code} — ${detail.employee.name} · in use since ${day(detail.submittedAt)}${detail.origin === 'hr' ? ' · taken by HR' : ''}` : undefined}
        size="xl"
        footer={detail && detail.status === 'approved' && !detail.hrChecked ? (
          <div className="flex justify-end gap-2">
            <Button variant="secondary" disabled={deciding} onClick={() => void decide('reject')}><X className="mr-1 h-4 w-4" /> Reject</Button>
            <Button disabled={deciding} onClick={() => void decide('confirm')}><Check className="mr-1 h-4 w-4" /> Looks right</Button>
          </div>
        ) : undefined}
      >
        {!detail ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap gap-3">
              <ScorePill label="Same person in all 5" value={detail.consistency} hint="How well each photo matches the others in this set. Low: the photos may show different people, or one is very poor." />
              {detail.galleryScore != null && (
                <ScorePill label="Matches previous photos" value={detail.galleryScore} hint="How well these photos match the ones they replaced. Low: a different face may have been put on this record." />
              )}
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Face photos</p>
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
                {detail.samples.map((s) => <PhotoTile key={s.pose} src={s.photo} caption={POSE_LABEL[s.pose] ?? s.pose} mirrored />)}
              </div>
            </div>

            <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,3fr)]">
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Profile photo</p>
                <div className="max-w-[140px]"><PhotoTile src={detail.employee?.profilePhoto ?? null} caption="From the employee record" /></div>
              </div>
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Recent punch selfies</p>
                {detail.recentPunches.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">No in-app punches yet.</p>
                ) : (
                  <div className="grid grid-cols-3 gap-3">
                    {detail.recentPunches.map((p) => <PhotoTile key={p.date} src={p.photo} caption={`${day(p.date)}${p.score != null ? ` · ${pct(p.score)}` : ''}`} />)}
                  </div>
                )}
              </div>
            </div>

            {detail.status === 'approved' && !detail.hrChecked && (
              <p className="text-xs text-[var(--text-muted)]">
                These photos are already in use. Confirm if every photo clearly shows the same person as the profile photo and the recent punches. Reject deletes them and asks the employee to take them again.
              </p>
            )}
          </div>
        )}
      </OverlayModal>

      {/* Capture in person */}
      <OverlayModal
        open={captureFor !== null}
        onClose={closeCapture}
        title="Capture face photos in person"
        subtitle={captureFor ? `${captureFor.code} — ${captureFor.name}` : undefined}
        size="lg"
      >
        {captureFor && !captureStarted ? (
          <div className="space-y-4 text-sm text-[var(--text-secondary)]">
            <p>Take the five photos with the employee in front of you. They are in use at once and replace any photos in use.</p>
            {captureFor.consented ? (
              <p className="text-xs text-[var(--text-muted)]">The employee has already agreed to the use of their face photos.</p>
            ) : (
              <Checkbox checked={captureConsent} onChange={setCaptureConsent} label="The employee is here and agrees that their face photos are kept and used to check attendance punches." />
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={closeCapture}>Cancel</Button>
              <Button disabled={!captureConsent} onClick={() => setCaptureStarted(true)}><Camera className="mr-1.5 h-4 w-4" /> Start camera</Button>
            </div>
          </div>
        ) : captureFor ? (
          <FaceEnrollCapture onSubmit={submitCapture} onCancel={closeCapture} submitLabel="Save photos" />
        ) : null}
      </OverlayModal>
    </div>
  );
}
