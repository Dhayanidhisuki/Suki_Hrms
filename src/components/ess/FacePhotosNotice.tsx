'use client';

/**
 * One line under the punch clock: are the employee's face photos set up for
 * the punch photo check? Links to ESS › Face Photos
 * (src/app/ess/attendance-punch/face/page.tsx).
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ScanFace } from 'lucide-react';

type Status = 'none' | 'active';

export default function FacePhotosNotice() {
  const [status, setStatus] = useState<Status | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/ess/face')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { status?: Status; consented?: boolean } | null) => { if (!cancelled && j?.status) setStatus(j.consented ? j.status : 'none'); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  if (!status) return null;
  const text = status === 'active'
    ? 'Face photos are set up for the punch check.'
    : 'Set up your face photos so your punch selfie is checked reliably.';
  const action = status === 'none' ? 'Set up' : 'View';

  return (
    <div className="card flex w-full max-w-sm items-center justify-between gap-3 px-4 py-3">
      <span className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
        <ScanFace className="h-4 w-4 shrink-0" style={{ color: status === 'none' ? 'var(--color-warning)' : 'var(--text-muted)' }} />
        {text}
      </span>
      <Link href="/ess/attendance-punch/face" className="shrink-0 text-xs font-semibold text-[var(--primary)] hover:underline">
        {action} →
      </Link>
    </div>
  );
}
