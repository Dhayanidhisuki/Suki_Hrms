'use client';

/**
 * Admin-only "Revoke" for an APPROVED workforce request (src/lib/approvalRevoke.ts).
 * Renders nothing unless the logged-in user is a Company Admin / super admin
 * and the row's status is approved. Asks for a reason, POSTs
 * `{ reason }` to `endpoint`, then calls `onDone`.
 *
 *   <RevokeButton status={row.status} endpoint={`/api/workforce/wfh/${row.id}/revoke`} what="WFH request" onDone={reload} />
 */

import { useEffect, useState } from 'react';
import { Undo2 } from 'lucide-react';
import { Button, FormModal, Tabs, useToast, type FieldDef } from '@/components/ui';

export type HistoryScope = 'actioned' | 'approved';

/**
 * Admin-only switch above an approvals page's "My Approval History" table:
 * "My decisions" (the route's `scope=actioned`) or "All approved" — every
 * approved / revoked request in the company (`scope=approved`,
 * src/lib/adminApprovedScope.ts), so the Admin can revoke an approval another
 * approver gave. Renders nothing for anyone else.
 *
 *   const [histScope, setHistScope] = useState<HistoryScope>('actioned');
 *   fetch(`/api/workforce/wfh?scope=${histScope}`) ...
 *   <HistoryScopeSwitch value={histScope} onChange={setHistScope} />
 */
export function HistoryScopeSwitch({ value, onChange }: { value: HistoryScope; onChange: (v: HistoryScope) => void }) {
  const isAdmin = useIsAdmin();
  if (!isAdmin) return null;
  return (
    <div className="mb-3">
      <Tabs<HistoryScope>
        variant="segmented"
        tabs={[
          { key: 'actioned', label: 'My decisions' },
          { key: 'approved', label: 'All approved (company)' },
        ]}
        active={value}
        onChange={onChange}
      />
    </div>
  );
}

let adminPromise: Promise<boolean> | null = null;

/** Whether the current login is a Company Admin / super admin (one /api/auth/me call per page load). */
export function useIsAdmin(): boolean {
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    adminPromise ??= fetch('/api/auth/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((me: { isSuperAdmin?: boolean; roleCode?: string | null } | null) => !!me && (me.isSuperAdmin === true || me.roleCode === 'company-admin'))
      .catch(() => false);
    let live = true;
    void adminPromise.then((v) => {
      if (live) setIsAdmin(v);
    });
    return () => {
      live = false;
    };
  }, []);
  return isAdmin;
}

const fields: FieldDef[] = [
  {
    name: 'reason',
    label: 'Reason for revoking',
    type: 'textarea',
    required: true,
    placeholder: 'Why is this approval being withdrawn?',
  },
];

export function RevokeButton({
  status,
  endpoint,
  what,
  effect,
  onDone,
  size = 'sm',
}: {
  /** The row's status; the button shows only for 'approved'. */
  status: string;
  endpoint: string;
  /** e.g. "leave application", used in the dialog title and toast. */
  what: string;
  /** One line on what will be undone, shown above the reason box. */
  effect?: string;
  onDone: () => void | Promise<void>;
  size?: 'sm' | 'md';
}) {
  const isAdmin = useIsAdmin();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  if (!isAdmin || status !== 'approved') return null;

  return (
    <>
      <Button
        size={size}
        variant="ghost"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        title="Admin only: withdraw this approval and undo its effect"
      >
        <Undo2 className="h-3.5 w-3.5" />
        Revoke
      </Button>
      <FormModal
        title={`Revoke approved ${what}`}
        fields={fields}
        initialValues={{}}
        isOpen={open}
        onClose={() => setOpen(false)}
        submitLabel="Revoke"
        onSubmit={async (values) => {
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reason: String(values.reason ?? '').trim() }),
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(json.error ?? 'Revoke failed');
          // The route's `message` carries what it could not put back (e.g. a day edited since) — show it.
          toast.success(typeof json.message === 'string' && json.message ? json.message : `${what.charAt(0).toUpperCase()}${what.slice(1)} revoked.`);
          setOpen(false);
          await onDone();
        }}
      >
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
          {effect ?? 'The approval is withdrawn and everything it changed is put back.'} The employee is notified. This cannot be
          undone.
        </p>
      </FormModal>
    </>
  );
}
