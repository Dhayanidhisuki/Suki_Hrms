/**
 * Masters > Asset Masters → "Allocate": pick the employee, then open their
 * Assets tab with the Allocate Asset form already filled from this asset type
 * (/employees/:id?tab=assets&allocate=:assetMasterId — see the profile page).
 * Mount it only while open (keyed by asset), so each open starts fresh.
 */

'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, OverlayModal, SearchableSelect, Spinner, type FieldOption } from '@/components/ui';
import { empId } from '@/lib/employeeId';

export interface AllocateAssetTarget {
  id: number;
  name: string;
}

interface EmployeeRow {
  id: number;
  firstName?: string | null;
  lastName?: string | null;
  employeeCode?: string | null;
  oldEmployeeCode?: string | null;
  jobInfos?: { designation?: { name?: string | null } | null }[];
}

const toOption = (e: EmployeeRow): FieldOption => {
  const name = [e.firstName, e.lastName].filter(Boolean).join(' ').trim() || `Employee ${e.id}`;
  const code = empId(e);
  const designation = e.jobInfos?.[0]?.designation?.name;
  return { value: e.id, label: [code && code !== '-' ? `${code} · ${name}` : name, designation].filter(Boolean).join(' — ') };
};

export default function AllocateAssetDialog({ asset, onClose }: { asset: AllocateAssetTarget; onClose: () => void }) {
  const router = useRouter();
  const [options, setOptions] = useState<FieldOption[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [employeeId, setEmployeeId] = useState<number | ''>('');

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/employees?limit=1000&status=active');
        if (!res.ok) throw new Error(String(res.status));
        const json = (await res.json()) as { data?: EmployeeRow[] };
        if (alive) setOptions((json.data ?? []).map(toOption).sort((a, b) => a.label.localeCompare(b.label)));
      } catch {
        if (alive) setFailed(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const go = () => {
    if (!employeeId) return;
    router.push(`/employees/${employeeId}?tab=assets&allocate=${asset.id}`);
  };

  return (
    <OverlayModal
      open
      onClose={onClose}
      title={`Allocate — ${asset.name}`}
      subtitle="Pick the employee. Their Assets tab opens with this asset type's details filled in."
      size="md"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={go} disabled={!employeeId}>Open Assets tab</Button>
        </div>
      }
    >
      <div className="flex flex-col gap-1.5">
        <label className="form-label mb-0" htmlFor="allocate-employee">Employee</label>
        {options === null && !failed ? (
          <div className="flex items-center gap-2 text-sm" style={{ color: 'var(--text-muted)' }}>
            <Spinner size={16} /> Loading employees…
          </div>
        ) : failed ? (
          <span className="form-error mt-0">Could not load employees. Your role may not have access to Employee Master.</span>
        ) : (
          <SearchableSelect
            id="allocate-employee"
            value={employeeId}
            options={options ?? []}
            onChange={(v) => setEmployeeId(v === '' ? '' : Number(v))}
            placeholder="Search by name or Emp ID"
            typeToSearch
          />
        )}
        <span className="form-hint mt-0">Active employees only.</span>
      </div>
    </OverlayModal>
  );
}
