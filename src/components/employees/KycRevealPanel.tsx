"use client";

/**
 * "Show full numbers" for the KYC tab (security audit 2026-11-07, M5).
 * The KYC form shows PAN, Aadhaar and the bank account number masked. This
 * calls POST /api/employees/[id]/kyc/reveal, which needs the
 * employee.kyc.reveal permission and writes an audit entry each time.
 * The numbers are kept only in this component's state and hidden again on
 * demand or when the tab is left.
 */

import { useState } from "react";
import { Button, useToast } from "@/components/ui";

interface Revealed {
  panNumber: string | null;
  aadhaarNumber: string | null;
  accountNumber: string | null;
}

export default function KycRevealPanel({ employeeId }: { employeeId: number | string }) {
  const toast = useToast();
  const [revealed, setRevealed] = useState<Revealed | null>(null);
  const [loading, setLoading] = useState(false);

  const reveal = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/employees/${employeeId}/kyc/reveal`, { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(res.status === 403 ? "Your role cannot view full KYC numbers." : json.error ?? "Could not load the numbers.");
        return;
      }
      setRevealed(json as Revealed);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-[var(--text-primary)]">Full PAN, Aadhaar and bank account</p>
          <p className="text-xs text-[var(--text-muted)]">Shown masked above. Viewing the full numbers is recorded in the activity log.</p>
        </div>
        {revealed ? (
          <Button variant="secondary" size="sm" onClick={() => setRevealed(null)}>Hide</Button>
        ) : (
          <Button variant="secondary" size="sm" loading={loading} onClick={() => void reveal()}>Show full numbers</Button>
        )}
      </div>
      {revealed && (
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
          {([
            ["PAN", revealed.panNumber],
            ["Aadhaar", revealed.aadhaarNumber],
            ["Bank account", revealed.accountNumber],
          ] as const).map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-[var(--text-muted)]">{label}</dt>
              <dd className="font-mono text-[var(--text-primary)]">{value || "—"}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
