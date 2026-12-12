'use client';

/** Downloads one employee's appraisal PDF (GET /api/performance/goal-assignment/[id]/pdf). */

import { useState } from 'react';
import { Download } from 'lucide-react';
import { Button, useToast } from '@/components/ui';
import { downloadFile } from '@/lib/downloadUrl';

export default function AppraisalPdfButton({ goalSetId, fileName, label = 'Appraisal PDF' }: { goalSetId: number; fileName?: string; label?: string }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="secondary"
      size="sm"
      leftIcon={<Download className="h-3.5 w-3.5" />}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await downloadFile(`/api/performance/goal-assignment/${goalSetId}/pdf`, fileName ?? `appraisal-${goalSetId}.pdf`);
        } catch (e) {
          toast.error(e instanceof Error ? e.message : 'Could not download the PDF');
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? 'Preparing…' : label}
    </Button>
  );
}
