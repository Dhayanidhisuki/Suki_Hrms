'use client';

/**
 * ESS — Attendance Punch. A dedicated clock-in style page for the in-app
 * (HRMS) GPS + camera-liveness punch (see src/components/ess/AttendancePunchCard.tsx
 * for the actual flow). Kept separate from My Attendance (src/app/ess/attendance/page.tsx,
 * which stays read-only) since punching in/out deserves its own focused screen,
 * not a card squeezed between a KPI row and a calendar.
 *
 * Only reachable when the signed-in user's company has
 * Company.hrmsAttendancePunchEnabled on (superadmin toggle, default off) —
 * Sidebar also hides the nav entry in that case (src/components/layout/Sidebar.tsx).
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { PageHeader, Spinner, Alert, Button } from '@/components/ui';
import AttendancePunchCard from '@/components/ess/AttendancePunchCard';
import FacePhotosNotice from '@/components/ess/FacePhotosNotice';
import { fetchCurrentUser } from '@/lib/currentUser';

export default function AttendancePunchPage() {
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchCurrentUser().then((me) => { if (!cancelled) setEnabled(!!me?.hrmsAttendancePunchEnabled); });
    return () => { cancelled = true; };
  }, []);

  if (enabled === null) return <div className="flex justify-center p-6"><Spinner /></div>;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Self Service"
        title="Attendance Punch"
        description="Punch in and out from here — a resolved location and a quick camera check are required every time."
      />

      {!enabled ? (
        <Alert tone="info">
          HRMS attendance punch isn&apos;t enabled for your company yet. Ask your admin to turn it on, or use{' '}
          <Link href="/ess/attendance" className="font-semibold underline">My Attendance</Link> to view your punch record.
        </Alert>
      ) : (
        <div className="flex flex-col items-center gap-4">
          <AttendancePunchCard />
          <FacePhotosNotice />
        </div>
      )}

      <div className="flex justify-center">
        <Link href="/ess/attendance">
          <Button variant="ghost" size="sm">View My Attendance →</Button>
        </Link>
      </div>
    </div>
  );
}
