/**
 * Shown at the top of the Recruitment pages while outgoing mail is not set up
 * (or its last test failed): offer, appointment, interview and joining emails
 * are logged as Failed until it is. Silent once mail works.
 */

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert } from '@/components/ui';

interface MailStatus {
  configured: boolean;
  from: string | null;
  lastTestOk: boolean | null;
  lastTestError: string | null;
}

export default function MailStatusBanner() {
  const [status, setStatus] = useState<MailStatus | null>(null);

  useEffect(() => {
    let live = true;
    fetch('/api/recruitment/mail-status')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (live) setStatus(j); })
      .catch(() => {});
    return () => { live = false; };
  }, []);

  if (!status) return null;
  const link = (
    <Link href="/admin/email-configuration" className="font-semibold underline">
      Admin → Email Configuration
    </Link>
  );

  if (!status.configured) {
    return (
      <Alert tone="warning">
        Email is not connected, so offer, appointment, interview and joining emails are not being sent (they are logged as Failed). Set up the mail server in {link}.
      </Alert>
    );
  }
  if (status.lastTestOk === false) {
    return (
      <Alert tone="danger">
        The last mail test failed{status.lastTestError ? ` — ${status.lastTestError}` : ''}. Check the mail server settings in {link}.
      </Alert>
    );
  }
  return null;
}
