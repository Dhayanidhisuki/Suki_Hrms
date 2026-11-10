'use client';

/**
 * ESS — Face photos for the punch photo check.
 *
 * Every in-app punch selfie is compared with these photos (straight, turned
 * left, turned right, chin up, chin down) instead of only the profile photo,
 * so a turned head or different light still matches. The employee sets them
 * up once and they're in use at once (HR checks them afterwards). To replace
 * them later the employee asks HR, who allows one update.
 * Server side: src/lib/faceEnrollment.ts, /api/ess/face.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ScanFace, ShieldCheck, CheckCircle2, AlertTriangle, ArrowLeft, Clock, Unlock } from 'lucide-react';
import { Alert, Button, Checkbox, PageHeader, SectionCard, Spinner, StatusBadge, useConfirm, useToast } from '@/components/ui';
import FaceEnrollCapture, { type SubmitOutcome } from '@/components/face/FaceEnrollCapture';
import type { EnrollPose } from '@/lib/faceScoring';

interface FaceState {
  consented: boolean;
  consentAt: string | null;
  status: 'none' | 'active';
  active: { id: number; since: string; poses: number; learned: number; origin: string; hrChecked: boolean } | null;
  canUpload: 'first' | 'allowed' | 'locked';
  allowedUntil: string | null;
  request: { at: string; note: string | null } | null;
  lastRejection: { at: string | null; note: string | null } | null;
}

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

export default function FaceSetupPage() {
  const toast = useToast();
  const { confirm, prompt } = useConfirm();
  const [state, setState] = useState<FaceState | null>(null);
  const [loadError, setLoadError] = useState('');
  const [agreeTicked, setAgreeTicked] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/ess/face');
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { setLoadError(json.error ?? 'Could not load your face photos.'); return; }
    setLoadError('');
    setState(json as FaceState);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const post = async (url: string, body: unknown, done?: string) => {
    setBusy(true);
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(json.error ?? 'Could not save.'); return; }
      setState(json as FaceState);
      if (done) toast.success(done);
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async () => {
    const ok = await confirm({
      title: 'Delete your face photos?',
      message: 'All your face photos are deleted and your punches are compared with your profile photo again. You can set them up again later.',
      confirmLabel: 'Delete photos',
      tone: 'danger',
    });
    if (ok) await post('/api/ess/face/consent', { agree: false }, 'Your face photos were deleted.');
  };

  const askForUpdate = async () => {
    const note = await prompt({
      title: 'Ask HR to update your face photos',
      message: 'HR will allow you to take your photos again. Tell them why (optional).',
      placeholder: 'e.g. New glasses, beard, my punches keep getting flagged',
      confirmLabel: 'Send request',
      multiline: true,
    });
    if (note === null) return;
    await post('/api/ess/face/request', { note }, 'Request sent to HR.');
  };

  const submit = async (photos: { pose: EnrollPose; photo: string }[]): Promise<SubmitOutcome> => {
    const res = await fetch('/api/ess/face', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ photos }) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: json.error, problems: json.problems };
    setState(json.state as FaceState);
    setCapturing(false);
    toast.success('Your face photos are saved and in use.');
    return { ok: true };
  };

  const header = (
    <PageHeader
      eyebrow="Self Service"
      title="Face Photos"
      description="Your punch selfie is compared with these photos to confirm it's you."
      actions={<Link href="/ess/attendance-punch"><Button variant="ghost" size="sm"><ArrowLeft className="mr-1 h-3.5 w-3.5" /> Attendance Punch</Button></Link>}
    />
  );

  if (loadError) return <div className="space-y-6">{header}<Alert tone="danger">{loadError}</Alert></div>;
  if (!state) return <div className="flex justify-center p-6"><Spinner /></div>;

  if (capturing && state.canUpload !== 'locked') {
    return (
      <div className="space-y-6">
        {header}
        <SectionCard
          title={state.status === 'active' ? 'Update your face photos' : 'Set up your face photos'}
          description={state.canUpload === 'first'
            ? 'Five quick photos. Good light, face inside the oval, nobody else in the frame. You set these up once.'
            : 'Five quick photos. They replace your current ones as soon as you save them.'}
        >
          <FaceEnrollCapture onSubmit={submit} onCancel={() => setCapturing(false)} submitLabel="Save photos" />
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {header}

      {!state.consented ? (
        <SectionCard title="Before you start" description="Why we ask for face photos and what happens to them.">
          <div className="space-y-4 text-sm text-[var(--text-secondary)]">
            <ul className="list-disc space-y-1.5 pl-5">
              <li>You take five photos of your face: straight, turned left, turned right, chin up and chin down.</li>
              <li>Each punch selfie is compared with them, so a turned head or different light still matches. This replaces comparing with your profile photo only.</li>
              <li>You set them up once. To change them later, you ask HR, who allows one update.</li>
              <li>Photos are stored encrypted and used only for the punch check. You can delete them here at any time.</li>
            </ul>
            <Checkbox checked={agreeTicked} onChange={setAgreeTicked} label="I agree that my face photos are kept and used to check my attendance punches." />
            <Button disabled={!agreeTicked || busy} onClick={() => void post('/api/ess/face/consent', { agree: true })}>
              <ShieldCheck className="mr-1.5 h-4 w-4" /> Agree and continue
            </Button>
          </div>
        </SectionCard>
      ) : (
        <>
          {state.lastRejection && (
            <Alert tone="warning">
              <span className="inline-flex items-center gap-1 font-semibold"><AlertTriangle className="h-3.5 w-3.5" /> HR asked you to take your photos again</span>
              {state.lastRejection.note ? <> — {state.lastRejection.note}</> : null}
            </Alert>
          )}

          <SectionCard title="Status">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)]">
                  {state.status === 'active'
                    ? <CheckCircle2 className="h-5 w-5 text-[var(--color-success)]" />
                    : <ScanFace className="h-5 w-5 text-[var(--text-muted)]" />}
                </span>
                <div className="space-y-1">
                  {state.status === 'active' && state.active ? (
                    <>
                      <StatusBadge tone="success" size="xs" dot>In use</StatusBadge>
                      <p className="text-sm text-[var(--text-primary)]">{state.active.poses} photos{state.active.learned ? ` + ${state.active.learned} from recent punches` : ''}</p>
                      <p className="text-xs text-[var(--text-muted)]">
                        Since {date(state.active.since)}{state.active.origin === 'hr' ? ' · taken by HR' : state.active.hrChecked ? ' · checked by HR' : ' · HR will check them'}
                      </p>
                    </>
                  ) : (
                    <>
                      <StatusBadge tone="neutral" size="xs">Not set up</StatusBadge>
                      <p className="text-sm text-[var(--text-primary)]">Your punches are compared with your profile photo only.</p>
                    </>
                  )}
                </div>
              </div>

              {state.canUpload === 'first' && (
                <Button onClick={() => setCapturing(true)}><ScanFace className="mr-1.5 h-4 w-4" /> Set up face photos</Button>
              )}
              {state.canUpload === 'allowed' && (
                <Button onClick={() => setCapturing(true)}><Unlock className="mr-1.5 h-4 w-4" /> Update face photos</Button>
              )}
              {state.canUpload === 'locked' && !state.request && (
                <Button variant="secondary" disabled={busy} onClick={() => void askForUpdate()}>Ask HR to update</Button>
              )}
            </div>

            {state.canUpload === 'allowed' && state.allowedUntil && (
              <p className="mt-4 flex items-center gap-1.5 text-xs text-[var(--color-success)]">
                <Unlock className="h-3.5 w-3.5" /> HR allowed one update — take your new photos by {date(state.allowedUntil)}.
              </p>
            )}
            {state.canUpload === 'locked' && state.request && (
              <p className="mt-4 flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                <Clock className="h-3.5 w-3.5" /> Update requested on {date(state.request.at)}{state.request.note ? ` (“${state.request.note}”)` : ''} — waiting for HR.
              </p>
            )}
          </SectionCard>

          <SectionCard title="When to update">
            <p className="text-sm text-[var(--text-secondary)]">
              Ask for an update after a big change in how you look — a new beard or haircut, new glasses — or if your punches keep getting flagged.
              Strong matches from your recent punches are added automatically, so small changes are picked up on their own.
            </p>
          </SectionCard>

          <div className="flex justify-center">
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void withdraw()}>
              Delete my face photos and withdraw agreement
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
